package app.wattflow.android.ui.automations

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.wattflow.android.core.network.AppError
import app.wattflow.android.core.network.toAppError
import app.wattflow.android.core.time.WattFlowClock
import app.wattflow.android.data.remote.api.AutomationsApi
import app.wattflow.android.data.remote.dto.AdvancedDto
import app.wattflow.android.data.remote.dto.AutomationsDataDto
import app.wattflow.android.data.remote.dto.AutomationsPostRequest
import app.wattflow.android.data.remote.dto.SettingsAdvancedDataDto
import app.wattflow.android.data.repository.SessionRepository
import app.wattflow.android.data.repository.SessionState
import dagger.hilt.android.lifecycle.HiltViewModel
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import javax.inject.Inject
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class AdvancedForm(
    val isAutoStormActive: Boolean = false,
    val autoStormReserveThreshold: Int = 85,
    val autoStormRainThresholdMm: Double = 20.0,
    val autoStormPrechargeAc: Boolean = false,
    val isSmartChargingActive: Boolean = false,
    val minAcChargingWatts: Int = 200,
    val maxAcChargingWatts: Int = 1000,
    val chargeOnlyOffPeak: Boolean = false,
    val cloudyPrechargeActive: Boolean = false,
    val isTimeOfUseActive: Boolean = false,
    val isDynamicTariffActive: Boolean = false,
    val timeOfUseWeekdaysOnly: Boolean = false,
    val peakStartTime: String = "17:30",
    val peakEndTime: String = "21:00",
    val intermediateStartTime: String? = null,
    val intermediateEndTime: String? = null,
    val peakDischargeReserveLimit: Int = 30,
    val peakReserveThreshold: Int = 20,
    val blockAcChargingDuringPeak: Boolean = false,
    val isDaylightOnlyActive: Boolean = false,
    val isAdaptiveHysteresisActive: Boolean = false,
    val minAdaptiveThreshold: Int = 20,
    val maxAdaptiveThreshold: Int = 60
) {
    fun toDto(): AdvancedDto = AdvancedDto(
        isAutoStormActive = isAutoStormActive,
        autoStormReserveThreshold = autoStormReserveThreshold,
        autoStormRainThresholdMm = autoStormRainThresholdMm,
        autoStormPrechargeAc = autoStormPrechargeAc,
        isSmartChargingActive = isSmartChargingActive,
        minAcChargingWatts = minAcChargingWatts,
        maxAcChargingWatts = maxAcChargingWatts,
        chargeOnlyOffPeak = chargeOnlyOffPeak,
        cloudyPrechargeActive = cloudyPrechargeActive,
        isTimeOfUseActive = isTimeOfUseActive,
        isDynamicTariffActive = isDynamicTariffActive,
        timeOfUseWeekdaysOnly = timeOfUseWeekdaysOnly,
        peakStartTime = peakStartTime,
        peakEndTime = peakEndTime,
        intermediateStartTime = intermediateStartTime,
        intermediateEndTime = intermediateEndTime,
        peakDischargeReserveLimit = peakDischargeReserveLimit,
        peakReserveThreshold = peakReserveThreshold,
        blockAcChargingDuringPeak = blockAcChargingDuringPeak,
        isDaylightOnlyActive = isDaylightOnlyActive,
        isAdaptiveHysteresisActive = isAdaptiveHysteresisActive,
        minAdaptiveThreshold = minAdaptiveThreshold,
        maxAdaptiveThreshold = maxAdaptiveThreshold
    )
}

data class AutomationsForm(
    val turnOnThreshold: Int = 90,
    val turnOffThreshold: Int = 30,
    val isAutomationActive: Boolean = true,
    val hysteresisWindowMinutes: Int = 5,
    val advanced: AdvancedForm = AdvancedForm()
)

