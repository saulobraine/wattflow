package app.wattflow.android.data.remote.api

import app.wattflow.android.data.remote.dto.DashboardStatusResponseDto
import retrofit2.http.GET

/**
 * Leitura de telemetria do M1 (somente GET): status consolidado usado como
 * carga inicial e fallback de polling quando o SSE nao esta LIVE.
 * O `AuthApi.dashboardStatus` (JsonObject) do scaffold A2 permanece intocado.
 */
interface TelemetryApi {

    @GET("api/dashboard-status")
    suspend fun dashboardStatus(): DashboardStatusResponseDto
}
