package app.wattflow.android.data.remote.api

import app.wattflow.android.data.remote.dto.PushTokenDeleteRequestDto
import app.wattflow.android.data.remote.dto.PushTokenRegisterRequestDto
import app.wattflow.android.data.remote.dto.PushTokenResponseDto
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.POST

/**
 * Registro de dispositivo para push (M7, cliente AUTENTICADO/Bearer):
 * upsert por hash do token no servidor; DELETE revoga logicamente.
 * 409 `device_limit` e 429 viram estados nomeados no PushRepository.
 */
interface PushApi {

    @POST("api/mobile/devices/push-token")
    suspend fun registerPushToken(@Body request: PushTokenRegisterRequestDto): PushTokenResponseDto

    @DELETE("api/mobile/devices/push-token")
    suspend fun unregisterPushToken(@Body request: PushTokenDeleteRequestDto): PushTokenResponseDto
}