sealed interface SaveState {
    data object Idle : SaveState
    data object Saving : SaveState
    data class Saved(val message: String) : SaveState
    data class BusinessError(val message: String) : SaveState
    data class ValidationError(val message: String) : SaveState
    data class RateLimited(val retryAfterSeconds: Int, val untilMs: Long) : SaveState
    data object OfflineAmbiguous : SaveState
    data object InProgress : SaveState
    data class Conflict(val serverVersion: String?, val message: String) : SaveState
    data class Failed(val message: String, val retryable: Boolean) : SaveState
}

sealed interface AutomationsUiState {
    data object Loading : AutomationsUiState

    /** Load falhou: form NUNCA apresentado como atual; Salvar bloqueado (Pulse B2). */
    data class LoadError(val message: String) : AutomationsUiState

    data class Loaded(
        val form: AutomationsForm,
        val serverVersion: String?,
        val isUnconfigured: Boolean,
        val dirty: Boolean,
        val saveState: SaveState = SaveState.Idle,
        val confirmingDiscard: Boolean = false
    ) : AutomationsUiState
}

/**
 * Automacoes do M3 sobre o contrato final (impl-m3-backend):
 * - nasce [AutomationsUiState.Loading]; GET falho (500 tipado do servidor,
 *   rede, 5xx) vira [AutomationsUiState.LoadError] com Salvar bloqueado -
 *   nenhum default editavel e apresentado como valor atual (B2/C09);
 * - salva com UM POST transacional (thresholds + advanced + expectedUpdatedAt
 *   + chave de idempotencia por intencao), trava de voo atomica;
 * - dirty guard: reload com edicao em andamento so descartando mediante
 *   confirmacao explicita; resposta tardia de load/save nunca sobrescreve
 *   edicao (epoch);
 * - 409 conflict expoe a versao atual do servidor: recarregar (descarta) ou
 *   salvar como intencao NOVA sobre a versao nova - nunca sobrescrita silenciosa.
 */
