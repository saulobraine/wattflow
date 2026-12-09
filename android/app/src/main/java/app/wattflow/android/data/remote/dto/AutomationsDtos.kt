package app.wattflow.android.data.remote.dto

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

/** Grupo avancado (23 campos) tal como o servidor aceita em `advanced`. */
@Serializable
data class AdvancedDto(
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
