package app.wattflow.android.data.repository

import app.wattflow.android.core.network.AppError
import app.wattflow.android.core.network.TelemetrySseClient
import app.wattflow.android.core.network.TelemetrySseException
import app.wattflow.android.core.network.AppError.Unauthorized
import app.wattflow.android.core.network.toAppError
import app.wattflow.android.core.time.WattFlowClock
import app.wattflow.android.data.remote.api.TelemetryApi
import app.wattflow.android.data.remote.dto.DashboardStatusDto
import app.wattflow.android.data.remote.dto.TelemetrySnapshotDto
import java.time.Instant
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import javax.inject.Inject
import javax.inject.Named
import javax.inject.Singleton
import kotlin.random.Random
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json

/** Selo de conexao honesto (plano SS3.5): nunca afirmar LIVE sem stream vivo. */
enum class ConnectionStatus {
    CONNECTING,
    LIVE,
    POLLING,
    RECONNECTING,
    OFFLINE
}

/**
 * Snapshot de telemetria de UMA fonte por vez (SSE ou polling), substituido
 * atomicamente: solar/saida/liquido nunca misturam instantes de fontes
 * distintas (fecha C06). `updatedAtMs` vem do relogio do servidor
 * (`updatedAt`/`lastSyncTime`); so cai para o relogio local quando ausente.
 */
data class TelemetrySnapshot(
    val batteryPercentage: Double? = null,
    val solarWatts: Double? = null,
    val outputWatts: Double? = null,
    val acOutputEnabled: Boolean? = null,
    val updatedAtMs: Long,
    val batteryTempCelsius: Double? = null
) {
    val netWatts: Double?
        get() = if (solarWatts != null && outputWatts != null) solarWatts - outputWatts else null

    val isEmpty: Boolean
        get() = batteryPercentage == null && solarWatts == null &&
            outputWatts == null && acOutputEnabled == null
}

data class TelemetryUiData(
    val status: ConnectionStatus = ConnectionStatus.CONNECTING,
    val snapshot: TelemetrySnapshot? = null,
    val isConfigured: Boolean? = null,
    val lastError: AppError? = null,
    /** Estado do Modo Tempestade lido do ultimo `dashboard-status` (M2; SSE nao carrega). */
    val isStormModeActive: Boolean? = null,
    /** Sequencia de polls bem-sucedidos: readback do M2 exige poll posterior ao comando. */
    val dashboardPollCount: Long = 0
)

/**
 * Unico dono do stream/polling de telemetria (plano SS3.5, fecha C02/C03/C04/C06):
 * - uma conexao SSE por start; reconexao com backoff+jitter e close+reopen com
 *   refresh single-flight antes de usar access perto de expirar;
 * - fallback de polling `dashboard-status` a cada 5s SOMENTE enquanto nao-LIVE,
 *   com guarda de voo (tick em voo e pulado) e epoch por carga;
 * - snapshot so e aplicado se nao for mais velho que o vigente (frescor);
 * - 401 de polling/stream apos refresh = sessao encerrada (limpa e para);
 * - ramo 401 do SSE com refresh transient entra no mesmo backoff (teto de 5
 *   falhas consecutivas -> OFFLINE sem martelar `/refresh`; retry manual destrava);
 * - bases de relogio (N6): com carimbo do servidor dos dois lados a comparacao
 *   e homogenea (relogio do servidor); sem carimbo, ambos os lados caem para o
 *   instante de recebimento no aparelho. Aparelho com relogio muito errado pode
 *   enviesar a idade exibida - aceito e documentado, correcao completa e backlog;
 * - [stop] cancela stream, jobs e invalida callbacks tardios (geracao).
 */
