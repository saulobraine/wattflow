package app.wattflow.android.core.network

import app.wattflow.android.core.security.TokenStore
import java.io.IOException
import java.util.UUID
import okhttp3.Interceptor
import okhttp3.Response

/** Anexa `Authorization: Bearer <access em memória>` quando ainda não presente. */
class AuthHeaderInterceptor(
    private val tokenStore: TokenStore
) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val original = chain.request()
        val accessToken = tokenStore.accessToken
        val request = if (!accessToken.isNullOrBlank() && original.header("Authorization") == null) {
            original.newBuilder()
                .header("Authorization", "Bearer $accessToken")
                .build()
        } else {
            original
        }
        return chain.proceed(request)
    }
}

/**
 * Injeta `Idempotency-Key` (UUID por chamada HTTP) em POSTs sem chave explícita.
 * A chave definitiva por *intenção* de comando físico pertence à outbox/repositório
 * do marco correspondente (§4 do plano) — este interceptor é só a rede da fundação.
 */
class IdempotencyKeyInterceptor : Interceptor {
    @Throws(IOException::class)
    override fun intercept(chain: Interceptor.Chain): Response {
        val original = chain.request()
        val request = if (original.method == "POST" && original.header("Idempotency-Key") == null) {
            original.newBuilder()
                .header("Idempotency-Key", UUID.randomUUID().toString())
                .build()
        } else {
            original
        }
        return chain.proceed(request)
    }
}
