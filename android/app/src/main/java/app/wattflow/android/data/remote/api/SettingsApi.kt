package app.wattflow.android.data.remote.api

import app.wattflow.android.data.remote.dto.BatteryHealthResponseDto
import app.wattflow.android.data.remote.dto.DiscoverRequestDto
import app.wattflow.android.data.remote.dto.DiscoverResponseDto
import app.wattflow.android.data.remote.dto.SettingsGetResponseDto
import app.wattflow.android.data.remote.dto.SettingsPostRequestDto
import app.wattflow.android.data.remote.dto.SettingsPostResponseDto
import app.wattflow.android.data.remote.dto.TestNotificationRequestDto
import app.wattflow.android.data.remote.dto.TestNotificationResponseDto
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.POST

/**
 * Ajustes M5 (freeze §§1-5): GET mascarado (sem data = nao configurado),
 * POST versionado com chave de idempotencia por intencao, discover
 * somente-leitura (nunca auto-seleciona), test-notification pelo corpo,
 * battery/health com nulos = indisponivel.
 */
interface SettingsApi {

    @GET("api/settings")
    suspend fun getSettings(): SettingsGetResponseDto

    @POST("api/settings")
    suspend fun saveSettings(
        @Body request: SettingsPostRequestDto,
        @Header("Idempotency-Key") idempotencyKey: String
    ): SettingsPostResponseDto

    @POST("api/devices/discover")
    suspend fun discoverDevices(@Body request: DiscoverRequestDto): DiscoverResponseDto

    @POST("api/test-notification")
    suspend fun testNotification(@Body request: TestNotificationRequestDto): TestNotificationResponseDto

    @GET("api/battery/health")
    suspend fun getBatteryHealth(): BatteryHealthResponseDto
}
