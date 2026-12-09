package app.wattflow.android.core.network

import app.wattflow.android.data.remote.dto.RefreshResponse
import app.wattflow.android.support.FakeAuthApi
import app.wattflow.android.support.FakeTokenStore
import app.wattflow.android.support.fakeMobileSession
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import retrofit2.Response as RetrofitResponse

/**
 * F8L: desamplificacao do 401. Oraculo = contagem de requisicoes no
 * MockWebServer + contagem de refresh no fake: credencial errada = 1x sem
 * refresh; expiracao = refresh+replay (2x); replay com novo 401 PARA (1
 * renovacao no total) — antes eram ate 4 requisicoes ao endpoint por toque.
 */
class TokenAuthenticatorAmplifyTest {

    private lateinit var server: MockWebServer
    private lateinit var store: FakeTokenStore
    private lateinit var api: FakeAuthApi
    private lateinit var client: OkHttpClient
    private var expiredCalls = 0

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        store = FakeTokenStore().apply {
            accessToken = "access-velho"
            refreshToken = "refresh-velho"
        }
        api = FakeAuthApi()
        expiredCalls = 0
        val authenticator = TokenAuthenticator(store, api) { expiredCalls++ }
        client = OkHttpClient.Builder().authenticator(authenticator).build()
    }

    @After
    fun tearDown() {
        server.shutdown()
    }

    private fun patchProfile(): Request = Request.Builder()
        .url(server.url("/api/auth/profile"))
        .header("Authorization", "Bearer access-velho")
        .patch("{}".toRequestBody("application/json".toMediaType()))
        .build()

    private fun refreshOk() {
        api.refreshHandler = {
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

    @Test
    fun credencial_401_um_post_zero_refresh_sessao_intacta() {
        server.enqueue(
            MockResponse()
                .setResponseCode(401)
                .setBody(
                    "{\"success\":false,\"error\":\"invalid_current_password\"," +
                        "\"message\":\"Senha atual incorreta.\"}"
                )
        )

        client.newCall(patchProfile()).execute().use { response ->
            assertEquals(401, response.code)
        }

        assertEquals(1, server.requestCount)
        assertEquals(0, api.refreshCalls.get())
        assertEquals(0, expiredCalls)
        assertTrue(!store.cleared)
        assertEquals("access-velho", store.accessToken)
        assertEquals("refresh-velho", store.refreshToken)
    }

    @Test
    fun expiracao_401_renova_e_replaya_uma_vez() {
        server.enqueue(
            MockResponse()
                .setResponseCode(401)
                .setBody("{\"success\":false,\"message\":\"Sessao expirada.\"}")
        )
        server.enqueue(MockResponse().setResponseCode(200).setBody("{}"))
        refreshOk()

        client.newCall(patchProfile()).execute().use { response ->
            assertEquals(200, response.code)
        }

        assertEquals(2, server.requestCount)
        assertEquals(1, api.refreshCalls.get())
        server.takeRequest()
        assertEquals(
            "Bearer access-novo",
            server.takeRequest().getHeader("Authorization")
        )
    }

    @Test
    fun replay_com_novo_401_para_sem_segunda_renovacao() {
        server.enqueue(
            MockResponse()
                .setResponseCode(401)
                .setBody("{\"success\":false,\"message\":\"Sessao expirada.\"}")
        )
        server.enqueue(
            MockResponse()
                .setResponseCode(401)
                .setBody("{\"success\":false,\"message\":\"Sessao expirada.\"}")
        )
        refreshOk()

        client.newCall(patchProfile()).execute().use { response ->
            assertEquals(401, response.code)
        }

        assertEquals(2, server.requestCount)
        assertEquals(1, api.refreshCalls.get())
        assertEquals(0, expiredCalls)
    }

    @Test
    fun corpo_ilegivel_cai_no_fluxo_atual_de_refresh() {
        server.enqueue(
            MockResponse().setResponseCode(401).setBody("not-json")
        )
        server.enqueue(MockResponse().setResponseCode(200).setBody("{}"))
        refreshOk()

        client.newCall(patchProfile()).execute().use { response ->
            assertEquals(200, response.code)
        }

        assertEquals(2, server.requestCount)
        assertEquals(1, api.refreshCalls.get())
    }
}
