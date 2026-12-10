package app.wattflow.android.data.remote.dto

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement

/**
 * Contrato M5 (freeze impl-m5-backend §§1-5): GET mascarado (sem data =
 * nao configurado), POST versionado so com campos gravaveis do schema,
 * discover somente-leitura, test-notification pelo corpo, battery/health
 * com nulos = indisponivel. Nenhum secret trafega no GET (so flags e mascaras).
 */

@Serializable
data class SettingsGetResponseDto(
    val success: Boolean = false,
    val message: String? = null,
    /** Ausente quando nao ha configuracao salva (versao efetiva null). */
    val data: SettingsDataDto? = null
)

@Serializable
data class SettingsDataDto(
    // Credenciais
    val ecoflowEndpointRegion: String? = null,
    val ecoflowAccessKey: String? = null,
    val hasEcoflowAccessSecret: Boolean? = null,
    val ecoflowAccessSecretMasked: String? = null,
    val ecoflowSerialNumber: String? = null,
    val tuyaAccessId: String? = null,
    val hasTuyaAccessSecret: Boolean? = null,
    val tuyaAccessSecretMasked: String? = null,
    val tuyaDeviceId: String? = null,
    val tuyaEndpointRegion: String? = null,
    // Notificacoes
    val hasTelegramBotToken: Boolean? = null,
    val telegramBotTokenMasked: String? = null,
    val telegramChatId: String? = null,
    val whatsappPhoneNumber: String? = null,
    val hasWhatsappApiKey: Boolean? = null,
    val whatsappApiKeyMasked: String? = null,
    val isNotificationActive: Boolean? = null,
    val isWebPushActive: Boolean? = null,
    val isTelegramActive: Boolean? = null,
    val isWhatsAppActive: Boolean? = null,
    // Economia / CAPEX
    val energyCostPerKwh: Double? = null,
    val currencySymbol: String? = null,
    val batteryCapacityWh: Int? = null,
    val totalCapexBrl: Double? = null,
    val installationDate: String? = null,
    val annualEnergyInflationRate: Double? = null,
    val targetPaybackYears: Double? = null,
    val capexNotes: String? = null,
    val latitude: Double? = null,
    val longitude: Double? = null,
    // BMS/ATS (leitura)
    val atsLifespanCycles: Int? = null,
    val atsCurrentCycles: Int? = null,
    val atsLastSwitchedAt: String? = null,
    val lastBatteryTempCelsius: Double? = null,
    val lastBatterySoh: Double? = null,
    val lastBatteryCycles: Int? = null,
    val maxRecordedBatteryTemp: Double? = null,
    val thermalWarningThreshold: Double? = null,
    val thermalShutdownThreshold: Double? = null,
    val isThermalProtectionActive: Boolean? = null,
    val isThermalThrottleActive: Boolean? = null,
    val isThermalCutoffActive: Boolean? = null,
    val ecoFlowStatus: JsonElement? = null,
    /** Versao otimista do POST versionado. */
    val updatedAt: String? = null
)

/**
 * Corpo do POST /api/settings: SOMENTE campos gravaveis do schema
 * (settingsPostBodySchema) — server-owned e ecos de leitura nunca entram.
 * Campo ausente (null omitido) = nao toca o campo no servidor. Secrets:
 * null = mantem o armazenado; valor explicito substitui.
 */
@Serializable
data class SettingsPostRequestDto(
    val expectedUpdatedAt: String? = null,
    // Credenciais
    val ecoflowEndpointRegion: String? = null,
    val ecoflowAccessKey: String? = null,
    val ecoflowAccessSecret: String? = null,
    val ecoflowSerialNumber: String? = null,
    val tuyaAccessId: String? = null,
    val tuyaAccessSecret: String? = null,
    val tuyaDeviceId: String? = null,
    val tuyaEndpointRegion: String? = null,
    // Notificacoes
    val telegramBotToken: String? = null,
    val telegramChatId: String? = null,
    val whatsappPhoneNumber: String? = null,
    val whatsappApiKey: String? = null,
    val isNotificationActive: Boolean? = null,
    val isTelegramActive: Boolean? = null,
    val isWhatsAppActive: Boolean? = null,
    // Economia / CAPEX
    val energyCostPerKwh: Double? = null,
    val currencySymbol: String? = null,
    val batteryCapacityWh: Int? = null,
    val totalCapexBrl: Double? = null,
    val installationDate: String? = null,
    val annualEnergyInflationRate: Double? = null,
    val targetPaybackYears: Double? = null,
    val capexNotes: String? = null,
    val latitude: Double? = null,
    val longitude: Double? = null
)

@Serializable
data class SettingsPostResponseDto(
    val success: Boolean = false,
    val message: String? = null,
    val data: SettingsVersionDataDto? = null
)

@Serializable
data class SettingsVersionDataDto(
    val updatedAt: String? = null
)

/** POST /api/devices/discover — somente leitura; nunca auto-seleciona. */
@Serializable
data class DiscoverRequestDto(
    val accessKey: String? = null,
    val accessSecret: String? = null,
    val endpointRegion: String? = null
)

@Serializable
data class DiscoverDeviceDto(
    val sn: String? = null,
    val deviceName: String? = null,
    val productName: String? = null,
    val online: Int? = null
)

@Serializable
data class DiscoverResponseDto(
    val success: Boolean = false,
    val message: String? = null,
    val error: String? = null,
    val devices: List<DiscoverDeviceDto> = emptyList(),
    val count: Int? = null
)

/** POST /api/test-notification — sempre 200 no desfecho: tratar pelo corpo. */
@Serializable
data class TestNotificationRequestDto(
    val channel: String,
    val telegramBotToken: String? = null,
    val telegramChatId: String? = null,
    val whatsappPhoneNumber: String? = null,
    val whatsappApiKey: String? = null
)

@Serializable
data class TestNotificationResponseDto(
    val success: Boolean = false,
    val message: String? = null,
    val channel: String? = null,
    val errorDetails: String? = null
)

/** GET /api/battery/health — nulos = indisponivel, nunca zero fabricado. */
@Serializable
data class BatteryHealthResponseDto(
    val success: Boolean = false,
    val message: String? = null,
    val data: BatteryHealthDataDto? = null
)

@Serializable
data class BatteryHealthDataDto(
    val currentTempCelsius: Double? = null,
    val maxRecordedTempCelsius: Double? = null,
    val thermalRiskLevel: String? = null,
    val isThermalProtectionActive: Boolean? = null,
    val isThermalThrottleActive: Boolean? = null,
    val isThermalCutoffActive: Boolean? = null,
    val thermalWarningThreshold: Double? = null,
    val thermalShutdownThreshold: Double? = null,
    val thermalThrottleSpeedWatts: Double? = null,
    val bmsSohPercentage: Double? = null,
    val bmsCycleCount: Int? = null,
    val nominalLifespanCycles: Int? = null,
    val remainingCyclesEstimate: Int? = null,
    val estimatedHealthPercentage: Double? = null,
    val estimatedYearsRemaining: Double? = null,
    val dailyCycleRate: Double? = null,
    val voltageVolts: Double? = null,
    val amperageAmps: Double? = null,
    val powerWatts: Double? = null,
    val recentThermalTrend: List<ThermalTrendPointDto> = emptyList(),
    val isAnalyticalBms: Boolean? = null,
    val hardwareStatus: String? = null,
    val isVoltageEstimated: Boolean? = null
)

@Serializable
data class ThermalTrendPointDto(
    val time: String? = null,
    val temperatureCelsius: Double? = null
)
