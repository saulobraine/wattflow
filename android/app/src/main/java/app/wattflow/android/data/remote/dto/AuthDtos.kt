package app.wattflow.android.data.remote.dto

import kotlinx.serialization.Serializable

/**
 * DTOs fiéis ao contrato A1 implementado no backend
 * (`docs/android-native/impl-a1-backend-contrato.md` §2). Campos novos do servidor
 * são tolerados via `ignoreUnknownKeys=true` no Json do Retrofit (§3.4).
 */

@Serializable
data class MobileSessionDto(
    val accessToken: String,
    val accessExpiresAt: String,
    val refreshToken: String,
    val refreshExpiresAt: String,
    val tokenType: String = "Bearer"
)

@Serializable
data class WattFlowUserDto(
    val id: String,
    val email: String,
    val fullName: String? = null
)

@Serializable
data class LoginRequest(
    val email: String,
    val password: String,
    /** Null = omitir no fio; o servidor assume `true` (rememberMe efetivo volta na resposta). */
    val rememberMe: Boolean? = null
)

/** Resposta comum de login (sem 2FA) e login-2fa (completo). */
@Serializable
data class LoginResponse(
    val success: Boolean = false,
    val requiresTwoFactor: Boolean = false,
    /** Presente apenas no ramo que exige o segundo passo TOTP. */
    val challengeToken: String? = null,
    val message: String? = null,
    val rememberMeEffective: Boolean? = null,
    val mobileSession: MobileSessionDto? = null,
    val user: WattFlowUserDto? = null
)

@Serializable
data class LoginTwoFactorRequest(
    val challengeToken: String,
    val token: String,
    /**
     * Repetir a mesma escolha do primeiro passo: o servidor não carrega o
     * `rememberMe` dentro do challengeToken (contrato aditivo A1).
     */
    val rememberMe: Boolean? = null
)

@Serializable
data class RefreshRequest(
    val refreshToken: String
)

@Serializable
data class RefreshResponse(
    val success: Boolean = false,
    val message: String? = null,
    /** `invalid_refresh_token` | `refresh_token_reused` nos 401 terminais. */
    val error: String? = null,
    val mobileSession: MobileSessionDto? = null
)

@Serializable
data class LogoutDeviceResponse(
    val success: Boolean = false,
    val message: String? = null,
    val scope: String? = null,
    val error: String? = null
)

/** Registro M7 (freeze F9A §5): fullName opcional; senha 12-128 no servidor. */
@Serializable
data class RegisterRequestDto(
    val email: String,
    val password: String,
    val fullName: String? = null
)

/**
 * 201 do registro: `mobileSession` SO quando a familia mobile persiste
 * (fail-closed `null` no servidor) — nunca presumir sessao sem o par.
 */
@Serializable
data class RegisterResponseDto(
    val success: Boolean = false,
    val message: String? = null,
    val user: WattFlowUserDto? = null,
    val mobileSession: MobileSessionDto? = null
)

@Serializable
data class MeResponse(
    val isAuthenticated: Boolean = false,
    val user: WattFlowUserDto? = null,
    /** Presente apenas quando a autenticação veio por Bearer validado. */
    val authTransport: String? = null,
    val mobileExpiresAt: String? = null,
    val message: String? = null
)
