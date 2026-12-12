package app.wattflow.android.core.network

import app.wattflow.android.data.remote.dto.RefreshResponse
import app.wattflow.android.support.FakeAuthApi
import app.wattflow.android.support.FakeTokenStore
import app.wattflow.android.support.fakeMobileSession
import java.io.IOException
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.Response as RetrofitResponse

/**
 * M1-B1: falha transitória de refresh (rede/5xx/429) propaga como IOException
 * recuperável preservando os tokens; só o 401 definitivo limpa e sinaliza.
 * Oraculo por estado da store + contagem de callbacks, nao log visual.
 */
class TokenAuthenticatorTransientTest {

    private fun unauthorizedResponse(accessToken: String): okhttp3.Response {
        val request = Request.Builder()
            .url("http://127.0.0.1/api/auth/me")
            .header("Authorization", "Bearer $accessToken")
            .build()
        return okhttp3.Response.Builder()
            .request(request)
            .protocol(Protocol.HTTP_1_1)
            .code(401)
            .message("Unauthorized")
            .build()
    }

    private fun errorResponse(code: Int): RetrofitResponse<RefreshResponse> =
        RetrofitResponse.error(
            code,
            "{\"success\":false}".toResponseBody("application/json".toMediaType())
        )

    private fun storeCompleta() = FakeTokenStore().apply {
        accessToken = "access-velho"
        refreshToken = "refresh-velho"
    }

    @Test
    fun refresh_com_ioexception_preserva_sessao_e_propaga() {
        val store = storeCompleta()
        val api = FakeAuthApi().apply {
            refreshHandler = { throw IOException("sem rede") }
        }
        var expiredCalls = 0
        val authenticator = TokenAuthenticator(store, api) { expiredCalls++ }

        assertThrows(IOException::class.java) {
            authenticator.authenticate(null, unauthorizedResponse("access-velho"))
        }

        assertEquals("access-velho", store.accessToken)
        assertEquals("refresh-velho", store.refreshToken)
        assertTrue(!store.cleared)
        assertEquals(0, expiredCalls)
        assertEquals(1, api.refreshCalls.get())
    }

    @Test
    fun refresh_5xx_preserva_sessao_e_propaga() {
        val store = storeCompleta()
        val api = FakeAuthApi().apply { refreshHandler = { errorResponse(500) } }
        var expiredCalls = 0
        val authenticator = TokenAuthenticator(store, api) { expiredCalls++ }

        assertThrows(IOException::class.java) {
            authenticator.authenticate(null, unauthorizedResponse("access-velho"))
        }

        assertEquals("refresh-velho", store.refreshToken)
        assertTrue(!store.cleared)
        assertEquals(0, expiredCalls)
    }

    @Test
    fun refresh_429_preserva_sessao_e_propaga() {
        val store = storeCompleta()
        val api = FakeAuthApi().apply { refreshHandler = { errorResponse(429) } }
        var expiredCalls = 0
        val authenticator = TokenAuthenticator(store, api) { expiredCalls++ }

        assertThrows(IOException::class.java) {
            authenticator.authenticate(null, unauthorizedResponse("access-velho"))
        }

        assertEquals("refresh-velho", store.refreshToken)
        assertTrue(!store.cleared)
        assertEquals(0, expiredCalls)
    }

    @Test
    fun refresh_401_limpa_sessao_e_sinaliza_expirado() {
        val store = storeCompleta()
        val api = FakeAuthApi().apply { refreshHandler = { errorResponse(401) } }
        var expiredCalls = 0
        val authenticator = TokenAuthenticator(store, api) { expiredCalls++ }

        val retry = authenticator.authenticate(null, unauthorizedResponse("access-velho"))

        assertNull(retry)
        assertTrue(store.cleared)
        assertNull(store.accessToken)
        assertNull(store.refreshToken)
        assertEquals(1, expiredCalls)
    }

    @Test
    fun sucesso_persiste_refresh_sucessor_antes_do_access() {
        val store = storeCompleta()
        val api = FakeAuthApi().apply {
            refreshHandler = {
                RetrofitResponse.success(
                    RefreshResponse(
                        success = true,
                        mobileSession = fakeMobileSession(
                            accessToken = "access-novo",
                            refreshToken = "refresh-novo"
                        )
                    )
                )
            }
        }
        val authenticator = TokenAuthenticator(store, api)

        val retry = authenticator.authenticate(null, unauthorizedResponse("access-velho"))

        assertEquals("Bearer " + "access-" + "novo", retry?.header("Authorization"))
        assertEquals("access-novo", store.accessToken)
        assertEquals("refresh-novo", store.refreshToken)
        val refreshIndex = store.events.indexOf("refresh=refresh-novo")
        val accessIndex = store.events.indexOf("access=access-novo")
        assertTrue(
            "refresh deve persistir antes do access: ${store.events}",
            refreshIndex in 0 until accessIndex
        )
    }
}
