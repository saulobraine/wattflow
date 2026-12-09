package app.wattflow.android.data.remote.dto

import kotlinx.serialization.Serializable

/**
 * DTOs de telemetria do M1, fieis ao servidor atual:
 * - `GET /api/dashboard-status` (`DashboardStatusResponse` em
 *   `src/pages/api/dashboard-status.ts:11-54`): campos opcionais sao `null`
 *   quando nao ha fonte confiavel; nunca inventar valor aqui.
 * - SSE `GET /api/telemetry/stream`: evento `telemetry` com o snapshot de
 *   `LiveTelemetrySnapshot` (`EcoFlowMqttStreamService.ts:22-38`) mesclado
 *   com os extras do kiosk (`buildKioskTelemetryExtras`, `src/lib/kioskTelemetry.ts:18-27`).
 *   O primeiro evento pode vir com `data: null` quando ainda nao ha snapshot.
 */

@Serializable
data class DashboardStatusResponseDto(
    val success: Boolean = false,
    val isAuthenticated: Boolean? = null,
    val message: String? = null,
    val data: DashboardStatusDto? = null
)

@Serializable
data class DashboardStatusDto(
    val isConfigured: Boolean = false,
    val isAutomationActive: Boolean? = null,
    val isStormModeActive: Boolean? = null,
    val deviceMaxChargeSoc: Int? = null,
    val deviceMinDsgSoc: Int? = null,
    val lastBatteryPercentage: Double? = null,
    val lastSolarWatts: Double? = null,
    val lastOutputWatts: Double? = null,
    val lastAction: String? = null,
    val lastSyncTime: String? = null,
    val mpptVoltageVolts: Double? = null,
    val mpptCurrentAmps: Double? = null,
    val solarTodayKwh: Double? = null,
    val mpptEfficiencyPct: Double? = null,
    val mpptPowerPerSquareMeter: Double? = null,
    val dailyConsumptionKwh: Double? = null,
    val autonomyHours: Double? = null,
    val autonomyMinutes: Double? = null
)

@Serializable
data class TelemetrySnapshotDto(
    val batteryPercentage: Double? = null,
    val solarInputWatts: Double? = null,
    val outputWatts: Double? = null,
    val isAcOutputEnabled: Boolean? = null,
    val updatedAt: String? = null,
    val batteryTempCelsius: Double? = null,
    val batteryTemperature: Double? = null,
    val batterySoh: Double? = null,
    val batteryCycles: Double? = null,
    val batteryVolts: Double? = null,
    val batteryAmps: Double? = null,
    val mpptVoltageVolts: Double? = null,
    val mpptCurrentAmps: Double? = null,
    val deviceMaxChargeSoc: Double? = null,
    val deviceMinDsgSoc: Double? = null,
    val solarTodayKwh: Double? = null,
    val mpptEfficiencyPct: Double? = null,
    val mpptPowerPerSquareMeter: Double? = null,
    val dailyConsumptionKwh: Double? = null,
    val autonomyHours: Double? = null,
    val autonomyMinutes: Double? = null
)
