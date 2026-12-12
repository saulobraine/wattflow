package app.wattflow.android.data.remote.dto

import kotlinx.serialization.Serializable

/**
 * Contrato push M7 (freeze F9A §§2-3): `userId` NUNCA vai no corpo (o
 * servidor deriva da sessao e responde 400 `user_id_not_allowed`).
 * Token nunca aparece em log/resposta exibida.
 */
@Serializable
data class PushTokenRegisterRequestDto(
    val token: String,
    val deviceId: String,
    val platform: String = "android",
    val appVersion: String? = null
)

@Serializable
data class PushTokenDeleteRequestDto(
    val token: String
)

@Serializable
data class PushTokenResponseDto(
    val success: Boolean = false,
    val message: String? = null,
    val data: PushTokenDataDto? = null
)

@Serializable
data class PushTokenDataDto(
    val deviceId: String? = null,
    val platform: String? = null,
    val lastSeenAt: String? = null
)
