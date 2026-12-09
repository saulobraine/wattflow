package app.wattflow.android.core.network

import app.wattflow.android.core.security.TokenStore
import app.wattflow.android.data.remote.api.AuthApi
import app.wattflow.android.data.remote.dto.RefreshRequest
import java.io.IOException
import kotlinx.coroutines.runBlocking
import okhttp3.Authenticator
import okhttp3.Request
import okhttp3.Response
import okhttp3.Route

/**
 * Refresh single-flight (plano SS3.5): rajada de 401s gera um único `/refresh`;
 * em sucesso, replaya a requisição original com o access novo.
 *
 * Classificação de falha (M1-B1): SOMENTE o 401 definitivo do refresh limpa a
 * sessão e sinaliza expirado. `IOException`/5xx/429 são transitórios: lançam
 * [IOException] ao chamador (vira `Offline` nos repositórios) **sem limpar**
 * o refresh guardado e sem sinalizar — rede instável nunca desloga.
 * Ordem anti-kill: persiste o refresh sucessor antes do access em memória.
 *
 * O [refreshApi] deve ser criado com cliente OkHttp *sem* este authenticator
 * (instância separada no grafo Hilt) para nunca recursar.
 */
class TokenAuthenticator(
    private val tokenStore: TokenStore,
    private val refreshApi: AuthApi,
    private val onSessionExpired: () -> Unit = {}
) : Authenticator {

    private val refreshLock = Any()

    override fun authenticate(route: Route?, response: Response): Request? {
        var priorCount = 0
        var prior: Response? = response
        while (prior != null) {
            priorCount++
            if (priorCount > MAX_AUTH_ATTEMPTS) {
                return null
            }
            prior = prior.priorResponse
        }

        val originalRequest = response.request
        val requestAccessToken = originalRequest
            .header("Authorization")
            ?.removePrefix("Bearer ")
            ?.trim()

        // Outra chamada já renovou e trocou o access em memória: só replayar.
        val currentAccess = tokenStore.accessToken
        if (!currentAccess.isNullOrBlank() && requestAccessToken != currentAccess) {
            return retryWith(originalRequest, currentAccess)
        }

        synchronized(refreshLock) {
            val latestAccess = tokenStore.accessToken
            if (!latestAccess.isNullOrBlank() && requestAccessToken != latestAccess) {
                return retryWith(originalRequest, latestAccess)
            }

            val refreshToken = tokenStore.loadRefreshToken()
            if (refreshToken.isNullOrBlank()) {
                onSessionExpired()
                return null
            }

            val refreshResponse = try {
                runBlocking {
                    refreshApi.refresh(RefreshRequest(refreshToken))
                }
            } catch (error: IOException) {
                // Transitório: propaga sem limpar nem sinalizar expirado.
                throw error
            } catch (error: Exception) {
                throw IOException("Falha transitória ao renovar a sessão.", error)
            }

            if (!refreshResponse.isSuccessful) {
                if (refreshResponse.code() == 401) {
                    tokenStore.clear()
                    onSessionExpired()
                    return null
                }
                // 429/5xx/outros: transitório, propaga preservando os tokens.
                throw IOException("Renovação de sessão falhou com HTTP ${refreshResponse.code()}.")
            }

            val newMobileSession = refreshResponse.body()?.mobileSession
                ?: throw IOException("Resposta de renovação sem sessão mobile.")

            // Anti-kill: sucessor persistido ANTES de o access novo valer em RAM.
            tokenStore.saveRefreshToken(newMobileSession.refreshToken)
            tokenStore.accessToken = newMobileSession.accessToken
            return retryWith(originalRequest, newMobileSession.accessToken)
        }
    }

    private fun retryWith(original: Request, accessToken: String): Request {
        return original.newBuilder()
            .header("Authorization", "Bearer $accessToken")
            .build()
    }

    private companion object {
        const val MAX_AUTH_ATTEMPTS = 3
    }
}
