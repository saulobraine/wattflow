package app.wattflow.android.ui.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.wattflow.android.core.network.AppError
import app.wattflow.android.core.network.toAppError
import app.wattflow.android.core.time.WattFlowClock
import app.wattflow.android.data.remote.api.SettingsApi
import app.wattflow.android.data.remote.dto.BatteryHealthDataDto
import app.wattflow.android.data.remote.dto.DiscoverDeviceDto
import app.wattflow.android.data.remote.dto.DiscoverRequestDto
import app.wattflow.android.data.remote.dto.SettingsDataDto
import app.wattflow.android.data.remote.dto.SettingsPostRequestDto
import app.wattflow.android.data.remote.dto.TestNotificationRequestDto
import app.wattflow.android.data.repository.SessionRepository
import app.wattflow.android.data.repository.SessionState
import dagger.hilt.android.lifecycle.HiltViewModel
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import javax.inject.Inject
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import retrofit2.HttpException

private const val DEFAULT_ENDPOINT = "https://api.ecoflow.com"

/**
 * Formularios das secoes que salvam separado (credenciais ≠ notificacoes ≠
 * economia). Numeros como texto digitado (parse+validacao no save).
 * Secretos comecam VAZIOS: vazio no payload = mantem o armazenado —
 * o segredo salvo nunca e pre-preenchido nem trafega de volta.
 */
data class CredentialsForm(
    val endpointRegion: String = DEFAULT_ENDPOINT,
    val accessKey: String = "",
    val secretInput: String = "",
    val serialNumber: String = "",
    val tuyaAccessId: String = "",
    val tuyaSecretInput: String = "",
    val tuyaDeviceId: String = "",
    val tuyaEndpointRegion: String = ""
)

data class NotificationsForm(
    val botTokenInput: String = "",
    val telegramChatId: String = "",
    val whatsappPhoneNumber: String = "",
    val whatsappApiKeyInput: String = "",
    val isNotificationActive: Boolean = false,
    val isTelegramActive: Boolean = true,
    val isWhatsAppActive: Boolean = true
)

data class EconomyForm(
    val energyCostPerKwh: String = "",
    val currencySymbol: String = "R$",
    val batteryCapacityWh: String = "",
    val totalCapexBrl: String = "",
    val installationDate: String = "",
    val annualEnergyInflationRate: String = "",
    val targetPaybackYears: String = "",
    val capexNotes: String = "",
    val latitude: String = "",
    val longitude: String = ""
)

/** Presenca/mascara dos secretos salvos (do GET) — nunca o valor. */
data class SavedSecretsMeta(
    val hasEcoflowAccessSecret: Boolean = false,
    val ecoflowAccessSecretMasked: String? = null,
    val hasTuyaAccessSecret: Boolean = false,
    val tuyaAccessSecretMasked: String? = null,
    val hasTelegramBotToken: Boolean = false,
    val telegramBotTokenMasked: String? = null,
    val hasWhatsappApiKey: Boolean = false,
    val whatsappApiKeyMasked: String? = null
)

enum class SettingsSection { CREDENTIALS, NOTIFICATIONS, ECONOMY }

sealed interface SettingsSaveState {
    data object Idle : SettingsSaveState
    data object Saving : SettingsSaveState
    data object Saved : SettingsSaveState
    data class BusinessError(val message: String) : SettingsSaveState
    data class ValidationError(val message: String) : SettingsSaveState
    data class RateLimited(val untilMs: Long) : SettingsSaveState
    data object OfflineAmbiguous : SettingsSaveState

    /** 409 versionado: versao atual do servidor (null = sem versao, sem sobrescrita). */
    data class Conflict(val serverVersion: String?, val message: String) : SettingsSaveState

    /** 400 version_required do servidor: estado nomeado, nunca caminho feliz. */
    data class VersionRequired(val message: String) : SettingsSaveState
    data class Failed(val message: String, val retryable: Boolean) : SettingsSaveState
}

sealed interface DiscoverUiState {
    data object Idle : DiscoverUiState
    data object Loading : DiscoverUiState

    /** Lista (vazia = sucesso honesto, nao erro). Escolher e ato separado. */
    data class Listed(val devices: List<DiscoverDeviceDto>, val count: Int) : DiscoverUiState
    data class Failed(val message: String, val errorCode: String? = null) : DiscoverUiState
}

sealed interface TestChannelUiState {
    data object Idle : TestChannelUiState
    data object Sending : TestChannelUiState
    data class Ok(val message: String) : TestChannelUiState
    data class Failed(val message: String) : TestChannelUiState
}

sealed interface HealthUiState {
    data object Loading : HealthUiState
    data class Ready(val data: BatteryHealthDataDto) : HealthUiState

    /** 404 do servidor: sem configuracao/BMS indisponivel (nomeado). */
    data object NotConfigured : HealthUiState
    data class Failed(val message: String) : HealthUiState
}

sealed interface SettingsUiState {
    data object Loading : SettingsUiState

    data class LoadError(
        val message: String,
        val rateLimitedUntilMs: Long? = null
    ) : SettingsUiState

