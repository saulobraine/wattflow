package app.wattflow.android.data.remote.api

import app.wattflow.android.data.remote.dto.ApplianceBatchToggleRequestDto
import app.wattflow.android.data.remote.dto.ApplianceCreateRequestDto
import app.wattflow.android.data.remote.dto.ApplianceMutationResponseDto
import app.wattflow.android.data.remote.dto.AppliancesGetResponseDto
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.Query

/**
 * Cargas M5 (freeze §6): GET (seed idempotente no servidor, totais do
 * simulador do servidor), criar (409 duplicate_appliance_name visivel),
 * toggle em lote, excluir por id (confirmacao nomeada na tela).
 */
interface AppliancesApi {

    @GET("api/appliances")
    suspend fun getAppliances(): AppliancesGetResponseDto

    @POST("api/appliances")
    suspend fun createAppliance(@Body request: ApplianceCreateRequestDto): ApplianceMutationResponseDto

    @POST("api/appliances")
    suspend fun toggleAppliances(@Body request: ApplianceBatchToggleRequestDto): ApplianceMutationResponseDto

    @DELETE("api/appliances")
    suspend fun deleteAppliance(@Query("id") id: String): ApplianceMutationResponseDto
}
