package app.wattflow.android.core.network

import app.wattflow.android.core.security.TokenStore
import app.wattflow.android.data.remote.api.AuthApi
import app.wattflow.android.data.remote.dto.LoginRequest
import app.wattflow.android.data.remote.dto.LoginResponse
import app.wattflow.android.data.remote.dto.LoginTwoFactorRequest
import app.wattflow.android.data.remote.dto.LogoutDeviceResponse
import app.wattflow.android.data.remote.dto.MeResponse
import app.wattflow.android.data.remote.dto.MobileSessionDto
import app.wattflow.android.data.remote.dto.RefreshRequest
import app.wattflow.android.data.remote.dto.RefreshResponse
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.serialization.json.JsonObject
import okhttp3.Protocol
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Request
import okhttp3.Response
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.Response as RetrofitResponse

private class FakeTokenStore : TokenStore {
    @Volatile
    override var accessToken: String? = null

    @Volatile
    var refreshToken: String? = null

    @Volatile
    var cleared: Boolean = false

    override fun loadRefreshToken(): String? = refreshToken

    override fun saveRefreshToken(token: String) {
        refreshToken = token
    }

    override fun clear() {
        accessToken = null
        refreshToken = null
        cleared = true
    }
}

private class FakeAuthApi : AuthApi {
    val refreshCalls = AtomicInteger(0)

    @Volatile
    var refreshDelayMs: Long = 0

    @Volatile
    var refreshResult: RetrofitResponse<RefreshResponse> =
        RetrofitResponse.success(
            RefreshResponse(
                success = true,
                mobileSession = MobileSessionDto(
                    accessToken = "access-novo",
                    accessExpiresAt = "2030-01-01T00:20:00.000Z",
                    refreshToken = "refresh-novo",
                    refreshExpiresAt = "2030-01-31T00:00:00.000Z"
                )
            )
        )

    override suspend fun refresh(request: RefreshRequest): RetrofitResponse<RefreshResponse> {
        refreshCalls.incrementAndGet()
        if (refreshDelayMs > 0) {
            Thread.sleep(refreshDelayMs)
        }
        return refreshResult
    }

    override suspend fun login(request: LoginRequest): LoginResponse =
        throw UnsupportedOperationException("não usado neste teste")

    override suspend fun loginTwoFactor(request: LoginTwoFactorRequest): LoginResponse =
        throw UnsupportedOperationException("não usado neste teste")

    override suspend fun logoutDevice(): LogoutDeviceResponse =
        throw UnsupportedOperationException("não usado neste teste")

    override suspend fun logoutAll(): LogoutDeviceResponse =
        throw UnsupportedOperationException("não usado neste teste")

    override suspend fun register(
        request: app.wattflow.android.data.remote.dto.RegisterRequestDto
    ): app.wattflow.android.data.remote.dto.RegisterResponseDto =
        throw UnsupportedOperationException("não usado neste teste")

    override suspend fun me(): MeResponse =
        throw UnsupportedOperationException("não usado neste teste")

    override suspend fun dashboardStatus(): JsonObject =
        throw UnsupportedOperationException("não usado neste teste")
}

private fun unauthorizedResponse(accessToken: String): Response {
    val request = Request.Builder()
        .url("http://127.0.0.1/api/auth/me")
        .header("Authorization", "Bearer $accessToken")
        .build()
    return Response.Builder()
        .request(request)
        .protocol(Protocol.HTTP_1_1)
        .code(401)
        .message("Unauthorized")
        .build()
}

class TokenAuthenticatorTest {

    @Test
    fun refresh_com_sucesso_replaya_com_access_novo_e_persiste_refresh() {
        val store = FakeTokenStore().apply {
            accessToken = "access-velho"
            refreshToken = "refresh-velho"
        }
        val api = FakeAuthApi()
        var expiredCalls = 0
        val authenticator = TokenAuthenticator(store, api) { expiredCalls++ }

        val retry = authenticator.authenticate(null, unauthorizedResponse("access-velho"))

        assertNotNull(retry)
        assertEquals("Bearer access-novo", retry?.header("Authorization"))
        assertEquals("access-novo", store.accessToken)
        assertEquals("refresh-novo", store.refreshToken)
        assertEquals(1, api.refreshCalls.get())
        assertEquals(0, expiredCalls)
    }