    /** Sem configuracao salva: onboarding BYOK em 3 passos que nao persiste nada ao cancelar. */
    data class Unconfigured(
        val step: Int = 1,
        val credentials: CredentialsForm = CredentialsForm(),
        val chosenDevice: DiscoverDeviceDto? = null,
        val discover: DiscoverUiState = DiscoverUiState.Idle,
        val saveState: SettingsSaveState = SettingsSaveState.Idle,
        val confirmingWizardSave: Boolean = false
    ) : SettingsUiState

    data class Loaded(
        val credentials: CredentialsForm,
        val notifications: NotificationsForm,
        val economy: EconomyForm,
        val savedSecrets: SavedSecretsMeta,
        val serverVersion: String?,
        val serverData: SettingsDataDto,
        val dirtyCredentials: Boolean = false,
        val dirtyNotifications: Boolean = false,
        val dirtyEconomy: Boolean = false,
        val saveState: SettingsSaveState = SettingsSaveState.Idle,
        val savingSection: SettingsSection? = null,
        val confirmingDiscard: Boolean = false,
        val confirmingSerialChange: Boolean = false,
        val discover: DiscoverUiState = DiscoverUiState.Idle,
        val chosenDevice: DiscoverDeviceDto? = null,
        val telegramTest: TestChannelUiState = TestChannelUiState.Idle,
        val whatsappTest: TestChannelUiState = TestChannelUiState.Idle,
        val health: HealthUiState = HealthUiState.Loading,
        val rateLimitedUntilMs: Long? = null
    ) : SettingsUiState {
        val hasUnsavedEdits: Boolean
            get() = dirtyCredentials || dirtyNotifications || dirtyEconomy
    }
}

/**
 * Ajustes M5 sobre o freeze:
 * - GET sem data = nao configurado (wizard 3 passos; cancelar nao persiste);
 * - cada secao salva separada com trava de voo unica, epoch e UMA chave de
 *   idempotencia por intencao decidida num ponto unico no launchSave
 *   (payload igual reusa, divergente gera nova — padrao M3T-B1);
 * - POST sempre com expectedUpdatedAt lido; 409 expoe a versao do servidor
 *   com escolha explicita; version_required vira estado nomeado — nunca
 *   caminho feliz nem sobrescrita silenciosa;
 * - secretos: campo comeco vazio; vazio/mascarado no payload = mantem o
 *   armazenado (montado so com campos gravaveis — server-owned fora);
 * - discover nunca auto-seleciona: escolher serial e salvar sao atos
 *   separados (serial trocada pede confirmacao nomeada antes do POST);
 * - offline bloqueia salvar/testar sem enfileirar; 429 por Retry-After sem
 *   loop; 401 limpa a sessao. Nenhum log com corpo/segredo.
 */
