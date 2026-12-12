package app.wattflow.android.core.network

import app.wattflow.android.data.remote.api.AuthApi
import app.wattflow.android.data.remote.dto.LoginRequest
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import retrofit2.HttpException
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory

class AppErrorTest {

    private lateinit var server: MockWebServer
    private lateinit var api: AuthApi

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        api = Retrofit.Builder()
            .baseUrl(server.url("/"))
            .client(OkHttpClient())
            .addConverterFactory(
                Json { ignoreUnknownKeys = true }
                    .asConverterFactory("application/json".toMediaType())
            )
            .build()
            .create(AuthApi::class.java)
    }

    @After
    fun tearDown() {
        server.shutdown()
    }

    @Test
    fun mapeia_429_com_retry_after_e_mensagem_do_servidor() = runTest {
        server.enqueue(
            MockResponse()
                .setResponseCode(429)
                .setHeader("Retry-After", "30")
                .setBody("""{"success":false,"message":"Muitas tentativas de login."}""")
        )

        val error = try {
            api.login(LoginRequest("pessoa@exemplo.com", "senha", true))
            null
        } catch (exception: HttpException) {
            exception.toAppError()
        }

        assertTrue(error is AppError.RateLimited)
        assertEquals(30, (error as AppError.RateLimited).retryAfterSeconds)
        assertEquals("Muitas tentativas de login.", error.message)
    }

    @Test
    fun mapeia_409_com_codigo_machine_readable_e_mensagem() = runTest {
        server.enqueue(
            MockResponse()
                .setResponseCode(409)
                .setBody(
                    """{"success":false,"error":"idempotency_in_progress",""" +
                        """"message":"Ja existe uma requisicao em andamento."}"""
                )
        )

        val error = try {
            api.login(LoginRequest("pessoa@exemplo.com", "senha", true))
            null
        } catch (exception: HttpException) {
            exception.toAppError()
        }

        assertTrue(error is AppError.Conflict409)
        assertEquals("idempotency_in_progress", (error as AppError.Conflict409).errorCode)
        assertEquals("Ja existe uma requisicao em andamento.", error.message)
    }

    @Test
    fun mapeia_401_com_mensagem_do_servidor() = runTest {
        server.enqueue(
            MockResponse()
                .setResponseCode(401)
                .setBody("""{"success":false,"message":"Credenciais inválidas."}""")
        )

        val error = try {
            api.login(LoginRequest("pessoa@exemplo.com", "errada", true))
            null
        } catch (exception: HttpException) {
            exception.toAppError()
        }

        assertTrue(error is AppError.Unauthorized)
        assertEquals("Credenciais inválidas.", error?.message)
    }
}
