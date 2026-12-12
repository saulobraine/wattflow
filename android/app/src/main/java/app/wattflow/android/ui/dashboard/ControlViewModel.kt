package app.wattflow.android.ui.dashboard

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.wattflow.android.core.network.AppError
import app.wattflow.android.core.network.toAppError
import app.wattflow.android.core.time.WattFlowClock
import app.wattflow.android.data.remote.api.ControlApi
import app.wattflow.android.data.remote.api.SyncApi
import app.wattflow.android.data.remote.dto.StormModeRequest
import app.wattflow.android.data.remote.dto.TestControlRequest
import app.wattflow.android.data.repository.SessionRepository
import app.wattflow.android.data.repository.TelemetryRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import java.util.concurrent.atomic.AtomicBoolean
import javax.inject.Inject
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

/** Alvos fisicos do test-control (M2): palavra tipada proporcional (N3). */
enum class AcTarget(
    val apiValue: String,
    val typedWord: String,
    val desiredAcEnabled: Boolean
) {
    ON("ECOFLOW_ON", "LIGAR", true),
    OFF("ECOFLOW_OFF", "DESLIGAR", false)
}

sealed interface AcControlState {
    data object Idle : AcControlState
    data class AwaitingWord(val target: AcTarget) : AcControlState
    data class WordRejected(val target: AcTarget) : AcControlState
    data class Sending(val target: AcTarget) : AcControlState
    data class AwaitingReadback(val target: AcTarget) : AcControlState
    data class Confirmed(val target: AcTarget, val message: String) : AcControlState
    data class BusinessError(val target: AcTarget, val message: String) : AcControlState
    data class RateLimited(
        val target: AcTarget,
        val retryAfterSeconds: Int,
        val untilMs: Long
    ) : AcControlState
    data class OfflineAmbiguous(val target: AcTarget) : AcControlState
    data class InProgress(val target: AcTarget) : AcControlState
    data class NotConfirmed(val target: AcTarget, val message: String) : AcControlState
    data class Failed(val target: AcTarget, val message: String, val retryable: Boolean) : AcControlState
}

sealed interface StormControlState {
    data object Idle : StormControlState
    data object AwaitingOnConfirmation : StormControlState
    data class Sending(val desired: Boolean) : StormControlState
    data class AwaitingReadback(val desired: Boolean) : StormControlState
    data class Confirmed(val desired: Boolean, val message: String) : StormControlState
    data class BusinessError(val desired: Boolean, val message: String) : StormControlState
    data class RateLimited(
        val desired: Boolean,
        val retryAfterSeconds: Int,
        val untilMs: Long
    ) : StormControlState
    data class OfflineAmbiguous(val desired: Boolean) : StormControlState
    data class InProgress(val desired: Boolean) : StormControlState
    data class NotConfirmed(val desired: Boolean, val message: String) : StormControlState
    data class Failed(val desired: Boolean, val message: String, val retryable: Boolean) : StormControlState
}

/** Sync manual sob demanda (M6 hardening): executa um ciclo no servidor. */
sealed interface SyncUiState {
    data object Idle : SyncUiState
    data object Running : SyncUiState
    data class Done(val message: String) : SyncUiState
    data class Failed(val message: String) : SyncUiState
    data class RateLimited(val untilMs: Long) : SyncUiState
}

data class ControlUiState(
    val ac: AcControlState = AcControlState.Idle,
    val storm: StormControlState = StormControlState.Idle,
    /** Espelho somente-leitura do ultimo dashboard-status (rotulo do botao). */
    val stormActive: Boolean? = null,
    val isBusy: Boolean = false,
    val sync: SyncUiState = SyncUiState.Idle
)

/**
 * Controle fisico do M2 com a disciplina do plano SS4 (fecha C01 no nativo):
 * - trava de voo atomica unica (AC+storm serializados): segundo toque/Enter
 *   durante um voo retorna sem emitir POST - `disabled` e so consequencia;
 * - UMA chave de idempotencia por intencao: retry apos timeout/queda/429/409
 *   reusa a mesma chave; intencao nova (nova confirmacao) gera chave nova;
 * - sucesso so apos a RESPOSTA e, depois dela, readback real: AC exige
 *   snapshot novo com `acOutputEnabled` desejado; storm exige poll posterior
 *   com o estado desejado. Sem readback em 15s vira NaoConfirmado honesto;
 * - offline ambíguo NAO enfileira nada: a intencao fica parada ate o usuario
 *   tocar de novo (retry manual com a mesma chave, dedupe no servidor).
 */