@HiltViewModel
class SettingsViewModel @Inject constructor(
    private val settingsApi: SettingsApi,
    private val sessionRepository: SessionRepository,
    private val clock: WattFlowClock,
    private val idGenerator: () -> String
) : ViewModel() {

    val sessionState: StateFlow<SessionState> = sessionRepository.state

    private val _uiState = MutableStateFlow<SettingsUiState>(SettingsUiState.Loading)
    val uiState: StateFlow<SettingsUiState> = _uiState.asStateFlow()

    private val loadInFlight = AtomicBoolean(false)
    private val saveInFlight = AtomicBoolean(false)
    private val testInFlight = AtomicBoolean(false)
    private val loadEpoch = AtomicLong(0)

    private var baselineCredentials: CredentialsForm? = null
    private var baselineNotifications: NotificationsForm? = null
    private var baselineEconomy: EconomyForm? = null

    private var pendingSaveKey: String? = null
    private var pendingSavePayload: SettingsPostRequestDto? = null
    private var pendingSaveSection: SettingsSection? = null

    @Volatile
    private var rateLimitedUntilMs: Long? = null

    private val healthInFlight = AtomicBoolean(false)
    private val discoverInFlight = AtomicBoolean(false)

    /**
     * F7J: o resultado da health mora aqui tambem — o fetch inicial pode
     * terminar ANTES do settings montar o Loaded (404 pre-config) e o
     * estado nao pode se perder (era o loading preso do S6).
     */
    @Volatile
    private var lastHealthState: HealthUiState = HealthUiState.Loading

    init {
        load()
        loadHealth()
    }

    /** Ao (re)entrar na tela, health em erro/nao-configurada e recarregada sozinha. */
    fun onScreenEntered() {
        val health = lastHealthState
        if (health is HealthUiState.Failed || health is HealthUiState.NotConfigured) {
            loadHealth()
        }
    }

    // ---------- Carregamento ----------

    fun retryLoad() = load()

    fun reload() {
        val current = _uiState.value
        val dirty = when (current) {
            is SettingsUiState.Loaded -> current.hasUnsavedEdits
            is SettingsUiState.Unconfigured ->
                current.credentials != CredentialsForm() || current.chosenDevice != null
            else -> false
        }
        if (dirty) {
            _uiState.update {
                when (it) {
                    is SettingsUiState.Loaded -> it.copy(confirmingDiscard = true)
                    is SettingsUiState.Unconfigured -> it.copy(step = it.step)
                    else -> it
                }
            }
            if (current is SettingsUiState.Unconfigured) {
                // Wizard sujo: recarregar pede confirmacao via mesmo flag do Loaded nao existe aqui;
                // o descarte do wizard acontece pelo Cancelar (nada persistido).
                return
            }
            return
        }
        load()
    }

    fun confirmReloadDiscard() {
        _uiState.update {
            (it as? SettingsUiState.Loaded)?.copy(confirmingDiscard = false) ?: it
        }
        load()
    }

    fun cancelReloadDiscard() {
        _uiState.update {
            (it as? SettingsUiState.Loaded)?.copy(confirmingDiscard = false) ?: it
        }
    }

    fun hasUnsavedEdits(): Boolean = when (val state = _uiState.value) {
        is SettingsUiState.Loaded -> state.hasUnsavedEdits
        is SettingsUiState.Unconfigured ->
            state.credentials != CredentialsForm() || state.chosenDevice != null
        else -> false
    }

    fun rateLimitRemainingMs(): Long? {
        val until = rateLimitedUntilMs ?: return null
        val remaining = until - clock.nowMs()
        return if (remaining > 0) remaining else null
    }

    private fun load() {
        if (rateLimitRemainingMs() != null) return
        if (!loadInFlight.compareAndSet(false, true)) return
        val myEpoch = loadEpoch.incrementAndGet()
        _uiState.value = SettingsUiState.Loading
        viewModelScope.launch {
            try {
                val response = settingsApi.getSettings()
                if (loadEpoch.get() != myEpoch) return@launch
                if (!response.success) {
                    _uiState.value = SettingsUiState.LoadError(
                        response.message ?: "Não foi possível carregar os ajustes."
                    )
                    return@launch
                }
                val data = response.data
                if (data == null) {
                    baselineCredentials = null
                    baselineNotifications = null
                    baselineEconomy = null
                    pendingSaveKey = null
                    pendingSavePayload = null
                    _uiState.value = SettingsUiState.Unconfigured()
                } else {
                    applyLoaded(data)
                }
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                if (loadEpoch.get() != myEpoch) return@launch
                val until = applyErrorSideEffects(error)
                _uiState.value = SettingsUiState.LoadError(
                    message = error.message ?: "Não foi possível carregar os ajustes.",
                    rateLimitedUntilMs = until
                )
            } finally {
                loadInFlight.set(false)
            }
        }
    }

    private fun applyLoaded(data: SettingsDataDto) {
        val credentials = data.toCredentialsForm()
        val notifications = data.toNotificationsForm()
        val economy = data.toEconomyForm()
        baselineCredentials = credentials
        baselineNotifications = notifications
        baselineEconomy = economy
        pendingSaveKey = null
        pendingSavePayload = null
        _uiState.value = SettingsUiState.Loaded(
            credentials = credentials,
            notifications = notifications,
            economy = economy,
            savedSecrets = data.toSavedSecretsMeta(),
            serverVersion = data.updatedAt,
            serverData = data,
            health = lastHealthState
        )
    }

    private fun SettingsDataDto.toCredentialsForm(): CredentialsForm = CredentialsForm(
        endpointRegion = ecoflowEndpointRegion?.takeIf { it.isNotBlank() } ?: DEFAULT_ENDPOINT,
        accessKey = ecoflowAccessKey ?: "",
        secretInput = "",
        serialNumber = ecoflowSerialNumber ?: "",
        tuyaAccessId = tuyaAccessId ?: "",
        tuyaSecretInput = "",
        tuyaDeviceId = tuyaDeviceId ?: "",
        tuyaEndpointRegion = tuyaEndpointRegion ?: ""
    )

    private fun SettingsDataDto.toNotificationsForm(): NotificationsForm = NotificationsForm(
        botTokenInput = "",
        telegramChatId = telegramChatId ?: "",
        whatsappPhoneNumber = whatsappPhoneNumber ?: "",
        whatsappApiKeyInput = "",
        isNotificationActive = isNotificationActive ?: false,
        isTelegramActive = isTelegramActive ?: true,
        isWhatsAppActive = isWhatsAppActive ?: true
    )

    private fun SettingsDataDto.toEconomyForm(): EconomyForm = EconomyForm(
        energyCostPerKwh = energyCostPerKwh?.let(::trimNumber) ?: "",
        currencySymbol = currencySymbol?.takeIf { it.isNotBlank() } ?: "R$",
        batteryCapacityWh = batteryCapacityWh?.toString() ?: "",
        totalCapexBrl = totalCapexBrl?.let(::trimNumber) ?: "",
        installationDate = installationDate ?: "",
        annualEnergyInflationRate = annualEnergyInflationRate?.let(::trimNumber) ?: "",
        targetPaybackYears = targetPaybackYears?.let(::trimNumber) ?: "",
        capexNotes = capexNotes ?: "",
        latitude = latitude?.toString() ?: "",
        longitude = longitude?.toString() ?: ""
    )

    private fun trimNumber(value: Double): String =
        if (value == value.toLong().toDouble()) value.toLong().toString() else value.toString()

    private fun SettingsDataDto.toSavedSecretsMeta(): SavedSecretsMeta = SavedSecretsMeta(
        hasEcoflowAccessSecret = hasEcoflowAccessSecret ?: false,
        ecoflowAccessSecretMasked = ecoflowAccessSecretMasked,
        hasTuyaAccessSecret = hasTuyaAccessSecret ?: false,
        tuyaAccessSecretMasked = tuyaAccessSecretMasked,
        hasTelegramBotToken = hasTelegramBotToken ?: false,
        telegramBotTokenMasked = telegramBotTokenMasked,
        hasWhatsappApiKey = hasWhatsappApiKey ?: false,
        whatsappApiKeyMasked = whatsappApiKeyMasked
    )

    // ---------- Edicao dos formularios (dirty derivado do baseline) ----------

    fun onCredentialsChange(transform: (CredentialsForm) -> CredentialsForm) {
        _uiState.update { current ->
            when (current) {
                is SettingsUiState.Loaded -> {
                    val form = transform(current.credentials)
                    current.copy(
                        credentials = form,
                        dirtyCredentials = form != baselineCredentials
                    )
                }
                is SettingsUiState.Unconfigured ->
                    current.copy(credentials = transform(current.credentials))
                else -> current
            }
        }
    }

    fun onNotificationsChange(transform: (NotificationsForm) -> NotificationsForm) {
        _uiState.update { current ->
            val loaded = current as? SettingsUiState.Loaded ?: return@update current
            val form = transform(loaded.notifications)
            loaded.copy(
                notifications = form,
                dirtyNotifications = form != baselineNotifications
            )
        }
    }

    fun onEconomyChange(transform: (EconomyForm) -> EconomyForm) {
        _uiState.update { current ->
            val loaded = current as? SettingsUiState.Loaded ?: return@update current
            val form = transform(loaded.economy)
            loaded.copy(economy = form, dirtyEconomy = form != baselineEconomy)
        }
    }

    // ---------- Wizard BYOK (nao configurado) ----------

    fun wizardNext() {
        _uiState.update {
            val current = it as? SettingsUiState.Unconfigured ?: return@update it
            current.copy(step = (current.step + 1).coerceAtMost(3))
        }
    }

    fun wizardBack() {
        _uiState.update {
            val current = it as? SettingsUiState.Unconfigured ?: return@update it
            current.copy(step = (current.step - 1).coerceAtLeast(1))
        }
    }

    fun requestWizardSaveConfirmation() {
        _uiState.update {
            (it as? SettingsUiState.Unconfigured)?.copy(confirmingWizardSave = true) ?: it
        }
    }

    fun cancelWizardSave() {
        _uiState.update {
            (it as? SettingsUiState.Unconfigured)?.copy(confirmingWizardSave = false) ?: it
        }
    }

    // ---------- Payloads por secao (so campos gravaveis; vazio = nao toca) ----------

    private fun parseOptionalDouble(text: String): Double? =
        text.trim().replace(',', '.').toDoubleOrNull()

    private fun parseOptionalInt(text: String): Int? =
        text.trim().replace(',', '.').toDoubleOrNull()?.toInt()

    private fun buildCredentialsPayload(
        form: CredentialsForm,
        expectedVersion: String?
    ): SettingsPostRequestDto = SettingsPostRequestDto(
        expectedUpdatedAt = expectedVersion,
        ecoflowEndpointRegion = form.endpointRegion.trim().takeIf { it.isNotBlank() },
        ecoflowAccessKey = form.accessKey.trim().takeIf { it.isNotBlank() },
        // Secreto vazio = mantem o armazenado (nunca enviar mascara nem vazio).
        ecoflowAccessSecret = form.secretInput.takeIf { it.isNotBlank() },
        ecoflowSerialNumber = form.serialNumber.trim().takeIf { it.isNotBlank() },
        tuyaAccessId = form.tuyaAccessId.trim().takeIf { it.isNotBlank() },
        tuyaAccessSecret = form.tuyaSecretInput.takeIf { it.isNotBlank() },
        tuyaDeviceId = form.tuyaDeviceId.trim().takeIf { it.isNotBlank() },
        tuyaEndpointRegion = form.tuyaEndpointRegion.trim().takeIf { it.isNotBlank() }
    )

    private fun buildNotificationsPayload(
        form: NotificationsForm,
        expectedVersion: String?
    ): SettingsPostRequestDto = SettingsPostRequestDto(
        expectedUpdatedAt = expectedVersion,
        telegramBotToken = form.botTokenInput.takeIf { it.isNotBlank() },
        telegramChatId = form.telegramChatId.trim().takeIf { it.isNotBlank() },
        whatsappPhoneNumber = form.whatsappPhoneNumber.trim().takeIf { it.isNotBlank() },
        whatsappApiKey = form.whatsappApiKeyInput.takeIf { it.isNotBlank() },
        isNotificationActive = form.isNotificationActive,
        isTelegramActive = form.isTelegramActive,
        isWhatsAppActive = form.isWhatsAppActive
    )

    /**
     * Retorna null (e grava ValidationError, 0 POST) quando um numero
     * DIGITADO nao parseia; campo em branco e omitido (nao toca o servidor).
     */
    private fun buildEconomyPayload(
        form: EconomyForm,
        expectedVersion: String?
    ): SettingsPostRequestDto? {
        var invalidField: String? = null
        fun doubleField(text: String, field: String): Double? {
            if (text.isBlank()) return null
            val parsed = parseOptionalDouble(text)
            if (parsed == null && invalidField == null) invalidField = field
            return parsed
        }
        fun intField(text: String, field: String): Int? {
            if (text.isBlank()) return null
            val parsed = parseOptionalInt(text)
            if (parsed == null && invalidField == null) invalidField = field
            return parsed
        }
        val energy = doubleField(form.energyCostPerKwh, "tarifa de energia")
        val capacity = intField(form.batteryCapacityWh, "capacidade da bateria")
        val capex = doubleField(form.totalCapexBrl, "investimento total")
        val inflation = doubleField(form.annualEnergyInflationRate, "inflação energética")
        val years = doubleField(form.targetPaybackYears, "meta de payback")
        val latitude = doubleField(form.latitude, "latitude")
        val longitude = doubleField(form.longitude, "longitude")
        invalidField?.let { field ->
            setSaveState(
                SettingsSaveState.ValidationError("Valor inválido em $field. Confira o número digitado.")
            )
            return null
        }
        return SettingsPostRequestDto(
            expectedUpdatedAt = expectedVersion,
            energyCostPerKwh = energy,
            currencySymbol = form.currencySymbol.trim().takeIf { it.isNotBlank() },
            batteryCapacityWh = capacity,
            totalCapexBrl = capex,
            installationDate = form.installationDate.trim().takeIf { it.isNotBlank() },
            annualEnergyInflationRate = inflation,
            targetPaybackYears = years,
            capexNotes = form.capexNotes.trim().takeIf { it.isNotBlank() },
            latitude = latitude,
            longitude = longitude
        )
    }

    private fun setSaveState(state: SettingsSaveState) {
        _uiState.update { current ->
            when (current) {
                is SettingsUiState.Loaded -> current.copy(saveState = state)
                is SettingsUiState.Unconfigured -> current.copy(saveState = state)
                else -> current
            }
        }
    }

    // ---------- Salvamento por secao ----------

    fun saveCredentials() {
        val loaded = _uiState.value as? SettingsUiState.Loaded ?: return
        // Serial trocada pede confirmacao nomeada antes de qualquer POST.
        val baseline = baselineCredentials
        if (baseline != null &&
            loaded.credentials.serialNumber.trim().isNotBlank() &&
            loaded.credentials.serialNumber.trim() != baseline.serialNumber.trim()
        ) {
            _uiState.update {
                (it as? SettingsUiState.Loaded)?.copy(confirmingSerialChange = true) ?: it
            }
            return
        }
        launchSectionSave(SettingsSection.CREDENTIALS)
    }

    fun confirmSerialChangeSave() {
        _uiState.update {
            (it as? SettingsUiState.Loaded)?.copy(confirmingSerialChange = false) ?: it
        }
        launchSectionSave(SettingsSection.CREDENTIALS, forceNewKey = true)
    }

    fun cancelSerialChange() {
        _uiState.update {
            (it as? SettingsUiState.Loaded)?.copy(confirmingSerialChange = false) ?: it
        }
    }

    fun saveNotifications() = launchSectionSave(SettingsSection.NOTIFICATIONS)

    fun saveEconomy() = launchSectionSave(SettingsSection.ECONOMY)

    /** Save final do wizard (criacao sem versao). Confirmacao nomeada na tela. */
    fun saveWizard() {
        val current = _uiState.value as? SettingsUiState.Unconfigured ?: return
        val form = current.credentials
        val missing = mutableListOf<String>()
        if (form.accessKey.isBlank()) missing.add("Access Key")
        if (form.secretInput.isBlank()) missing.add("Secret Key")
        if (form.serialNumber.isBlank()) missing.add("Serial Number")
        if (missing.isNotEmpty()) {
            setSaveState(
                SettingsSaveState.ValidationError(
                    "Preencha ${missing.joinToString(", ")} para salvar a estação."
                )
            )
            return
        }
        val payload = buildCredentialsPayload(form, expectedVersion = null)
        launchSave(payload, SettingsSection.CREDENTIALS, forceNewKey = false)
    }

    private fun launchSectionSave(section: SettingsSection, forceNewKey: Boolean = false) {
        val loaded = _uiState.value as? SettingsUiState.Loaded ?: return
        if (loaded.serverVersion == null) {
            // Linha existente sem versao: nunca tratar como caminho feliz.
            setSaveState(
                SettingsSaveState.VersionRequired(
                    "O servidor não informou a versão desta configuração. Recarregue antes de salvar."
                )
            )
            return
        }
        val payload = when (section) {
            SettingsSection.CREDENTIALS ->
                buildCredentialsPayload(loaded.credentials, loaded.serverVersion)
            SettingsSection.NOTIFICATIONS ->
                buildNotificationsPayload(loaded.notifications, loaded.serverVersion)
            SettingsSection.ECONOMY ->
                buildEconomyPayload(loaded.economy, loaded.serverVersion) ?: return
        }
        launchSave(payload, section, forceNewKey)
    }

    /** Retry da intencao pendente (ambiguo/5xx/429 pos-janela) com o formulario atual. */
    fun retrySave() {
        val loaded = _uiState.value as? SettingsUiState.Loaded
        val wizard = _uiState.value as? SettingsUiState.Unconfigured
        val section = pendingSaveSection ?: return
        when {
            loaded != null -> launchSectionSave(section)
            wizard != null -> saveWizard()
            else -> return
        }
    }

    /** Escolha explicita pos-409: intencao NOVA sobre a versao atual do servidor. */
    fun saveOverServerVersion() {
        val loaded = _uiState.value as? SettingsUiState.Loaded ?: return
        val conflict = loaded.saveState as? SettingsSaveState.Conflict ?: return
        val serverVersion = conflict.serverVersion ?: return
        val section = pendingSaveSection ?: loaded.savingSection ?: return
        val payload = when (section) {
            SettingsSection.CREDENTIALS ->
                buildCredentialsPayload(loaded.credentials, serverVersion)
            SettingsSection.NOTIFICATIONS ->
                buildNotificationsPayload(loaded.notifications, serverVersion)
            SettingsSection.ECONOMY -> {
                // buildEconomyPayload grava ValidationError em estado divergente do
                // conflito; aceitavel: validacao continua tendo precedencia.
                buildEconomyPayload(loaded.economy, serverVersion) ?: return
            }
        }
        launchSave(payload, section, forceNewKey = true)
    }

    /** Descartar a edicao em favor do servidor (dirty guard de sempre). */
    fun reloadFromConflict() {
        _uiState.update {
            (it as? SettingsUiState.Loaded)?.copy(confirmingDiscard = true) ?: it
        }
    }

    fun dismissSaveResult() {
        setSaveState(SettingsSaveState.Idle)
    }

    /**
     * PONTO UNICO de decisao da chave (padrao M3T-B1): a pendente so e
     * reutilizada para o MESMO payload; divergiu (ou intencao pos-409) gera
     * chave nova antes do POST — nunca o par misto.
     */
    private fun launchSave(
        payload: SettingsPostRequestDto,
        section: SettingsSection,
        forceNewKey: Boolean
    ) {
        if (rateLimitRemainingMs() != null) return
        if (!saveInFlight.compareAndSet(false, true)) return
        val key = if (!forceNewKey && pendingSaveKey != null && pendingSavePayload == payload) {
            pendingSaveKey!!
        } else {
            idGenerator().also {
                pendingSaveKey = it
                pendingSavePayload = payload
            }
        }
        pendingSaveSection = section
        setSavingSection(section)
        viewModelScope.launch {
            try {
                val response = settingsApi.saveSettings(payload, key)
                if (!response.success) {
                    pendingSaveKey = null
                    pendingSavePayload = null
                    setSaveState(
                        SettingsSaveState.BusinessError(
                            response.message ?: "O servidor recusou o salvamento."
                        )
                    )
                    return@launch
                }
                pendingSaveKey = null
                pendingSavePayload = null
                pendingSaveSection = null
                onSaveSuccess(section, response.data?.updatedAt)
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                onSaveError(section, error)
            } finally {
                saveInFlight.set(false)
                setSavingSection(null, keepState = true)
            }
        }
    }

    private fun setSavingSection(section: SettingsSection?, keepState: Boolean = false) {
        _uiState.update { current ->
            when (current) {
                is SettingsUiState.Loaded -> current.copy(
                    savingSection = section,
                    saveState = if (keepState) current.saveState else SettingsSaveState.Saving
                )
                is SettingsUiState.Unconfigured -> current
                else -> current
            }
        }
    }

    private fun onSaveSuccess(section: SettingsSection, newVersion: String?) {
        val current = _uiState.value as? SettingsUiState.Loaded
        if (current == null) {
            // Wizard: criacao concluida — recarrega para montar o Loaded real.
            setSaveState(SettingsSaveState.Saved)
            load()
            return
        }
        // Captura o que foi DIGITADO antes de limpar (presenca do secreto salvo).
        val typedEcoflowSecret = current.credentials.secretInput.isNotBlank()
        val typedTuyaSecret = current.credentials.tuyaSecretInput.isNotBlank()
        val typedTelegramToken = current.notifications.botTokenInput.isNotBlank()
        val typedWhatsappKey = current.notifications.whatsappApiKeyInput.isNotBlank()
        val credentials = if (section == SettingsSection.CREDENTIALS) {
            current.credentials.copy(secretInput = "", tuyaSecretInput = "")
        } else {
            current.credentials
        }
        val notifications = if (section == SettingsSection.NOTIFICATIONS) {
            current.notifications.copy(botTokenInput = "", whatsappApiKeyInput = "")
        } else {
            current.notifications
        }
        // Baseline novo FORA do update (transform de StateFlow pode reexecutar).
        if (section == SettingsSection.CREDENTIALS) baselineCredentials = credentials
        if (section == SettingsSection.NOTIFICATIONS) baselineNotifications = notifications
        if (section == SettingsSection.ECONOMY) baselineEconomy = current.economy
        _uiState.update { state ->
            val loaded = state as? SettingsUiState.Loaded ?: return@update state
            loaded.copy(
                credentials = credentials,
                notifications = notifications,
                serverVersion = newVersion ?: loaded.serverVersion,
                savedSecrets = loaded.savedSecrets.copy(
                    hasEcoflowAccessSecret = loaded.savedSecrets.hasEcoflowAccessSecret || typedEcoflowSecret,
                    hasTuyaAccessSecret = loaded.savedSecrets.hasTuyaAccessSecret || typedTuyaSecret,
                    hasTelegramBotToken = loaded.savedSecrets.hasTelegramBotToken || typedTelegramToken,
                    hasWhatsappApiKey = loaded.savedSecrets.hasWhatsappApiKey || typedWhatsappKey
                ),
                dirtyCredentials = credentials != baselineCredentials,
                dirtyNotifications = notifications != baselineNotifications,
                dirtyEconomy = loaded.economy != baselineEconomy,
                saveState = SettingsSaveState.Saved
            )
        }
    }

    private fun onSaveError(section: SettingsSection, error: Exception) {
        val appError = error.toAppError()
        when (appError) {
            is AppError.Unauthorized -> {
                sessionRepository.clearSession()
                setSaveState(
                    SettingsSaveState.Failed(appError.message ?: "Sessão expirada.", retryable = false)
                )
            }
            is AppError.Validation -> {
                pendingSaveKey = null
                pendingSavePayload = null
                if (appError.errorCode == "version_required") {
                    setSaveState(SettingsSaveState.VersionRequired(appError.message ?: "Versão obrigatória."))
                } else {
                    setSaveState(SettingsSaveState.ValidationError(appError.message ?: "Dados inválidos."))
                }
            }
            is AppError.Conflict409 -> setSaveState(
                SettingsSaveState.Conflict(appError.serverVersion, appError.message ?: "Conflito de versão.")
            )
            is AppError.RateLimited -> {
                val until = clock.nowMs() + (appError.retryAfterSeconds ?: 60) * 1000L
                rateLimitedUntilMs = until
                setSaveState(SettingsSaveState.RateLimited(until))
            }
            is AppError.Offline -> setSaveState(SettingsSaveState.OfflineAmbiguous)
            is AppError.Server -> setSaveState(
                SettingsSaveState.Failed(appError.message ?: "Erro no servidor.", retryable = true)
            )
            is AppError.BusinessFailure -> {
                pendingSaveKey = null
                pendingSavePayload = null
                setSaveState(SettingsSaveState.BusinessError(appError.message ?: "Erro ao salvar."))
            }
            else -> setSaveState(
                SettingsSaveState.Failed(appError.message ?: "Erro ao salvar.", retryable = true)
            )
        }
    }

    // ---------- Discover (somente leitura; escolher e ato separado) ----------

    fun discover() {
        if (rateLimitRemainingMs() != null) return
        // B-2 (F7L): le o estado ANTES do CAS — o return pre-CAS nunca vaza a guarda.
        val credentialsForm = when (val state = _uiState.value) {
            is SettingsUiState.Loaded -> state.credentials
            is SettingsUiState.Unconfigured -> state.credentials
            else -> return
        }
        // P3a (F7H): guarda de voo do discover — duplo toque nao duplica a busca.
        if (!discoverInFlight.compareAndSet(false, true)) return
        setDiscoverState(DiscoverUiState.Loading)
        viewModelScope.launch {
            try {
                val response = settingsApi.discoverDevices(
                    DiscoverRequestDto(
                        accessKey = credentialsForm.accessKey.trim().takeIf { it.isNotBlank() },
                        accessSecret = credentialsForm.secretInput.takeIf { it.isNotBlank() },
                        endpointRegion = credentialsForm.endpointRegion.trim().takeIf { it.isNotBlank() }
                    )
                )
                if (!response.success) {
                    setDiscoverState(
                        DiscoverUiState.Failed(
                            response.message ?: "Não foi possível descobrir dispositivos.",
                            response.error
                        )
                    )
                    return@launch
                }
                setDiscoverState(
                    DiscoverUiState.Listed(
                        devices = response.devices,
                        count = response.count ?: response.devices.size
                    )
                )
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                val appError = error.toAppError()
                if (appError is AppError.Unauthorized) sessionRepository.clearSession()
                if (appError is AppError.RateLimited) {
                    rateLimitedUntilMs =
                        clock.nowMs() + (appError.retryAfterSeconds ?: 60) * 1000L
                }
                setDiscoverState(
                    DiscoverUiState.Failed(
                        message = appError.message ?: "Não foi possível descobrir dispositivos.",
                        errorCode = (appError as? AppError.Validation)?.errorCode
                    )
                )
            } finally {
                discoverInFlight.set(false)
            }
        }
    }

    private fun setDiscoverState(discover: DiscoverUiState) {
        _uiState.update { current ->
            when (current) {
                is SettingsUiState.Loaded -> current.copy(discover = discover)
                is SettingsUiState.Unconfigured -> current.copy(discover = discover)
                else -> current
            }
        }
    }

    /**
     * Escolher serial preenche o formulario (dirty) — NADA e salvo aqui.
     * A persistencia continua sendo o Salvar da secao (com confirmacao
     * nomeada quando o serial difere do salvo).
     */
    fun chooseDevice(device: DiscoverDeviceDto) {
        val serial = device.sn ?: return
        _uiState.update { current ->
            when (current) {
                is SettingsUiState.Loaded -> {
                    val form = current.credentials.copy(serialNumber = serial)
                    current.copy(
                        credentials = form,
                        chosenDevice = device,
                        dirtyCredentials = form != baselineCredentials
                    )
                }
                is SettingsUiState.Unconfigured -> current.copy(
                    credentials = current.credentials.copy(serialNumber = serial),
                    chosenDevice = device
                )
                else -> current
            }
        }
    }

    fun dismissDiscover() {
        setDiscoverState(DiscoverUiState.Idle)
    }

    // ---------- Test notification (sempre 200: tratar pelo corpo) ----------

    fun testChannel(channel: String) {
        if (rateLimitRemainingMs() != null) return
        val loaded = _uiState.value as? SettingsUiState.Loaded ?: return
        if (!testInFlight.compareAndSet(false, true)) return
        setTestState(channel, TestChannelUiState.Sending)
        val form = loaded.notifications
        val request = when (channel) {
            "TELEGRAM" -> TestNotificationRequestDto(
                channel = channel,
                telegramBotToken = form.botTokenInput.takeIf { it.isNotBlank() },
                telegramChatId = form.telegramChatId.trim().takeIf { it.isNotBlank() }
            )
            "WHATSAPP" -> TestNotificationRequestDto(
                channel = channel,
                whatsappPhoneNumber = form.whatsappPhoneNumber.trim().takeIf { it.isNotBlank() },
                whatsappApiKey = form.whatsappApiKeyInput.takeIf { it.isNotBlank() }
            )
            else -> {
                testInFlight.set(false)
                setTestState(channel, TestChannelUiState.Failed("Canal não suportado nesta tela."))
                return
            }
        }
        viewModelScope.launch {
            try {
                val response = settingsApi.testNotification(request)
                if (response.success) {
                    setTestState(
                        channel,
                        TestChannelUiState.Ok(
                            response.message ?: "Notificação de teste enviada."
                        )
                    )
                } else {
                    // Falha de entrega em 200: o detalhe mora no corpo.
                    setTestState(
                        channel,
                        TestChannelUiState.Failed(
                            response.errorDetails ?: response.message
                                ?: "O canal recusou a notificação de teste."
                        )
                    )
                }
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                val appError = error.toAppError()
                if (appError is AppError.Unauthorized) sessionRepository.clearSession()
                if (appError is AppError.RateLimited) {
                    rateLimitedUntilMs =
                        clock.nowMs() + (appError.retryAfterSeconds ?: 60) * 1000L
                }
                setTestState(
                    channel,
                    TestChannelUiState.Failed(
                        appError.message ?: "Não foi possível testar o canal."
                    )
                )
            } finally {
                testInFlight.set(false)
            }
        }
    }

    private fun setTestState(channel: String, state: TestChannelUiState) {
        _uiState.update { current ->
            val loaded = current as? SettingsUiState.Loaded ?: return@update current
            when (channel) {
                "TELEGRAM" -> loaded.copy(telegramTest = state)
                "WHATSAPP" -> loaded.copy(whatsappTest = state)
                else -> loaded
            }
        }
    }

    // ---------- Battery health (leitura; nulos = indisponivel) ----------

    fun refreshHealth() {
        loadHealth()
    }

    private fun loadHealth() {
        if (!healthInFlight.compareAndSet(false, true)) return
        setHealthState(HealthUiState.Loading)
        viewModelScope.launch {
            try {
                val response = settingsApi.getBatteryHealth()
                val data = response.data
                setHealthState(
                    if (response.success && data != null) {
                        HealthUiState.Ready(data)
                    } else {
                        HealthUiState.Failed(
                            response.message ?: "Saúde da bateria indisponível."
                        )
                    }
                )
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                if (error is HttpException && error.code() == 404) {
                    setHealthState(HealthUiState.NotConfigured)
                    return@launch
                }
                val appError = error.toAppError()
                if (appError is AppError.Unauthorized) sessionRepository.clearSession()
                setHealthState(
                    HealthUiState.Failed(
                        appError.message ?: "Saúde da bateria indisponível."
                    )
                )
            } finally {
                healthInFlight.set(false)
            }
        }
    }

    private fun setHealthState(health: HealthUiState) {
        // F7J: o campo guarda o resultado mesmo sem Loaded montado — nada se perde.
        lastHealthState = health
        _uiState.update { current ->
            (current as? SettingsUiState.Loaded)?.copy(health = health) ?: current
        }
    }

    // ---------- Efeitos de erro comuns ----------

    /** Retorna o until do 429 (se houver) e limpa a sessao num 401. */
    private fun applyErrorSideEffects(error: Throwable): Long? {
        val appError = error.toAppError()
        return when (appError) {
            is AppError.Unauthorized -> {
                sessionRepository.clearSession()
                null
            }
            is AppError.RateLimited -> {
                val until = clock.nowMs() + (appError.retryAfterSeconds ?: 60) * 1000L
                rateLimitedUntilMs = until
                until
            }
            else -> rateLimitedUntilMs?.takeIf { clock.nowMs() < it }
        }
    }
}
