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
 * Desamplificacao F8L: 401 com `error:"invalid_current_password"` (senha
 * digitada errada, codigo F8K) nao renova nem repete; e qualquer cadeia ja
 * repetida uma vez (priorResponse) nao renova de novo — no maximo 1 replay.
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
        // Teto anti-loop (F8L): no massimo UMA repeticao por cadeia. Um 401
        // que ja chegou via replay nosso (priorResponse presente) nao renova
        // de novo — o 401 final propaga ao caller. Fecha o x4 mesmo para
        // 401s sem codigo, sem heuristica de rota.
        if (response.priorResponse != null) {
            return null
        }

        // 401 de credencial digitada (F8L/F8K): senha errada NAO e sessao
        // expirada. Sem renovar, sem repetir, sem limpar — a resposta
        // original segue ao caller, que nomeia o erro do servidor.
        if (isWrongCurrentPassword(response)) {
            return null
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

    /**
     * Le o campo `error` do 401 via peek limitado (nunca consome nem loga o
     * corpo). Parse tolerante: sem corpo/campo/codigo → false (comportamento
     * atual: renova e repete 1x).
     */
    private fun isWrongCurrentPassword(response: Response): Boolean {
        val body = try {
            response.peekBody(MAX_PEEK_BYTES).string()
        } catch (error: Exception) {
            return false
        }
        val match = Regex(""""error"\s*:\s*"((?:\\.|[^"\\])*)"""").find(body)
            ?: return false
        return match.groupValues[1] == "invalid_current_password"
    }

    private fun retryWith(original: Request, accessToken: String): Request {
        return original.newBuilder()
            .header("Authorization", "Bearer $accessToken")
            .build()
    }

    private companion object {
        const val MAX_PEEK_BYTES = 8_192L
    }
}
