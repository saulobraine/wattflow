package app.wattflow.android.data.remote.api

import app.wattflow.android.data.remote.dto.LoginRequest
import app.wattflow.android.data.remote.dto.LoginResponse
import app.wattflow.android.data.remote.dto.LoginTwoFactorRequest
import app.wattflow.android.data.remote.dto.LogoutDeviceResponse
import app.wattflow.android.data.remote.dto.MeResponse
import app.wattflow.android.data.remote.dto.RefreshRequest
import app.wattflow.android.data.remote.dto.RefreshResponse
import app.wattflow.android.data.remote.dto.RegisterRequestDto
import app.wattflow.android.data.remote.dto.RegisterResponseDto
import kotlinx.serialization.json.JsonObject
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.POST

/**
 * APIs tipadas do contrato A1 (somente leitura/refresh nesta fundação).
 *
 * - [refresh] retorna `Response` porque é consumido pelo `TokenAuthenticator`;
 *   erros HTTP viram corpo/`error` em vez de exceção.
 * - [me] com Bearer inválido/expirado responde HTTP 401 no servidor — o Retrofit
 *   lança `HttpException` (mapear com `toAppError()`); sem credencial, volta
 *   `MeResponse(isAuthenticated=false)` com HTTP 200.
 * - [dashboardStatus] fica como [JsonObject] pass-through fiel ao servidor nesta
 *   fundação: o DTO de telemetria completo (§6 do plano) nasce no M1 com o
 *   `TelemetryRepository`, sem inventar campos aqui.
 */
interface AuthApi {

    @POST("api/auth/login")
    suspend fun login(@Body request: LoginRequest): LoginResponse

    @POST("api/auth/login-2fa")
    suspend fun loginTwoFactor(@Body request: LoginTwoFactorRequest): LoginResponse

    /**
     * Registro M7 (freeze F9A §5) no cliente PUBLICO (sem Bearer): 403 flag
     * desligada / 409 email duplicado / 400 senha-e-formato viram
     * HttpException tipados; 201 pode ou nao trazer `mobileSession`.
     */
    @POST("api/auth/register")
    suspend fun register(@Body request: RegisterRequestDto): RegisterResponseDto

    @POST("api/auth/refresh")
    suspend fun refresh(@Body request: RefreshRequest): Response<RefreshResponse>

    @POST("api/auth/logout-device")
    suspend fun logoutDevice(): LogoutDeviceResponse

    /**
     * Logout global (M6): POST /api/auth/logout incrementa o tokenVersion do
     * usuario no servidor — invalida TODAS as sessoes (web e mobile). Aceita
     * Bearer (CSRF so vale para cookie). Sucesso deve ser seguido de
     * `SessionRepository.clearSession()` local.
     */
    @POST("api/auth/logout")
    suspend fun logoutAll(): LogoutDeviceResponse

    @GET("api/auth/me")
    suspend fun me(): MeResponse

    @GET("api/dashboard-status")
    suspend fun dashboardStatus(): JsonObject
}
