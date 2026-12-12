package app.wattflow.android.data.remote.api

import app.wattflow.android.data.remote.dto.StormModeRequest
import app.wattflow.android.data.remote.dto.StormModeResponseDto
import app.wattflow.android.data.remote.dto.TestControlRequest
import app.wattflow.android.data.remote.dto.TestControlResponseDto
import retrofit2.http.Body
import retrofit2.http.Header
import retrofit2.http.POST

/**
 * Escritas fisicas do M2 (somente estas duas; sync/automacoes/settings sao
 * marcos seguintes). A chave de idempotencia vai EXPLICITA por intencao no
 * header: retry da mesma intencao reusa a chave; intencao nova gera chave
 * nova (contrato SEN-06 em impl-m2-backend.md). O interceptor generico do A2
 * so adiciona chave quando o header esta ausente.
 */
interface ControlApi {

    @POST("api/test-control")
    suspend fun testControl(
        @Body request: TestControlRequest,
        @Header("Idempotency-Key") idempotencyKey: String
    ): TestControlResponseDto

    @POST("api/storm-mode")
    suspend fun stormMode(
        @Body request: StormModeRequest,
        @Header("Idempotency-Key") idempotencyKey: String
    ): StormModeResponseDto
}
