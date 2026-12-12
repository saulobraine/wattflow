package app.wattflow.android.core.network

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test

class IdempotencyKeyInterceptorTest {

    private lateinit var server: MockWebServer
    private val client = OkHttpClient.Builder()
        .addInterceptor(IdempotencyKeyInterceptor())
        .build()

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
    }

    @After
    fun tearDown() {
        server.shutdown()
    }

    @Test
    fun post_ganha_idempotency_key_quando_ausente() {
        server.enqueue(MockResponse().setResponseCode(200).setBody("{}"))
        val request = Request.Builder()
            .url(server.url("/api/auth/login"))
            .post("{}".toRequestBody("application/json".toMediaType()))
            .build()

        client.newCall(request).execute().use { response ->
            assertEquals(200, response.code)
        }

        val recorded = server.takeRequest()
        val key = recorded.getHeader("Idempotency-Key")
        assertNotNull(key)
        assertEquals(36, key?.length)
    }

    @Test
    fun post_com_chave_explicita_preserva_a_chave_da_intencao() {
        server.enqueue(MockResponse().setResponseCode(200).setBody("{}"))
        val request = Request.Builder()
            .url(server.url("/api/auth/login"))
            .header("Idempotency-Key", "intencao-fixa-123")
            .post("{}".toRequestBody("application/json".toMediaType()))
            .build()

        client.newCall(request).execute().use { response ->
            assertEquals(200, response.code)
        }

        assertEquals("intencao-fixa-123", server.takeRequest().getHeader("Idempotency-Key"))
    }

    @Test
    fun get_nao_ganha_idempotency_key() {
        server.enqueue(MockResponse().setResponseCode(200).setBody("{}"))
        val request = Request.Builder()
            .url(server.url("/api/auth/me"))
            .build()

        client.newCall(request).execute().use { response ->
            assertEquals(200, response.code)
        }

        assertNull(server.takeRequest().getHeader("Idempotency-Key"))
    }
}