@HiltViewModel
class ControlViewModel @Inject constructor(
    private val controlApi: ControlApi,
    private val telemetryRepository: TelemetryRepository,
    private val sessionRepository: SessionRepository,
    private val clock: WattFlowClock,
    private val idGenerator: () -> String,
    private val syncApi: SyncApi
) : ViewModel() {

    private val _uiState = MutableStateFlow(ControlUiState())
    val uiState: StateFlow<ControlUiState> = _uiState.asStateFlow()

    private val inFlight = AtomicBoolean(false)

    private var pendingAcKey: String? = null
    private var pendingAcTarget: AcTarget? = null
    private var pendingStormKey: String? = null

    /** Desired da intencao dona da chave pendente (M2-B1): divergir = chave nova. */
    private var pendingStormDesired: Boolean? = null

    init {
        viewModelScope.launch {
            telemetryRepository.state.collect { data ->
                _uiState.update { it.copy(stormActive = data.isStormModeActive) }
            }
        }
    }

    private val syncInFlight = AtomicBoolean(false)

    /**
     * Sync manual (M6): POST /api/sync com o Bearer do usuario — um GET de
     * efeitos, sem escrita local nem fila. Sucesso so apos a resposta; o
     * detalhe exibido e o `detailMessage`/`actionTaken` do servidor.
     */
    fun syncNow() {
        val current = _uiState.value.sync
        if (current is SyncUiState.RateLimited && clock.nowMs() < current.untilMs) return
        if (!syncInFlight.compareAndSet(false, true)) return
        _uiState.update { it.copy(sync = SyncUiState.Running) }
        viewModelScope.launch {
            try {
                val response = syncApi.syncNow()
                if (!response.success) {
                    _uiState.update {
                        it.copy(
                            sync = SyncUiState.Failed(
                                response.message ?: "O servidor recusou a sincronização."
                            )
                        )
                    }
                    return@launch
                }
                val detail = response.data?.detailMessage
                    ?: response.data?.actionTaken
                    ?: response.message
                    ?: "Sincronização concluída."
                _uiState.update { it.copy(sync = SyncUiState.Done(detail)) }
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                val appError = error.toAppError()
                when (appError) {
                    is AppError.Unauthorized -> {
                        sessionRepository.clearSession()
                        _uiState.update {
                            it.copy(
                                sync = SyncUiState.Failed(
                                    appError.message ?: "Sessão expirada."
                                )
                            )
                        }
                    }
                    is AppError.RateLimited -> {
                        val until =
                            clock.nowMs() + (appError.retryAfterSeconds ?: 60) * 1000L
                        _uiState.update { it.copy(sync = SyncUiState.RateLimited(until)) }
                    }
                    else -> _uiState.update {
                        it.copy(
                            sync = SyncUiState.Failed(
                                appError.message ?: "Não foi possível sincronizar."
                            )
                        )
                    }
                }
            } finally {
                syncInFlight.set(false)
            }
        }
    }

    fun dismissSync() {
        if (syncInFlight.get()) return
        _uiState.update { it.copy(sync = SyncUiState.Idle) }
    }

    // ---------- Test-control AC (N3: palavra tipada) ----------

    fun openAcConfirmation(target: AcTarget) {
        if (inFlight.get()) return
        val current = _uiState.value.ac
        if (current is AcControlState.Sending || current is AcControlState.AwaitingReadback) return
        pendingAcKey = null
        _uiState.update { it.copy(ac = AcControlState.AwaitingWord(target)) }
    }

    fun confirmAcWord(word: String) {
        val current = _uiState.value.ac
        val target = (current as? AcControlState.AwaitingWord)?.target
            ?: (current as? AcControlState.WordRejected)?.target
            ?: return
        // Palavra invalida: ZERO POST, dialogo continua aberto para corrigir.
        if (word.trim().uppercase() != target.typedWord) {
            _uiState.update { it.copy(ac = AcControlState.WordRejected(target)) }
            return
        }
        launchAc(target)
    }

    /** Cancelar a confirmacao: ZERO POST (nada foi emitido ainda). */
    fun cancelAcConfirmation() {
        val current = _uiState.value.ac
        if (current is AcControlState.AwaitingWord || current is AcControlState.WordRejected) {
            _uiState.update { it.copy(ac = AcControlState.Idle) }
        }
    }

    fun retryAc() {
        val target = when (val current = _uiState.value.ac) {
            is AcControlState.RateLimited -> {
                if (clock.nowMs() < current.untilMs) return
                current.target
            }
            is AcControlState.OfflineAmbiguous -> current.target
            is AcControlState.InProgress -> current.target
            is AcControlState.Failed -> if (current.retryable) current.target else return
            else -> return
        }
        launchAc(target)
    }

    fun dismissAcResult() {
        if (inFlight.get()) return
        pendingAcKey = null
        _uiState.update { it.copy(ac = AcControlState.Idle) }
    }

    private fun launchAc(target: AcTarget) {
        if (!inFlight.compareAndSet(false, true)) return
        val key = if (pendingAcKey != null && pendingAcTarget == target) {
            pendingAcKey!!
        } else {
            idGenerator().also {
                pendingAcKey = it
                pendingAcTarget = target
            }
        }
        val baselineUpdatedAt = telemetryRepository.state.value.snapshot?.updatedAtMs
        _uiState.update { it.copy(ac = AcControlState.Sending(target), isBusy = true) }
        viewModelScope.launch {
            try {
                val response = controlApi.testControl(
                    TestControlRequest(actionTarget = target.apiValue),
                    key
                )
                if (!response.success) {
                    // HTTP 200 success:false = a EcoFlow recusou (erro de negocio).
                    pendingAcKey = null
                    _uiState.update {
                        it.copy(
                            ac = AcControlState.BusinessError(
                                target,
                                response.message ?: "A EcoFlow recusou o comando."
                            )
                        )
                    }
                    return@launch
                }
                _uiState.update { it.copy(ac = AcControlState.AwaitingReadback(target)) }
                // R-M5-4 (M6): em LIVE o loop periodico nao polla — forca a
                // leitura que alimenta o readback (mesmo desenho do storm).
                telemetryRepository.pollNow()
                if (baselineUpdatedAt == null) {
                    // N2: sem snapshot de referencia, nenhum readback pode ser
                    // distinguido de um estado previo - nao-confirmado explicito.
                    pendingAcKey = null
                    _uiState.update {
                        it.copy(
                            ac = AcControlState.NotConfirmed(
                                target,
                                "Comando enviado, mas sem leitura anterior para " +
                                    "confirmar o estado atual."
                            )
                        )
                    }
                    return@launch
                }
                val confirmed = withTimeoutOrNull(READBACK_TIMEOUT_MS) {
                    telemetryRepository.state.first { data ->
                        val snapshot = data.snapshot ?: return@first false
                        snapshot.updatedAtMs != baselineUpdatedAt &&
                            snapshot.acOutputEnabled == target.desiredAcEnabled
                    }
                }
                if (_uiState.value.ac is AcControlState.AwaitingReadback) {
                    if (confirmed != null) {
                        pendingAcKey = null
                        _uiState.update {
                            it.copy(
                                ac = AcControlState.Confirmed(
                                    target,
                                    response.message ?: "Comando confirmado pelo equipamento."
                                )
                            )
                        }
                    } else {
                        _uiState.update {
                            it.copy(
                                ac = AcControlState.NotConfirmed(
                                    target,
                                    "Comando enviado, mas o estado atual não confirmou a ação."
                                )
                            )
                        }
                    }
                }
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                applyAcFailure(target, mapFailure(error))
            } finally {
                inFlight.set(false)
                _uiState.update { it.copy(isBusy = false) }
            }
        }
    }

    private fun applyAcFailure(target: AcTarget, failure: ControlFailure) {
        when (failure) {
            is ControlFailure.Business -> {
                pendingAcKey = null
                _uiState.update { it.copy(ac = AcControlState.BusinessError(target, failure.message)) }
            }
            is ControlFailure.RateLimited -> {
                val untilMs = clock.nowMs() + failure.retryAfterSeconds.coerceAtLeast(1) * 1000L
                _uiState.update {
                    it.copy(
                        ac = AcControlState.RateLimited(
                            target,
                            failure.retryAfterSeconds,
                            untilMs
                        )
                    )
                }
            }
            ControlFailure.OfflineAmbiguous -> {
                _uiState.update { it.copy(ac = AcControlState.OfflineAmbiguous(target)) }
            }
            ControlFailure.InProgress -> {
                _uiState.update { it.copy(ac = AcControlState.InProgress(target)) }
            }
            is ControlFailure.Terminal -> {
                pendingAcKey = null
                _uiState.update {
                    it.copy(ac = AcControlState.Failed(target, failure.message, retryable = false))
                }
            }
            is ControlFailure.Retryable -> {
                _uiState.update {
                    it.copy(ac = AcControlState.Failed(target, failure.message, retryable = true))
                }
            }
            ControlFailure.UnauthorizedHandled -> {
                sessionRepository.clearSession()
                pendingAcKey = null
                _uiState.update {
                    it.copy(
                        ac = AcControlState.Failed(
                            target,
                            "Sessão expirada. Faça login novamente.",
                            retryable = false
                        )
                    )
                }
            }
        }
    }

    // ---------- Storm-mode (N2: sheet ao ligar, 1 toque ao desligar) ----------

    fun requestStormOn() {
        if (inFlight.get()) return
        val current = _uiState.value.storm
        if (current is StormControlState.Sending || current is StormControlState.AwaitingReadback) return
        pendingStormKey = null
        _uiState.update { it.copy(storm = StormControlState.AwaitingOnConfirmation) }
    }

    /** Cancelar o sheet: ZERO POST. */
    fun cancelStormConfirmation() {
        if (_uiState.value.storm is StormControlState.AwaitingOnConfirmation) {
            _uiState.update { it.copy(storm = StormControlState.Idle) }
        }
    }

    fun confirmStormOn() {
        if (_uiState.value.storm !is StormControlState.AwaitingOnConfirmation) return
        launchStorm(desired = true)
    }

    /** Desligar e 1 toque (desfazer e seguro - nivel 2 do Pulse). */
    fun stormOff() {
        launchStorm(desired = false)
    }

    fun retryStorm() {
        val desired = when (val current = _uiState.value.storm) {
            is StormControlState.RateLimited -> {
                if (clock.nowMs() < current.untilMs) return
                current.desired
            }
            is StormControlState.OfflineAmbiguous -> current.desired
            is StormControlState.InProgress -> current.desired
            is StormControlState.Failed -> if (current.retryable) current.desired else return
            else -> return
        }
        launchStorm(desired)
    }

    fun dismissStormResult() {
        if (inFlight.get()) return
        pendingStormKey = null
        _uiState.update { it.copy(storm = StormControlState.Idle) }
    }

    private fun launchStorm(desired: Boolean) {
        if (!inFlight.compareAndSet(false, true)) return
        // M2-B1: retry da MESMA intencao (mesmo desired) reusa a chave; intencao
        // oposta (ON ambiguo -> Desligar) gera chave NOVA, nunca 409 reused.
        val key = if (pendingStormKey != null && pendingStormDesired == desired) {
            pendingStormKey!!
        } else {
            idGenerator().also {
                pendingStormKey = it
                pendingStormDesired = desired
            }
        }
        val baselinePollCount = telemetryRepository.state.value.dashboardPollCount
        _uiState.update { it.copy(storm = StormControlState.Sending(desired), isBusy = true) }
        viewModelScope.launch {
            try {
                val response = controlApi.stormMode(
                    StormModeRequest(isStormModeActive = desired),
                    key
                )
                if (!response.success) {
                    pendingStormKey = null
                    _uiState.update {
                        it.copy(
                            storm = StormControlState.BusinessError(
                                desired,
                                response.message ?: "O servidor recusou a alteração."
                            )
                        )
                    }
                    return@launch
                }
                _uiState.update { it.copy(storm = StormControlState.AwaitingReadback(desired)) }
                // M2-B2: em LIVE o loop periodico nao polla; forca a leitura que
                // alimenta o readback (pollCount > baseline) dentro da janela.
                telemetryRepository.pollNow()
                val confirmed = withTimeoutOrNull(READBACK_TIMEOUT_MS) {
                    telemetryRepository.state.first { data ->
                        data.dashboardPollCount > baselinePollCount &&
                            data.isStormModeActive == desired
                    }
                }
                if (_uiState.value.storm is StormControlState.AwaitingReadback) {
                    if (confirmed != null) {
                        pendingStormKey = null
                        val baseMessage = response.message
                            ?: if (desired) "Modo Tempestade ativado." else "Modo Tempestade desativado."
                        val acNote = if (desired && response.data?.acSwitchedToGrid == false) {
                            " A comutação imediata da saída AC não foi confirmada."
                        } else {
                            ""
                        }
                        _uiState.update {
                            it.copy(
                                storm = StormControlState.Confirmed(
                                    desired,
                                    baseMessage + acNote
                                )
                            )
                        }
                    } else {
                        _uiState.update {
                            it.copy(
                                storm = StormControlState.NotConfirmed(
                                    desired,
                                    "Comando enviado ao servidor, mas a leitura atual " +
                                        "não confirmou o estado do Modo Tempestade."
                                )
                            )
                        }
                    }
                }
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                applyStormFailure(desired, mapFailure(error))
            } finally {
                inFlight.set(false)
                _uiState.update { it.copy(isBusy = false) }
            }
        }
    }

    private fun applyStormFailure(desired: Boolean, failure: ControlFailure) {
        when (failure) {
            is ControlFailure.Business -> {
                pendingStormKey = null
                _uiState.update {
                    it.copy(storm = StormControlState.BusinessError(desired, failure.message))
                }
            }
            is ControlFailure.RateLimited -> {
                val untilMs = clock.nowMs() + failure.retryAfterSeconds.coerceAtLeast(1) * 1000L
                _uiState.update {
                    it.copy(
                        storm = StormControlState.RateLimited(
                            desired,
                            failure.retryAfterSeconds,
                            untilMs
                        )
                    )
                }
            }
            ControlFailure.OfflineAmbiguous -> {
                _uiState.update { it.copy(storm = StormControlState.OfflineAmbiguous(desired)) }
            }
            ControlFailure.InProgress -> {
                _uiState.update { it.copy(storm = StormControlState.InProgress(desired)) }
            }
            is ControlFailure.Terminal -> {
                pendingStormKey = null
                _uiState.update {
                    it.copy(
                        storm = StormControlState.Failed(
                            desired,
                            failure.message,
                            retryable = false
                        )
                    )
                }
            }
            is ControlFailure.Retryable -> {
                _uiState.update {
                    it.copy(
                        storm = StormControlState.Failed(
                            desired,
                            failure.message,
                            retryable = true
                        )
                    )
                }
            }
            ControlFailure.UnauthorizedHandled -> {
                sessionRepository.clearSession()
                pendingStormKey = null
                _uiState.update {
                    it.copy(
                        storm = StormControlState.Failed(
                            desired,
                            "Sessão expirada. Faça login novamente.",
                            retryable = false
                        )
                    )
                }
            }
        }
    }

    private sealed interface ControlFailure {
        data class Business(val message: String) : ControlFailure
        data class RateLimited(val retryAfterSeconds: Int) : ControlFailure
        data object OfflineAmbiguous : ControlFailure
        data object InProgress : ControlFailure
        data class Terminal(val message: String) : ControlFailure
        data class Retryable(val message: String) : ControlFailure
        data object UnauthorizedHandled : ControlFailure
    }

    private fun mapFailure(error: Throwable): ControlFailure {
        return when (val appError = error.toAppError()) {
            is AppError.RateLimited -> ControlFailure.RateLimited(
                appError.retryAfterSeconds ?: DEFAULT_RATE_LIMIT_SECONDS
            )
            is AppError.Offline,
            is AppError.UnknownRetryable -> ControlFailure.OfflineAmbiguous
            is AppError.Unauthorized -> ControlFailure.UnauthorizedHandled
            is AppError.Conflict409 -> {
                // N3: codigo machine-readable do servidor manda; substring localizada
                // fica so como fallback para corpos legados sem o campo `error`.
                when (appError.errorCode) {
                    "idempotency_in_progress" -> ControlFailure.InProgress
                    "idempotency_key_reused" -> ControlFailure.Terminal(
                        appError.message ?: "Conflito de idempotência."
                    )
                    else -> if (appError.message?.contains("em andamento") == true) {
                        ControlFailure.InProgress
                    } else {
                        ControlFailure.Terminal(
                            appError.message ?: "Conflito de idempotência."
                        )
                    }
                }
            }
            is AppError.Server -> ControlFailure.Retryable(
                appError.message ?: "Erro interno do servidor."
            )
            is AppError.Validation -> ControlFailure.Terminal(
                appError.message ?: "Dados inválidos."
            )
            is AppError.BusinessFailure -> ControlFailure.Business(
                appError.message ?: "O servidor recusou o comando."
            )
            is AppError.Unknown -> ControlFailure.Retryable(
                appError.message ?: "Erro inesperado ao enviar o comando."
            )
        }
    }

    private companion object {
        const val READBACK_TIMEOUT_MS = 15_000L
        const val DEFAULT_RATE_LIMIT_SECONDS = 30
    }
}
