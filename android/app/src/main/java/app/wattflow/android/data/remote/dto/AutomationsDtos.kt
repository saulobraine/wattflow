package app.wattflow.android.data.remote.dto

import kotlinx.serialization.EncodeDefault
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.Serializable

/**
 * DTOs do M3 fieis ao contrato final (`impl-m3-backend.md` SS2/SS3):
 * - GET `/api/automations` devolve limiares + `data.updatedAt` (versao
 *   otimista; `null` = nunca configurado). Falha de banco = 500 tipado
 *   `automations_unavailable` - nunca defaults.
 * - Os 23 campos `advanced` vivem no settings (`GET /api/settings`, com
 *   defaults do servidor) e sao escritos no MESMO POST transacional.
 * - POST aceita `expectedUpdatedAt`; versao velha = 409 tipado
 *   `automations_conflict` com `data.updatedAt` atual no corpo.
 */

@Serializable
data class AutomationsResponseDto(
    val success: Boolean = false,
    val message: String? = null,
    val error: String? = null,
    val data: AutomationsDataDto? = null
)

@Serializable
data class AutomationsDataDto(
    val turnOnThreshold: Int? = null,
    val turnOffThreshold: Int? = null,
    val isAutomationActive: Boolean? = null,
    val hysteresisWindowMinutes: Int? = null,
    val updatedAt: String? = null
)

@Serializable
data class SettingsAdvancedResponseDto(
    val success: Boolean = false,
    val message: String? = null,
    val error: String? = null,
    val data: SettingsAdvancedDataDto? = null
)

@Serializable
data class SettingsAdvancedDataDto(
    val updatedAt: String? = null,
    val isAutoStormActive: Boolean? = null,
    val autoStormReserveThreshold: Int? = null,
    val autoStormRainThresholdMm: Double? = null,
    val autoStormPrechargeAc: Boolean? = null,
    val isSmartChargingActive: Boolean? = null,
    val minAcChargingWatts: Int? = null,
    val maxAcChargingWatts: Int? = null,
    val chargeOnlyOffPeak: Boolean? = null,
    val cloudyPrechargeActive: Boolean? = null,
    val isTimeOfUseActive: Boolean? = null,
    val isDynamicTariffActive: Boolean? = null,
    val timeOfUseWeekdaysOnly: Boolean? = null,
    val peakStartTime: String? = null,
    val peakEndTime: String? = null,
    val intermediateStartTime: String? = null,
    val intermediateEndTime: String? = null,
    val peakDischargeReserveLimit: Int? = null,
    val peakReserveThreshold: Int? = null,
    val blockAcChargingDuringPeak: Boolean? = null,
    val isDaylightOnlyActive: Boolean? = null,
    val isAdaptiveHysteresisActive: Boolean? = null,
    val minAdaptiveThreshold: Int? = null,
    val maxAdaptiveThreshold: Int? = null
)

/**
 * Grupo avancado (23 campos) tal como o servidor aceita em `advanced`.
 * F8B/R-M5-1: os 21 campos com default nao-nulo espelham os defaults do
 * servidor para o DECODE do GET (N4), mas no POST um valor deliberadamente
 * igual ao default NAO pode sumir do fio (encodeDefaults=false omitiria e
 * o servidor manteria o valor antigo) — @EncodeDefault(ALWAYS) seletivo
 * forca a presenca sem tocar na config global do Json.
 */
@OptIn(ExperimentalSerializationApi::class)
@Serializable
data class AdvancedDto(
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val isAutoStormActive: Boolean = false,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val autoStormReserveThreshold: Int = 85,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val autoStormRainThresholdMm: Double = 20.0,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val autoStormPrechargeAc: Boolean = false,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val isSmartChargingActive: Boolean = false,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val minAcChargingWatts: Int = 200,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val maxAcChargingWatts: Int = 1000,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val chargeOnlyOffPeak: Boolean = false,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val cloudyPrechargeActive: Boolean = false,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val isTimeOfUseActive: Boolean = false,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val isDynamicTariffActive: Boolean = false,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val timeOfUseWeekdaysOnly: Boolean = false,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val peakStartTime: String = "17:30",
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val peakEndTime: String = "21:00",
    val intermediateStartTime: String? = null,
    val intermediateEndTime: String? = null,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val peakDischargeReserveLimit: Int = 30,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val peakReserveThreshold: Int = 20,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val blockAcChargingDuringPeak: Boolean = false,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val isDaylightOnlyActive: Boolean = false,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val isAdaptiveHysteresisActive: Boolean = false,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val minAdaptiveThreshold: Int = 20,
    @EncodeDefault(EncodeDefault.Mode.ALWAYS)
    val maxAdaptiveThreshold: Int = 60
)

@Serializable
data class AutomationsPostRequest(
    val turnOnThreshold: Int,
    val turnOffThreshold: Int,
    val isAutomationActive: Boolean,
    val hysteresisWindowMinutes: Int? = null,
    val expectedUpdatedAt: String? = null,
    val advanced: AdvancedDto
)

@Serializable
data class AutomationsPostResponseDto(
    val success: Boolean = false,
    val message: String? = null,
    val error: String? = null,
    val data: AutomationsDataDto? = null
)
