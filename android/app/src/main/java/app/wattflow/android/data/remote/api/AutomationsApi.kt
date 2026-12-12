package app.wattflow.android.data.remote.api

import app.wattflow.android.data.remote.dto.AutomationsPostRequest
import app.wattflow.android.data.remote.dto.AutomationsPostResponseDto
import app.wattflow.android.data.remote.dto.AutomationsResponseDto
import app.wattflow.android.data.remote.dto.SettingsAdvancedResponseDto
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.POST

/**
 * Contrato do M3: leitura de automacoes (com versao) + grupo avancado do
 * settings, e UM POST transacional unico com optimistic locking
 * (`expectedUpdatedAt`) e chave de idempotencia por intencao (SEN-06).
 * Nunca dois POSTs (fecha o partial save C07 do fluxo web).
 */
interface AutomationsApi {

    @GET("api/automations")
    suspend fun getAutomations(): AutomationsResponseDto

    @GET("api/settings")
    suspend fun getSettingsAdvanced(): SettingsAdvancedResponseDto

    @POST("api/automations")
    suspend fun saveAutomations(
        @Body request: AutomationsPostRequest,
        @Header("Idempotency-Key") idempotencyKey: String
    ): AutomationsPostResponseDto
}
