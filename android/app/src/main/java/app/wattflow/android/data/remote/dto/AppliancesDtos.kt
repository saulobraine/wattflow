package app.wattflow.android.data.remote.dto

import kotlinx.serialization.Serializable

/**
 * Contrato M5 appliances (freeze §6): GET com seed idempotente + totais do
 * simulador calculados no servidor. `batteryPercentage` e PARAMETRO do
 * simulador (fallback 80 sem telemetria viva) — nunca SOC medido.
 */

@Serializable
data class AppliancesGetResponseDto(
    val success: Boolean = false,
    val message: String? = null,
    val data: AppliancesDataDto? = null
)

@Serializable
data class AppliancesDataDto(
    val appliances: List<ApplianceDto> = emptyList(),
    val totalSimulatedWatts: Double? = null,
    val simulatedRuntimeMinutes: Double? = null,
    val formattedSimulatedRuntime: String? = null,
    val batteryCapacityWh: Int? = null,
    val batteryPercentage: Double? = null
)

@Serializable
data class ApplianceDto(
    val id: String? = null,
    val name: String? = null,
    val category: String? = null,
    val averageWatts: Int? = null,
    val isActiveInSimulation: Boolean? = null,
    val icon: String? = null,
    val createdAt: String? = null,
    val updatedAt: String? = null
)

@Serializable
data class ApplianceCreateRequestDto(
    val name: String,
    val category: String,
    val averageWatts: Int,
    val isActiveInSimulation: Boolean? = null,
    val icon: String? = null
)

@Serializable
data class ApplianceBatchToggleRequestDto(
    /**
     * Discriminador literal do applianceBatchToggleSchema (apiSchemas:571).
     * SEM default de proposito (B-1/F7L): com o Json do app
     * (encodeDefaults=false), valor igual ao default seria omitido do fio.
     */
    val action: String,
    val applianceIds: List<String>,
    val isActive: Boolean? = null
)

@Serializable
data class ApplianceMutationResponseDto(
    val success: Boolean = false,
    val message: String? = null,
    val error: String? = null,
    val data: AppliancesDataDto? = null
)