@HiltViewModel
class AutomationsViewModel @Inject constructor(
    private val automationsApi: AutomationsApi,
    private val sessionRepository: SessionRepository,
    private val clock: WattFlowClock,
    private val idGenerator: () -> String
) : ViewModel() {

    val sessionState: StateFlow<SessionState> = sessionRepository.state

    private val _uiState = MutableStateFlow<AutomationsUiState>(AutomationsUiState.Loading)
    val uiState: StateFlow<AutomationsUiState> = _uiState.asStateFlow()

    private val loadInFlight = AtomicBoolean(false)
    private val saveInFlight = AtomicBoolean(false)
    private val loadEpoch = AtomicLong(0)

    private var baselineForm: AutomationsForm? = null
    private var pendingSaveKey: String? = null
    private var pendingSaveForm: AutomationsForm? = null

    init {
        load()
    }

    // ---------- Carregamento ----------

    /** Retry do LoadError (e carga inicial): sempre aplica o resultado do servidor. */
    fun retryLoad() {
        load()
    }

    /**
     * Recarregar com edicao em andamento pede confirmacao de descarte (C09);
     * sem edicao, recarrega direto. O resultado so se aplica por epoch vigente.
     */
    fun reload() {
        val current = _uiState.value as? AutomationsUiState.Loaded
        if (current != null && current.dirty) {
            _uiState.update {
                (it as AutomationsUiState.Loaded).copy(confirmingDiscard = true)
            }
            return
        }
        load()
    }

    fun confirmReloadDiscard() {
        // N1: com load em voo, o load() abaixo seria ignorado pelo CAS em
        // silêncio e o gesto sumiria. Mantém o diálogo aberto; quando o voo
        // terminar, o novo Loaded (confirmingDiscard=false) o fecha com dados.
        if (loadInFlight.get()) return
        _uiState.update {
            (it as? AutomationsUiState.Loaded)?.copy(confirmingDiscard = false) ?: it
        }
        load()
    }

    fun cancelReloadDiscard() {
        _uiState.update {
            (it as? AutomationsUiState.Loaded)?.copy(confirmingDiscard = false) ?: it
        }
    }

    private fun load() {
        if (!loadInFlight.compareAndSet(false, true)) return
        val myEpoch = loadEpoch.incrementAndGet()
        _uiState.value = AutomationsUiState.Loading
        viewModelScope.launch {
            try {
                val (automationsResponse, settingsResponse) = coroutineScope {
                    val automationsAsync = async { automationsApi.getAutomations() }
                    val settingsAsync = async { automationsApi.getSettingsAdvanced() }
                    automationsAsync.await() to settingsAsync.await()
                }
                if (loadEpoch.get() != myEpoch) return@launch
                val automationsData = automationsResponse.data
                if (!automationsResponse.success || automationsData == null) {
                    _uiState.value = AutomationsUiState.LoadError(
                        automationsResponse.message
                            ?: "Não foi possível carregar as automações."
                    )
                    return@launch
                }
                val settingsData = settingsResponse.data
                if (!settingsResponse.success || settingsData == null) {
                    _uiState.value = AutomationsUiState.LoadError(
                        settingsResponse.message
                            ?: "Não foi possível carregar as regras avançadas."
                    )
                    return@launch
                }
                val form = AutomationsForm(
                    turnOnThreshold = automationsData.turnOnThreshold ?: 90,
                    turnOffThreshold = automationsData.turnOffThreshold ?: 30,
                    isAutomationActive = automationsData.isAutomationActive ?: true,
                    // Espelho fora-de-contrato (N4): o backend sempre envia o
                    // valor (?? 5 na config existente; ?? 12 sem config). Se o
                    // fallback do backend mudar, alinhar aqui na mesma fatia.
                    hysteresisWindowMinutes = automationsData.hysteresisWindowMinutes ?: 5,
                    advanced = settingsData.toAdvancedForm()
                )
                baselineForm = form
                pendingSaveKey = null
                pendingSaveForm = null
                _uiState.value = AutomationsUiState.Loaded(
                    form = form,
                    serverVersion = automationsData.updatedAt,
                    isUnconfigured = automationsData.updatedAt == null,
                    dirty = false
                )
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                if (loadEpoch.get() != myEpoch) return@launch
                val appError = error.toAppError()
                if (appError is AppError.Unauthorized) {
                    sessionRepository.clearSession()
                }
                _uiState.value = AutomationsUiState.LoadError(
                    appError.message ?: "Não foi possível carregar as automações."
                )
            } finally {
                loadInFlight.set(false)
            }
        }
    }

    private fun SettingsAdvancedDataDto.toAdvancedForm(): AdvancedForm = AdvancedForm(
        isAutoStormActive = isAutoStormActive ?: false,
        autoStormReserveThreshold = autoStormReserveThreshold ?: 85,
        autoStormRainThresholdMm = autoStormRainThresholdMm ?: 20.0,
        autoStormPrechargeAc = autoStormPrechargeAc ?: false,
        isSmartChargingActive = isSmartChargingActive ?: false,
        minAcChargingWatts = minAcChargingWatts ?: 200,
        maxAcChargingWatts = maxAcChargingWatts ?: 1000,
        chargeOnlyOffPeak = chargeOnlyOffPeak ?: false,
        cloudyPrechargeActive = cloudyPrechargeActive ?: false,
        isTimeOfUseActive = isTimeOfUseActive ?: false,
        isDynamicTariffActive = isDynamicTariffActive ?: false,
        timeOfUseWeekdaysOnly = timeOfUseWeekdaysOnly ?: false,
        peakStartTime = peakStartTime ?: "17:30",
        peakEndTime = peakEndTime ?: "21:00",
        intermediateStartTime = intermediateStartTime,
        intermediateEndTime = intermediateEndTime,
        peakDischargeReserveLimit = peakDischargeReserveLimit ?: 30,
        peakReserveThreshold = peakReserveThreshold ?: 20,
        blockAcChargingDuringPeak = blockAcChargingDuringPeak ?: false,
        isDaylightOnlyActive = isDaylightOnlyActive ?: false,
        isAdaptiveHysteresisActive = isAdaptiveHysteresisActive ?: false,
        minAdaptiveThreshold = minAdaptiveThreshold ?: 20,
        maxAdaptiveThreshold = maxAdaptiveThreshold ?: 60
    )

    // ---------- Edicao (dirty derivado do baseline do servidor) ----------

    fun onTurnOnThresholdChange(value: Float) {
        updateForm { form ->
            val turnOn = value.toInt().coerceIn(1, 100)
            val turnOff = minOf(form.turnOffThreshold, turnOn - 1).coerceAtLeast(0)
            form.copy(turnOnThreshold = turnOn, turnOffThreshold = turnOff)
        }
    }

    fun onTurnOffThresholdChange(value: Float) {
        updateForm { form ->
            val turnOff = value.toInt().coerceIn(0, 99)
            val turnOn = maxOf(form.turnOnThreshold, turnOff + 1).coerceAtMost(100)
            form.copy(turnOnThreshold = turnOn, turnOffThreshold = turnOff)
        }
    }

    fun onAutomationActiveChange(value: Boolean) {
        updateForm { it.copy(isAutomationActive = value) }
    }

    fun onHysteresisChange(value: Float) {
        updateForm { it.copy(hysteresisWindowMinutes = value.toInt().coerceIn(2, 30)) }
    }

    fun onAdvancedChange(transform: (AdvancedForm) -> AdvancedForm) {
        updateForm { it.copy(advanced = transform(it.advanced)) }
    }

    private fun updateForm(transform: (AutomationsForm) -> AutomationsForm) {
        _uiState.update { current ->
            val loaded = current as? AutomationsUiState.Loaded ?: return@update current
            val newForm = transform(loaded.form)
            loaded.copy(form = newForm, dirty = newForm != baselineForm)
        }
    }

    // ---------- Salvamento transacional ----------

    fun save() {
        val loaded = _uiState.value as? AutomationsUiState.Loaded ?: return
        if (loaded.saveState is SaveState.Saving) return
        if (!loaded.dirty) return
        val validationError = validate(loaded.form)
        if (validationError != null) {
            _uiState.update {
                (it as AutomationsUiState.Loaded).copy(
                    saveState = SaveState.ValidationError(validationError)
                )
            }
            return
        }
        launchSave(loaded.form, loaded.serverVersion)
    }

    /** Retry da mesma intencao (429 pos-janela, ambiguo, em-andamento, 5xx). */
    fun retrySave() {
        val loaded = _uiState.value as? AutomationsUiState.Loaded ?: return
        when (val state = loaded.saveState) {
            is SaveState.RateLimited -> if (clock.nowMs() < state.untilMs) return
            SaveState.OfflineAmbiguous,
            SaveState.InProgress -> Unit
            is SaveState.Failed -> if (!state.retryable) return
            else -> return
        }
        // A decisão da chave (reuso só com o mesmo payload) vive num ponto
        // único no launchSave — retrySave apenas valida e lança (M3T-B1).
        val validationError = validate(loaded.form)
        if (validationError != null) {
            _uiState.update {
                (it as AutomationsUiState.Loaded).copy(
                    saveState = SaveState.ValidationError(validationError)
                )
            }
            return
        }
        launchSave(loaded.form, loaded.serverVersion)
    }

    /** Escolha explicita pos-409: salvar de novo como intencao NOVA sobre a versao atual. */
    fun saveOverServerVersion() {
        val loaded = _uiState.value as? AutomationsUiState.Loaded ?: return
        val conflict = loaded.saveState as? SaveState.Conflict ?: return
        // 409 sem versão do servidor (ex.: idempotency_key_reused) NÃO é
        // conflito de versão: sobrescrever lançaria escrita sem
        // expectedUpdatedAt pelo caminho legado — nunca oferecer (M3T-B1).
        val serverVersion = conflict.serverVersion ?: return
        val validationError = validate(loaded.form)
        if (validationError != null) {
            _uiState.update {
                (it as AutomationsUiState.Loaded).copy(
                    saveState = SaveState.ValidationError(validationError)
                )
            }
            return
        }
        // Intencao NOVA sobre a versão do 409: chave nova forcada no launchSave.
        launchSave(loaded.form, serverVersion, forceNewKey = true)
    }

    /** Descartar a edicao em favor do servidor (mesmo caminho do reload com confirmacao). */
    fun reloadFromConflict() {
        _uiState.update {
            (it as? AutomationsUiState.Loaded)?.copy(confirmingDiscard = true) ?: it
        }
    }

    fun dismissSaveResult() {
        _uiState.update { current ->
            val loaded = current as? AutomationsUiState.Loaded ?: return@update current
            loaded.copy(saveState = SaveState.Idle)
        }
    }

    private fun launchSave(
        form: AutomationsForm,
        expectedVersion: String?,
        forceNewKey: Boolean = false
    ) {
        if (!saveInFlight.compareAndSet(false, true)) return
        // PONTO ÚNICO de decisão da chave (M3T-B1): a pendente só é reutilizada
        // para o MESMO payload. Payload divergente (edição após ambiguidade)
        // ou intenção pós-409 gera chave nova ANTES do POST — nunca o par
        // misto (payload novo + chave velha) que vira 409 reused sem versão.
        val key = if (!forceNewKey && pendingSaveKey != null && pendingSaveForm == form) {
            pendingSaveKey!!
        } else {
            idGenerator().also {
                pendingSaveKey = it
                pendingSaveForm = form
            }
        }
        _uiState.update {
            (it as AutomationsUiState.Loaded).copy(saveState = SaveState.Saving)
        }
        viewModelScope.launch {
            try {
                val response = automationsApi.saveAutomations(
                    AutomationsPostRequest(
                        turnOnThreshold = form.turnOnThreshold,
                        turnOffThreshold = form.turnOffThreshold,
                        isAutomationActive = form.isAutomationActive,
                        hysteresisWindowMinutes = form.hysteresisWindowMinutes,
                        expectedUpdatedAt = expectedVersion,
                        advanced = form.advanced.toDto()
                    ),
                    key
                )
                if (!response.success) {
                    pendingSaveKey = null
                    pendingSaveForm = null
                    _uiState.update {
                        (it as AutomationsUiState.Loaded).copy(
                            saveState = SaveState.BusinessError(
                                response.message ?: "O servidor recusou o salvamento."
                            )
                        )
                    }
                    return@launch
                }
                pendingSaveKey = null
                pendingSaveForm = null
                baselineForm = form
                _uiState.update { current ->
                    val loaded = current as AutomationsUiState.Loaded
                    loaded.copy(
                        form = form,
                        serverVersion = response.data?.updatedAt ?: expectedVersion,
                        isUnconfigured = false,
                        dirty = false,
                        saveState = SaveState.Saved(
                            response.message ?: "Automações salvas."
                        )
                    )
                }
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                applySaveFailure(error.toAppError())
            } finally {
                saveInFlight.set(false)
            }
        }
    }

    private fun applySaveFailure(appError: AppError) {
        when (appError) {
            is AppError.RateLimited -> {
                val seconds = appError.retryAfterSeconds ?: DEFAULT_RATE_LIMIT_SECONDS
                val untilMs = clock.nowMs() + seconds.coerceAtLeast(1) * 1000L
                _uiState.update {
                    (it as AutomationsUiState.Loaded).copy(
                        saveState = SaveState.RateLimited(seconds, untilMs)
                    )
                }
            }
            is AppError.Offline, is AppError.UnknownRetryable -> {
                _uiState.update {
                    (it as AutomationsUiState.Loaded).copy(
                        saveState = SaveState.OfflineAmbiguous
                    )
                }
            }
            is AppError.Conflict409 -> {
                if (appError.errorCode == "idempotency_in_progress") {
                    _uiState.update {
                        (it as AutomationsUiState.Loaded).copy(
                            saveState = SaveState.InProgress
                        )
                    }
                } else {
                    // Intencao encerrada sem persistir: as escolhas (recarregar ou
                    // salvar como intencao nova) gerenciam chave/versao.
                    pendingSaveKey = null
                    pendingSaveForm = null
                    _uiState.update {
                        (it as AutomationsUiState.Loaded).copy(
                            saveState = SaveState.Conflict(
                                serverVersion = appError.serverVersion,
                                message = appError.message
                                    ?: "As automações mudaram no servidor."
                            )
                        )
                    }
                }
            }
            is AppError.Unauthorized -> {
                sessionRepository.clearSession()
                pendingSaveKey = null
                pendingSaveForm = null
                _uiState.update {
                    (it as AutomationsUiState.Loaded).copy(
                        saveState = SaveState.Failed(
                            "Sessão expirada. Faça login novamente.",
                            retryable = false
                        )
                    )
                }
            }
            is AppError.Validation -> {
                pendingSaveKey = null
                pendingSaveForm = null
                _uiState.update {
                    (it as AutomationsUiState.Loaded).copy(
                        saveState = SaveState.ValidationError(
                            appError.message ?: "Dados inválidos."
                        )
                    )
                }
            }
            is AppError.BusinessFailure -> {
                pendingSaveKey = null
                pendingSaveForm = null
                _uiState.update {
                    (it as AutomationsUiState.Loaded).copy(
                        saveState = SaveState.BusinessError(
                            appError.message ?: "O servidor recusou o salvamento."
                        )
                    )
                }
            }
            is AppError.Server -> {
                _uiState.update {
                    (it as AutomationsUiState.Loaded).copy(
                        saveState = SaveState.Failed(
                            appError.message ?: "Erro interno do servidor.",
                            retryable = true
                        )
                    )
                }
            }
            else -> {
                _uiState.update {
                    (it as AutomationsUiState.Loaded).copy(
                        saveState = SaveState.Failed(
                            appError.message ?: "Erro inesperado ao salvar.",
                            retryable = true
                        )
                    )
                }
            }
        }
    }

    private fun validate(form: AutomationsForm): String? {
        if (form.turnOffThreshold >= form.turnOnThreshold) {
            return "O limite de desligamento deve ser menor que o limite de ativação."
        }
        val advanced = form.advanced
        val timeRegex = Regex("^([01]\\d|2[0-3]):([0-5]\\d)$")
        if (!timeRegex.matches(advanced.peakStartTime) ||
            !timeRegex.matches(advanced.peakEndTime)
        ) {
            return "Horários da ponta inválidos (formato HH:mm)."
        }
        if (advanced.intermediateStartTime != null &&
            !timeRegex.matches(advanced.intermediateStartTime)
        ) {
            return "Horário intermediário inválido (formato HH:mm)."
        }
        if (advanced.intermediateEndTime != null &&
            !timeRegex.matches(advanced.intermediateEndTime)
        ) {
            return "Horário intermediário inválido (formato HH:mm)."
        }
        if (advanced.minAcChargingWatts >= advanced.maxAcChargingWatts) {
            return "A potência mínima de recarga deve ser menor que a máxima."
        }
        if (advanced.minAdaptiveThreshold >= advanced.maxAdaptiveThreshold) {
            return "O limite adaptativo mínimo deve ser menor que o máximo."
        }
        return null
    }

    private companion object {
        const val DEFAULT_RATE_LIMIT_SECONDS = 30
    }
}
