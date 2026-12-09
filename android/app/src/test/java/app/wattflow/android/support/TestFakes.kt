package app.wattflow.android.support

import app.wattflow.android.core.network.TelemetrySseClient
import app.wattflow.android.core.security.TokenStore
import app.wattflow.android.core.time.WattFlowClock
import app.wattflow.android.data.remote.api.AuthApi
import app.wattflow.android.data.remote.api.TelemetryApi
import app.wattflow.android.data.remote.dto.DashboardStatusResponseDto
import app.wattflow.android.data.remote.dto.LoginRequest
import app.wattflow.android.data.remote.dto.LoginResponse
import app.wattflow.android.data.remote.dto.LoginTwoFactorRequest
import app.wattflow.android.data.remote.dto.LogoutDeviceResponse
import app.wattflow.android.data.remote.dto.MeResponse
import app.wattflow.android.data.remote.dto.RefreshRequest
import app.wattflow.android.data.remote.dto.RefreshResponse
import app.wattflow.android.data.remote.dto.WattFlowUserDto
import java.io.IOException
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.serialization.json.JsonObject
import retrofit2.Response as RetrofitResponse

/** TokenStore em memoria para JVM: mesma semantica do Keystore (access + refresh separados). */
class FakeTokenStore : TokenStore {
    /** Ordem das escritas sensiveis (oraculo anti-kill: refresh antes do access). */
    val events = mutableListOf<String>()

    @Volatile
    override var accessToken: String? = null
        @Synchronized set(value) {
            field = value
            events.add("access=$value")
        }

    @Volatile
    var refreshToken: String? = null

    @Volatile
    var cleared: Boolean = false

    override fun loadRefreshToken(): String? = refreshToken

    override fun saveRefreshToken(token: String) {
        synchronized(events) { events.add("refresh=$token") }
        refreshToken = token
    }

    override fun clear() {
        accessToken = null
        refreshToken = null
        cleared = true
    }
}

class FakeClock(@Volatile var now: Long = 1_700_000_000_000L) : WattFlowClock {
    override fun nowMs(): Long = now

    fun advanceMs(deltaMs: Long) {
        now += deltaMs
    }
}

val fakeUser = WattFlowUserDto(id = "usr-teste", email = "pessoa@exemplo.com", fullName = "Pessoa Teste")

fun fakeMobileSession(
    accessToken: String = "access-teste",
    refreshToken: String = "refresh-teste",
    accessExpiresAt: String = "2030-01-01T00:20:00.000Z"
) = app.wattflow.android.data.remote.dto.MobileSessionDto(
    accessToken = accessToken,
    accessExpiresAt = accessExpiresAt,
    refreshToken = refreshToken,
    refreshExpiresAt = "2030-01-31T00:00:00.000Z"
)

/**
 * AuthApi configuravel por handler, com contadores de POST/GET: o oraculo dos
 * testes de concorrencia e a CONTAGEM de chamadas, nunca log visual (SS4.2).
 */
class FakeAuthApi : AuthApi {
    val loginCalls = AtomicInteger(0)
    val totpCalls = AtomicInteger(0)
    val refreshCalls = AtomicInteger(0)
    val meCalls = AtomicInteger(0)
    val logoutCalls = AtomicInteger(0)

    @Volatile
    var lastLoginRequest: LoginRequest? = null

    @Volatile
    var lastTotpRequest: LoginTwoFactorRequest? = null

    var loginHandler: suspend (LoginRequest) -> LoginResponse = {
        throw IOException("login nao configurado")
    }
    var totpHandler: suspend (LoginTwoFactorRequest) -> LoginResponse = {
        throw IOException("totp nao configurado")
    }
    var refreshHandler: suspend (RefreshRequest) -> RetrofitResponse<RefreshResponse> = {
        RetrofitResponse.success(
            RefreshResponse(success = true, mobileSession = fakeMobileSession())
        )
    }
    var meHandler: suspend () -> MeResponse = {
        MeResponse(isAuthenticated = true, user = fakeUser, authTransport = "bearer")
    }
    var logoutHandler: suspend () -> LogoutDeviceResponse = {
        LogoutDeviceResponse(success = true, scope = "current_session")
    }

    override suspend fun login(request: LoginRequest): LoginResponse {
        loginCalls.incrementAndGet()
        lastLoginRequest = request
        return loginHandler(request)
    }

    override suspend fun loginTwoFactor(request: LoginTwoFactorRequest): LoginResponse {
        totpCalls.incrementAndGet()
        lastTotpRequest = request
        return totpHandler(request)
    }

    override suspend fun refresh(request: RefreshRequest): RetrofitResponse<RefreshResponse> {
        refreshCalls.incrementAndGet()
        return refreshHandler(request)
    }

    override suspend fun logoutDevice(): LogoutDeviceResponse {
        logoutCalls.incrementAndGet()
        return logoutHandler()
    }

    override suspend fun me(): MeResponse {
        meCalls.incrementAndGet()
        return meHandler()
    }

    override suspend fun dashboardStatus(): JsonObject =
        throw UnsupportedOperationException("use TelemetryApi nos testes de telemetria")
}

class FakeTelemetryApi : TelemetryApi {
    val dashboardCalls = AtomicInteger(0)

    var handler: suspend () -> DashboardStatusResponseDto = {
        throw IOException("dashboard nao configurado")
    }

    override suspend fun dashboardStatus(): DashboardStatusResponseDto {
        dashboardCalls.incrementAndGet()
        return handler()
    }
}

/** SSE falso: captura o listener vigente para o teste dirigir eventos/falhas. */
class FakeTelemetrySseClient : TelemetrySseClient {
    val connectCalls = AtomicInteger(0)

    @Volatile
    var lastListener: TelemetrySseClient.Listener? = null

    @Volatile
    var lastUrl: String? = null

    @Volatile
    var cancelled: Boolean = false

    override fun connect(
        url: String,
        listener: TelemetrySseClient.Listener
    ): TelemetrySseClient.Handle {
        connectCalls.incrementAndGet()
        lastUrl = url
        lastListener = listener
        cancelled = false
        return TelemetrySseClient.Handle { cancelled = true }
    }

    fun emit(type: String, data: String) {
        lastListener?.onEvent(type, data)
    }

    fun fail(error: Throwable) {
        lastListener?.onFailure(error)
    }
}
