package app.wattflow.android.data.remote.api

import app.wattflow.android.data.remote.dto.ChangePasswordRequestDto
import app.wattflow.android.data.remote.dto.ProfileGetResponseDto
import app.wattflow.android.data.remote.dto.ProfilePatchRequestDto
import app.wattflow.android.data.remote.dto.ProfilePatchResponseDto
import app.wattflow.android.data.remote.dto.RevokeSessionsResponseDto
import app.wattflow.android.data.remote.dto.SessionsListResponseDto
import app.wattflow.android.data.remote.dto.SimpleAuthResponseDto
import app.wattflow.android.data.remote.dto.TwoFactorRequestDto
import app.wattflow.android.data.remote.dto.TwoFactorResponseDto
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Path

/**
 * Perfil M6 (freeze): GET/PATCH de perfil, troca de senha, 2FA
 * SETUP/VERIFY/DISABLE e sessoes legiveis. Nada de passkey (inexistente
 * no servidor — nunca prometer). Logout global vive no AuthApi.
 */
interface ProfileApi {

    @GET("api/auth/profile")
    suspend fun getProfile(): ProfileGetResponseDto

    @PATCH("api/auth/profile")
    suspend fun updateProfile(@Body request: ProfilePatchRequestDto): ProfilePatchResponseDto

    @POST("api/auth/change-password")
    suspend fun changePassword(@Body request: ChangePasswordRequestDto): SimpleAuthResponseDto

    @POST("api/auth/2fa")
    suspend fun twoFactor(@Body request: TwoFactorRequestDto): TwoFactorResponseDto

    @GET("api/auth/sessions")
    suspend fun listSessions(): SessionsListResponseDto

    @DELETE("api/auth/sessions/{id}")
    suspend fun revokeSession(@Path("id") id: String): RevokeSessionsResponseDto

    /** Revoga todas as OUTRAS sessoes (a atual sobrevive). */
    @DELETE("api/auth/sessions")
    suspend fun revokeOtherSessions(): RevokeSessionsResponseDto
}