@Singleton
class TelemetryRepository @Inject constructor(
    private val telemetryApi: TelemetryApi,
    private val sseClient: TelemetrySseClient,
    private val sessionRepository: SessionRepository,
    private val clock: WattFlowClock,
    @Named("appScope") private val scope: CoroutineScope,
    @Named("telemetryStreamUrl") private val streamUrl: String,
    private val random: Random
) {

    private val _state = MutableStateFlow(TelemetryUiData())
    val state: StateFlow<TelemetryUiData> = _state.asStateFlow()

    private val json = Json { ignoreUnknownKeys = true }

    @Volatile
    private var started = false

    private val generation = AtomicLong(0)
    private val sseGeneration = AtomicLong(0)
    private val pollEpoch = AtomicLong(0)
    private val pollInFlight = AtomicBoolean(false)
    private val reconnectAttempts = AtomicLong(0)

    /** Falhas consecutivas de refresh no ramo 401 do SSE (M1-B3): teto antes de parar. */
    private val consecutiveRefreshFailures = AtomicLong(0)

    /** Janela de cooldown do polling apos 429 (N2), comparada ao relogio injetado. */
    @Volatile
    private var pollBackoffUntilMs: Long = 0

    private var sseHandle: TelemetrySseClient.Handle? = null
    private var pollingJob: Job? = null
    private var reconnectJob: Job? = null

    @Synchronized
    fun start() {
        if (started) return
        started = true
        consecutiveRefreshFailures.set(0)
        pollBackoffUntilMs = 0
        val gen = generation.incrementAndGet()
        scope.launch { pollOnce() }
        connectSse()
        pollingJob = scope.launch {
            while (started && generation.get() == gen) {
                delay(POLL_INTERVAL_MS)
                if (!started || generation.get() != gen) break
                if (_state.value.status != ConnectionStatus.LIVE) {
                    pollOnce()
                }
            }
        }
    }

    @Synchronized
    fun stop() {
        if (!started) return
        started = false
        generation.incrementAndGet()
        sseGeneration.incrementAndGet()
        pollEpoch.incrementAndGet()
        sseHandle?.cancel()
        sseHandle = null
        pollingJob?.cancel()
        pollingJob = null
        reconnectJob?.cancel()
        reconnectJob = null
        _state.update { it.copy(status = ConnectionStatus.OFFLINE) }
    }

    /**
     * Poll de leitura imediato, independente do modo LIVE/polling (M2-B2):
     * usado pelo readback do storm logo apos o HTTP 200, porque em LIVE o
     * loop periodico nao polla e o contador nunca andaria. Epoch nova
     * invalida qualquer voo anterior; a janela de 429 do polling continua
     * valendo dentro de [pollOnce].
     */
    fun pollNow() {
        if (!started) return
        pollEpoch.incrementAndGet()
        pollInFlight.set(false)
        scope.launch { pollOnce() }
    }

    /** Retry manual (botao de erro): invalida o voo anterior e recarrega ja. */
    fun retryNow() {
        if (!started) {
            start()
            return
        }
        // Recovery manual destrava o teto de refresh do M1-B3 e a janela 429 do polling.
        consecutiveRefreshFailures.set(0)
        pollBackoffUntilMs = 0
        pollEpoch.incrementAndGet()
        pollInFlight.set(false)
        scope.launch { pollOnce() }
        if (_state.value.status != ConnectionStatus.LIVE) {
            reconnectJob?.cancel()
            reconnectJob = null
            reconnectAttempts.set(0)
            connectSse()
        }
    }

    private fun connectSse() {
        if (!started) return
        sseHandle?.cancel()
        sseHandle = null
        val gen = sseGeneration.incrementAndGet()
        scope.launch {
            // Nunca abrir stream com access prestes a expirar: refresh antes (B-09).
            when (sessionRepository.refreshAccess(force = false)) {
                RefreshAccessResult.TerminalFailure -> {
                    stop()
                    return@launch
                }
                else -> Unit
            }
            if (!isCurrent(gen)) return@launch
            _state.update { current ->
                // Nova tentativa nao rebaixa quem ja esta em POLLING/OFFLINE:
                // o fallback segue sendo a fonte visivel ate o stream voltar (LIVE).
                current.copy(
                    status = if (current.snapshot == null) {
                        ConnectionStatus.CONNECTING
                    } else {
                        current.status
                    }
                )
            }
            val handle = try {
                sseClient.connect(streamUrl, object : TelemetrySseClient.Listener {
                    override fun onEvent(type: String, data: String) {
                        if (!isCurrent(gen) || type != "telemetry") return
                        scope.launch { handleSseData(gen, data) }
                    }

                    override fun onClosed() {
                        if (!isCurrent(gen)) return
                        scope.launch { onStreamLost(gen, forceRefresh = false) }
                    }

                    override fun onFailure(error: Throwable) {
                        if (!isCurrent(gen)) return
                        scope.launch {
                            val sseError = error as? TelemetrySseException
                            onStreamLost(
                                gen,
                                forceRefresh = sseError?.httpCode == 401,
                                retryAfterSeconds = sseError?.retryAfterSeconds
                            )
                        }
                    }
                })
            } catch (error: Exception) {
                scope.launch { onStreamLost(gen, forceRefresh = false) }
                return@launch
            }
            if (isCurrent(gen)) {
                sseHandle = handle
            } else {
                handle.cancel()
            }
        }
    }

    private fun handleSseData(gen: Long, data: String) {
        if (!isCurrent(gen)) return
        if (data.isBlank() || data == "null") {
            // Stream vivo sem snapshot ainda (primeiro evento do servidor):
            // o selo pode ser LIVE, mas nenhum valor e inventado.
            reconnectAttempts.set(0)
            consecutiveRefreshFailures.set(0)
            _state.update { it.copy(status = ConnectionStatus.LIVE, lastError = null) }
            return
        }
        val dto = try {
            json.decodeFromString<TelemetrySnapshotDto>(data)
        } catch (error: Exception) {
            return
        }
        reconnectAttempts.set(0)
        consecutiveRefreshFailures.set(0)
        val snapshot = TelemetrySnapshot(
            batteryPercentage = dto.batteryPercentage,
            solarWatts = dto.solarInputWatts,
            outputWatts = dto.outputWatts,
            acOutputEnabled = dto.isAcOutputEnabled,
            updatedAtMs = parseInstantMs(dto.updatedAt) ?: clock.nowMs(),
            batteryTempCelsius = dto.batteryTempCelsius ?: dto.batteryTemperature
        )
        applySnapshotIfFresher(snapshot)
        _state.update { it.copy(status = ConnectionStatus.LIVE, lastError = null) }
    }

    private suspend fun onStreamLost(
        gen: Long,
        forceRefresh: Boolean,
        retryAfterSeconds: Int? = null
    ) {
        if (!isCurrent(gen)) return
        sseHandle?.cancel()
        sseHandle = null
        if (forceRefresh) {
            // M1-B3: refresh falho TRANSIENTE nunca reabre na hora. Volta pelo
            // mesmo backoff+jitter do ramo comum, honra Retry-After (do stream
            // ou do erro de refresh) e para de martelar apos o teto de falhas
            // consecutivas (status OFFLINE; retry manual/start destravam).
            when (sessionRepository.refreshAccess(force = true)) {
                RefreshAccessResult.TerminalFailure -> {
                    stop()
                    return
                }
                RefreshAccessResult.Refreshed,
                RefreshAccessResult.AlreadyFresh -> {
                    consecutiveRefreshFailures.set(0)
                    if (!isCurrent(gen)) return
                    connectSse()
                    return
                }
                RefreshAccessResult.TransientFailure -> {
                    val failures = consecutiveRefreshFailures.incrementAndGet()
                    val refreshRetryAfter = (sessionRepository.refreshError as? AppError.RateLimited)
                        ?.retryAfterSeconds
                    _state.update { current ->
                        current.copy(
                            status = ConnectionStatus.RECONNECTING,
                            lastError = sessionRepository.refreshError ?: current.lastError
                        )
                    }
                    pollOnce()
                    if (!isCurrent(gen)) return
                    if (failures >= MAX_CONSECUTIVE_REFRESH_FAILURES) {
                        _state.update { it.copy(status = ConnectionStatus.OFFLINE) }
                        return
                    }
                    val retryAfterMs = listOfNotNull(retryAfterSeconds, refreshRetryAfter)
                        .maxOrNull()?.let { it * 1000L } ?: 0L
                    scheduleReconnect(gen, minDelayMs = retryAfterMs)
                    return
                }
            }
        }
        _state.update { current ->
            current.copy(
                status = if (current.snapshot == null) {
                    ConnectionStatus.CONNECTING
                } else {
                    ConnectionStatus.POLLING
                },
                lastError = current.lastError
            )
        }
        pollOnce()
        if (!isCurrent(gen)) return
        scheduleReconnect(
            gen,
            minDelayMs = (retryAfterSeconds ?: 0) * 1000L
        )
    }

    private fun scheduleReconnect(gen: Long, minDelayMs: Long = 0) {
        if (reconnectJob?.isActive == true) return
        // N3: durante o backoff sem dado fresco (OFFLINE), o selo visivel e
        // RECONNECTING; com polling alimentando, POLLING continua sendo a verdade.
        _state.update { current ->
            if (current.status == ConnectionStatus.OFFLINE) {
                current.copy(status = ConnectionStatus.RECONNECTING)
            } else {
                current
            }
        }
        val attempt = reconnectAttempts.getAndIncrement()
        val baseDelay = minOf(
            MAX_RECONNECT_DELAY_MS,
            BASE_RECONNECT_DELAY_MS * (1L shl attempt.toInt().coerceAtMost(3))
        )
        val jitter = random.nextLong(0, 501)
        reconnectJob = scope.launch {
            delay(maxOf(baseDelay + jitter, minDelayMs))
            if (isCurrent(gen)) {
                connectSse()
            }
        }
    }

    private suspend fun pollOnce() {
        // N2: dentro da janela de um 429, o tick nao emite request algum.
        if (clock.nowMs() < pollBackoffUntilMs) return
        if (!pollInFlight.compareAndSet(false, true)) return
        val myEpoch = pollEpoch.incrementAndGet()
        try {
            val response = telemetryApi.dashboardStatus()
            if (!started || pollEpoch.get() != myEpoch) return
            val data = response.data
            if (!response.success || data == null) {
                _state.update {
                    it.copy(
                        lastError = AppError.BusinessFailure(
                            response.message ?: "Não foi possível carregar o status do painel."
                        )
                    )
                }
                return
            }
            consecutiveRefreshFailures.set(0)
            pollBackoffUntilMs = 0
            applySnapshotIfFresher(data.toSnapshot(clock.nowMs()))
            _state.update { current ->
                current.copy(
                    isConfigured = data.isConfigured,
                    isStormModeActive = data.isStormModeActive,
                    dashboardPollCount = current.dashboardPollCount + 1,
                    lastError = null,
                    status = if (current.status == ConnectionStatus.LIVE) {
                        ConnectionStatus.LIVE
                    } else {
                        ConnectionStatus.POLLING
                    }
                )
            }
        } catch (cancellation: CancellationException) {
            throw cancellation
        } catch (error: Exception) {
            if (!started || pollEpoch.get() != myEpoch) return
            val appError = error.toAppError()
            if (appError is Unauthorized) {
                sessionRepository.clearSession()
                stop()
                return
            }
            if (appError is AppError.RateLimited) {
                val seconds = appError.retryAfterSeconds ?: DEFAULT_RATE_LIMIT_SECONDS
                pollBackoffUntilMs = clock.nowMs() + seconds.coerceAtLeast(1) * 1000L
            }
            _state.update { current ->
                current.copy(
                    lastError = appError,
                    status = if (appError is AppError.Offline) {
                        // N3: com reconexao agendada, o selo durante o backoff e
                        // RECONNECTING; sem ela, OFFLINE continua sendo a verdade.
                        if (reconnectJob?.isActive == true) {
                            ConnectionStatus.RECONNECTING
                        } else {
                            ConnectionStatus.OFFLINE
                        }
                    } else if (current.status == ConnectionStatus.LIVE) {
                        current.status
                    } else {
                        ConnectionStatus.POLLING
                    }
                )
            }
        } finally {
            if (pollEpoch.get() == myEpoch) {
                pollInFlight.set(false)
            }
        }
    }

    @Synchronized
    private fun applySnapshotIfFresher(snapshot: TelemetrySnapshot) {
        val current = _state.value.snapshot
        if (current == null || snapshot.updatedAtMs >= current.updatedAtMs) {
            _state.update { it.copy(snapshot = snapshot) }
        }
    }

    private fun isCurrent(gen: Long): Boolean = started && sseGeneration.get() == gen

    private fun DashboardStatusDto.toSnapshot(fallbackNowMs: Long): TelemetrySnapshot {
        return TelemetrySnapshot(
            batteryPercentage = lastBatteryPercentage,
            solarWatts = lastSolarWatts,
            outputWatts = lastOutputWatts,
            acOutputEnabled = acEnabledFromAction(lastAction),
            updatedAtMs = parseInstantMs(lastSyncTime) ?: fallbackNowMs
        )
    }

    /**
     * Fonte conhecida apenas com acao explicita do servidor; qualquer outra
     * (inclusive nula) fica "nao confirmada" - nunca inferir bateria da rede.
     */
    private fun acEnabledFromAction(lastAction: String?): Boolean? {
        return when (lastAction) {
            "ENABLE_ECOFLOW_AC", "BATTERY_HIGH_DISCHARGE" -> true
            "DISABLE_ECOFLOW_AC", "BATTERY_LOW_RECHARGE" -> false
            else -> null
        }
    }

    private fun parseInstantMs(value: String?): Long? {
        if (value.isNullOrBlank()) return null
        return try {
            Instant.parse(value).toEpochMilli()
        } catch (error: Exception) {
            null
        }
    }

    private companion object {
        const val POLL_INTERVAL_MS = 5_000L
        const val BASE_RECONNECT_DELAY_MS = 2_000L
        const val MAX_RECONNECT_DELAY_MS = 15_000L
        const val MAX_CONSECUTIVE_REFRESH_FAILURES = 5
        const val DEFAULT_RATE_LIMIT_SECONDS = 30
    }
}
