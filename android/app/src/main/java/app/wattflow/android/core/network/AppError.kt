package app.wattflow.android.core.network

import java.io.IOException
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import retrofit2.HttpException

/**
 * Erros tipados consumidos pela UI (plano SS3.8). A fundacao so mapeia; telas/repositorios
 * dos marcos decidem exibicao, retry e reconciliacao.
 * M1: `Unauthorized` e `RateLimited` carregam a mensagem do servidor quando ela existe
 * (um 401 de login invalido nao pode dizer "sessao expirada").
 */
sealed class AppError(
    message: String?,
    cause: Throwable? = null
) : Exception(message, cause) {

    /** 401 apos tentativa de refresh (ou sem refresh disponivel), ou credencial recusada. */
    class Unauthorized(
        message: String = "Não foi possível autenticar. Verifique suas credenciais.",
        cause: Throwable? = null
    ) : AppError(message, cause)

    /** 429 com espera derivada de `Retry-After` (segundos ou data HTTP), quando presente. */
    class RateLimited(
        val retryAfterSeconds: Int?,
        message: String = "Muitas tentativas. Aguarde antes de tentar novamente."
    ) : AppError(message)

    /** Validacao de formulario/servidor (400/422). `errorCode` = campo `error` do corpo (ex.: version_required, invalid_endpoint_region). */
    class Validation(message: String, val errorCode: String? = null) : AppError(message)

    /** Conflito de versao (409) - optimistic locking (SS4). `errorCode` e o campo `error` machine-readable do corpo, quando presente (N3); `serverVersion` e o `data.updatedAt` atual do servidor (contrato SEN-01). */
    class Conflict409(
        message: String,
        val errorCode: String? = null,
        val serverVersion: String? = null
    ) : AppError(message)

    /** HTTP 200 com `success:false` ou outro erro de negocio do servidor. */
    class BusinessFailure(message: String) : AppError(message)

    /** Falha de IO/rede - UI mostra Offline + idade do ultimo dado (SS3.5). */
    class Offline(cause: Throwable? = null) : AppError("Sem conexão com o servidor.", cause)

    /** Timeout ambiguo em escrita: reconciliar por leitura, nunca reenviar as cegas (SS4). */
    class UnknownRetryable(cause: Throwable? = null) :
        AppError("Resultado desconhecido. Verifique o estado atual.", cause)

    /** 5xx inesperado. Nunca desloga (SS3.5). */
    class Server(message: String, val supportId: String? = null) : AppError(message)

    class Unknown(cause: Throwable? = null) : AppError("Erro inesperado.", cause)
}

fun Throwable.toAppError(): AppError {
    return when (this) {
        is HttpException -> httpExceptionToAppError(this)
        is IOException -> AppError.Offline(this)
        is AppError -> this
        else -> AppError.Unknown(this)
    }
}

private fun httpExceptionToAppError(error: HttpException): AppError {
    val httpResponse = error.response()
    // O errorBody so e lido uma vez: mensagem e codigo saem da mesma string.
    val body = error.response()?.errorBody()?.string().orEmpty()
    val serverMessage = extractJsonStringField(body, "message")
    return when (val code = error.code()) {
        401 -> AppError.Unauthorized(serverMessage ?: "Credencial invalida ou expirada.", error)
        429 -> AppError.RateLimited(
            retryAfterSeconds = httpResponse?.headers()?.get("Retry-After")?.let(::parseRetryAfterSeconds),
            message = serverMessage ?: "Muitas tentativas. Aguarde antes de tentar novamente."
        )
        409 -> AppError.Conflict409(
            serverMessage ?: "Conflito com o estado atual do servidor.",
            errorCode = extractJsonStringField(body, "error"),
            serverVersion = extractNestedUpdatedAt(body)
        )
        400, 422 -> AppError.Validation(
            serverMessage ?: "Dados inválidos.",
            errorCode = extractJsonStringField(body, "error")
        )
        in 500..599 -> AppError.Server(serverMessage ?: "Erro interno do servidor (HTTP $code).")
        else -> AppError.BusinessFailure(serverMessage ?: "Erro HTTP $code.")
    }
}

/** `data.updatedAt` do corpo 409 (versao atual do servidor); `null` quando ausente/nulo. */
private fun extractNestedUpdatedAt(body: String): String? {
    val match = Regex(""""data"\s*:\s*\{[^}]*"updatedAt"\s*:\s*"([^"]+)"""").find(body)
        ?: return null
    return match.groupValues[1]
}

private fun extractJsonStringField(body: String, field: String): String? {
    if (body.isBlank()) {
        return null
    }
    // Fundacao: extrai um campo string simples sem criar parser de erro dedicado.
    val match = Regex(""""$field"\s*:\s*"((?:\\.|[^"\\])*)"""").find(body) ?: return null
    return match.groupValues[1]
        .replace("\\\"", "\"")
        .replace("\\n", "\n")
        .replace("\\\\", "\\")
}

internal fun parseRetryAfterSeconds(value: String): Int? {
    value.trim().toIntOrNull()?.let { seconds ->
        return seconds.coerceAtLeast(0)
    }
    return try {
        val retryAt = ZonedDateTime.parse(value, DateTimeFormatter.RFC_1123_DATE_TIME)
        val seconds = retryAt.toEpochSecond() - ZonedDateTime.now(retryAt.zone).toEpochSecond()
        seconds.coerceAtLeast(0).toInt()
    } catch (parseError: Exception) {
        null
    }
}
