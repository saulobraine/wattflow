package app.wattflow.android.data.remote.dto

import kotlinx.serialization.Serializable

/**
 * Contrato M6 (freeze impl-m6-backend): perfil (email exige senha),
 * troca de senha (sucesso invalida a familia mobile), 2FA SETUP/VERIFY/
 * DISABLE e sessoes legiveis (passkey nao existe no servidor — nunca
 * prometer). Sync DTO pequeno ao lado.
 */

@Serializable
data class ProfileGetResponseDto(
    val success: Boolean = false,
    val message: String? = null,
    val data: ProfileDataDto? = null
)

@Serializable
data class ProfileDataDto(
    val id: String? = null,
    val email: String? = null,
    val fullName: String? = null,
    val createdAt: String? = null,
    val updatedAt: String? = null,
    val twoFactorEnabled: Boolean? = null
)

@Serializable
data class ProfilePatchRequestDto(
    val fullName: String? = null,
    val email: String? = null,
    /** Obrigatoria quando `email` muda (400 sem ela; 401 se errada). */
    val currentPassword: String? = null
)

@Serializable
data class ProfilePatchResponseDto(
    val success: Boolean = false,
    val message: String? = null,
    val data: ProfileDataDto? = null
)

@Serializable
data class ChangePasswordRequestDto(
    val currentPassword: String,
    val newPassword: String
)

@Serializable
data class SimpleAuthResponseDto(
    val success: Boolean = false,
    val message: String? = null
)

/** POST /api/auth/2fa — VERIFY nunca envia `secret` (o servidor rejeita). */
@Serializable
data class TwoFactorRequestDto(
    val action: String,
    val token: String? = null,
    val currentPassword: String? = null
)

@Serializable
data class TwoFactorResponseDto(
    val success: Boolean = false,
    val message: String? = null,
    val data: TwoFactorDataDto? = null
)

@Serializable
data class TwoFactorDataDto(
    val secret: String? = null,
    val otpauthUrl: String? = null,
    val qrCodeDataUrl: String? = null,
    val twoFactorEnabled: Boolean? = null
)

@Serializable
data class SessionsListResponseDto(
    val success: Boolean = false,
    val message: String? = null,
    val data: SessionsListDataDto? = null
)

@Serializable
data class SessionsListDataDto(
    val sessions: List<SessionItemDto> = emptyList()
)

@Serializable
data class SessionItemDto(
    val id: String? = null,
    val userAgent: String? = null,
    val ip: String? = null,
    val createdAt: String? = null,
    val lastSeenAt: String? = null,
    val expiresAt: String? = null,
    val isCurrent: Boolean? = null
)

@Serializable
data class RevokeSessionsResponseDto(
    val success: Boolean = false,
    val message: String? = null,
    val data: RevokeSessionsDataDto? = null
)

@Serializable
data class RevokeSessionsDataDto(
    val revokedCount: Int? = null
)

/** POST /api/sync (Bearer do usuario): resultado pequeno do servidor. */
@Serializable
data class SyncResponseDto(
    val success: Boolean = false,
    val skipped: Boolean? = null,
    val message: String? = null,
    val data: SyncResultDto? = null
)

@Serializable
data class SyncResultDto(
    val hasExecutedSuccessfully: Boolean? = null,
    val batteryPercentage: Double? = null,
    val solarWatts: Double? = null,
    val outputWatts: Double? = null,
    val triggeredAction: String? = null,
    val detailMessage: String? = null,
    val actionTaken: String? = null,
    val isDaylightStandby: Boolean? = null
)