    @Test
    fun access_ja_trocado_na_store_replaya_sem_chamar_refresh() {
        val store = FakeTokenStore().apply {
            accessToken = "access-novo"
            refreshToken = "refresh-novo"
        }
        val api = FakeAuthApi()
        val authenticator = TokenAuthenticator(store, api)

        val retry = authenticator.authenticate(null, unauthorizedResponse("access-velho"))

        assertEquals("Bearer access-novo", retry?.header("Authorization"))
        assertEquals(0, api.refreshCalls.get())
    }

    @Test
    fun refresh_recusado_limpa_store_e_sinaliza_expirado() {
        val store = FakeTokenStore().apply {
            accessToken = "access-velho"
            refreshToken = "refresh-velho"
        }
        val api = FakeAuthApi().apply {
            refreshResult = RetrofitResponse.error(
                401,
                okhttp3.ResponseBody.create(null, "{}")
            )
        }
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
    fun sem_refresh_token_retorna_null_sem_chamar_api() {
        val store = FakeTokenStore().apply {
            accessToken = "access-velho"
        }
        val api = FakeAuthApi()
        var expiredCalls = 0
        val authenticator = TokenAuthenticator(store, api) { expiredCalls++ }

        val retry = authenticator.authenticate(null, unauthorizedResponse("access-velho"))

        assertNull(retry)
        assertEquals(0, api.refreshCalls.get())
        assertEquals(1, expiredCalls)
    }

    @Test
    fun logout_device_com_access_expirado_replaya_post_apos_refresh() {
        // F3G/D1-H2 (camada authenticator): o retry e path-agnostic — um 401 no
        // POST /api/auth/logout-device com access expirado e refresh valido
        // replaya o POST original uma unica vez com o access novo.
        val store = FakeTokenStore().apply {
            accessToken = "access-velho"
            refreshToken = "refresh-velho"
        }
        val api = FakeAuthApi()
        val authenticator = TokenAuthenticator(store, api)
        val request = Request.Builder()
            .url("http://127.0.0.1/api/auth/logout-device")
            .header("Authorization", "Bearer access-velho")
            .post(ByteArray(0).toRequestBody(null))
            .build()
        val response401 = Response.Builder()
            .request(request)
            .protocol(Protocol.HTTP_1_1)
            .code(401)
            .message("Unauthorized")
            .build()

        val retry = authenticator.authenticate(null, response401)

        assertNotNull(retry)
        assertEquals("POST", retry?.method)
        assertEquals("Bearer " + store.accessToken, retry?.header("Authorization"))
        assertEquals(1, api.refreshCalls.get())
    }

    @Test
    fun rajada_concorrente_dispara_um_unico_refresh() {
        val store = FakeTokenStore().apply {
            accessToken = "access-velho"
            refreshToken = "refresh-velho"
        }
        val api = FakeAuthApi().apply { refreshDelayMs = 150 }
        val authenticator = TokenAuthenticator(store, api)
        val executor = Executors.newFixedThreadPool(2)
        val startLatch = CountDownLatch(1)
        try {
            val futures = (1..2).map {
                executor.submit<String?> {
                    startLatch.await()
                    authenticator.authenticate(null, unauthorizedResponse("access-velho"))
                        ?.header("Authorization")
                }
            }
            startLatch.countDown()
            val results = futures.map { it.get(10, TimeUnit.SECONDS) }
            assertEquals(listOf("Bearer access-novo", "Bearer access-novo"), results)
            assertEquals(1, api.refreshCalls.get())
        } finally {
            executor.shutdownNow()
        }
    }
}
