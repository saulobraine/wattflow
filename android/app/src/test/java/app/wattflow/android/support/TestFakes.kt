package app.wattflow.android.support

import app.wattflow.android.core.network.TelemetrySseClient
import app.wattflow.android.core.security.TokenStore
import app.wattflow.android.core.time.WattFlowClock
import app.wattflow.android.data.remote.api.AuthApi
import app.wattflow.android.data.remote.api.AutomationsApi
import app.wattflow.android.data.remote.api.ControlApi
import app.wattflow.android.data.remote.api.StatisticsApi
import app.wattflow.android.data.remote.api.TelemetryApi
import app.wattflow.android.data.remote.dto.AutomationsDataDto
import app.wattflow.android.data.remote.dto.AutomationsPostRequest
import app.wattflow.android.data.remote.dto.AutomationsPostResponseDto
import app.wattflow.android.data.remote.dto.AutomationsResponseDto
import app.wattflow.android.data.remote.dto.DashboardStatusResponseDto
import app.wattflow.android.data.remote.dto.SettingsAdvancedDataDto
import app.wattflow.android.data.remote.dto.SettingsAdvancedResponseDto
import app.wattflow.android.data.remote.dto.HistoryPointDto
import app.wattflow.android.data.remote.dto.HistoryResponseDto
import app.wattflow.android.data.remote.dto.HistorySummaryDto
import app.wattflow.android.data.remote.dto.FinancialSavingsDto
import app.wattflow.android.data.remote.dto.PaybackDataDto
import app.wattflow.android.data.remote.dto.PaybackResponseDto
import app.wattflow.android.data.remote.dto.SimplePaybackDto
import app.wattflow.android.data.remote.dto.StatisticsDataDto
import app.wattflow.android.data.remote.dto.StatisticsResponseDto
import app.wattflow.android.data.remote.dto.StormModeDataDto
import app.wattflow.android.data.remote.dto.StormModeRequest
import app.wattflow.android.data.remote.dto.StormModeResponseDto
import app.wattflow.android.data.remote.dto.TestControlRequest
import app.wattflow.android.data.remote.dto.TestControlResponseDto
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
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody
import okhttp3.ResponseBody.Companion.toResponseBody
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

/**
 * ControlApi falsa com contadores de POST e registro de chaves de
 * idempotencia: o oraculo dos testes do M2 e a contagem de chamadas/chaves.
 */
class FakeControlApi : ControlApi {
    val testCalls = AtomicInteger(0)
    val stormCalls = AtomicInteger(0)
    val testKeys = mutableListOf<String>()
    val stormKeys = mutableListOf<String>()
    val stormDesired = mutableListOf<Boolean>()

    var testHandler: suspend (TestControlRequest, String) -> TestControlResponseDto = { _, _ ->
        TestControlResponseDto(success = true, message = "ok")
    }
    var stormHandler: suspend (StormModeRequest, String) -> StormModeResponseDto = { request, _ ->
        StormModeResponseDto(
            success = true,
            message = "ok",
            data = StormModeDataDto(
                isStormModeActive = request.isStormModeActive,
                acSwitchedToGrid = false
            )
        )
    }

    override suspend fun testControl(
        request: TestControlRequest,
        idempotencyKey: String
    ): TestControlResponseDto {
        testCalls.incrementAndGet()
        synchronized(testKeys) { testKeys.add(idempotencyKey) }
        return testHandler(request, idempotencyKey)
    }

    override suspend fun stormMode(
        request: StormModeRequest,
        idempotencyKey: String
    ): StormModeResponseDto {
        stormCalls.incrementAndGet()
        synchronized(stormKeys) {
            stormKeys.add(idempotencyKey)
            stormDesired.add(request.isStormModeActive)
        }
        return stormHandler(request, idempotencyKey)
    }
}

/** AutomationsApi falsa: contadores de GET/POST e registro de chaves/requisicoes. */
class FakeAutomationsApi : AutomationsApi {
    val getAutomationsCalls = AtomicInteger(0)
    val getSettingsCalls = AtomicInteger(0)
    val saveCalls = AtomicInteger(0)
    val saveKeys = mutableListOf<String>()
    val saveRequests = mutableListOf<AutomationsPostRequest>()

    var automationsHandler: suspend () -> AutomationsResponseDto = {
        AutomationsResponseDto(
            success = true,
            data = AutomationsDataDto(
                turnOnThreshold = 90,
                turnOffThreshold = 30,
                isAutomationActive = true,
                hysteresisWindowMinutes = 5,
                updatedAt = "2030-01-01T00:00:00.000Z"
            )
        )
    }
    var settingsHandler: suspend () -> SettingsAdvancedResponseDto = {
        SettingsAdvancedResponseDto(
            success = true,
            data = SettingsAdvancedDataDto(
                updatedAt = "2030-01-01T00:00:00.000Z",
                isAutoStormActive = false,
                autoStormReserveThreshold = 85,
                peakStartTime = "17:30",
                peakEndTime = "21:00"
            )
        )
    }
    var saveHandler: suspend (AutomationsPostRequest, String) -> AutomationsPostResponseDto =
        { request, _ ->
            AutomationsPostResponseDto(
                success = true,
                message = "Automations saved successfully.",
                data = AutomationsDataDto(
                    turnOnThreshold = request.turnOnThreshold,
                    turnOffThreshold = request.turnOffThreshold,
                    isAutomationActive = request.isAutomationActive,
                    hysteresisWindowMinutes = request.hysteresisWindowMinutes,
                    updatedAt = "2030-01-01T00:05:00.000Z"
                )
            )
        }

    override suspend fun getAutomations(): AutomationsResponseDto {
        getAutomationsCalls.incrementAndGet()
        return automationsHandler()
    }

    override suspend fun getSettingsAdvanced(): SettingsAdvancedResponseDto {
        getSettingsCalls.incrementAndGet()
        return settingsHandler()
    }

    override suspend fun saveAutomations(
        request: AutomationsPostRequest,
        idempotencyKey: String
    ): AutomationsPostResponseDto {
        saveCalls.incrementAndGet()
        synchronized(saveKeys) {
            saveKeys.add(idempotencyKey)
            saveRequests.add(request)
        }
        return saveHandler(request, idempotencyKey)
    }
}

/** Estatisticas M4: handlers reconfiguraveis + contadores por endpoint. */
class FakeStatisticsApi : StatisticsApi {
    val historyCalls = AtomicInteger(0)
    val statisticsCalls = AtomicInteger(0)
    val paybackCalls = AtomicInteger(0)
    val exportCsvCalls = AtomicInteger(0)
    val exportReportCalls = AtomicInteger(0)
    val historyRanges = mutableListOf<String>()
    val exportCsvRanges = mutableListOf<String>()
    val exportReportPeriods = mutableListOf<String>()

    var historyHandler: suspend (String) -> HistoryResponseDto = { range ->
        HistoryResponseDto(
            range = range,
            summary = HistorySummaryDto(
                totalSolarGeneratedKwh = 3.11,
                totalConsumedKwh = 2.84,
                netEnergyKwh = 0.27,
                peakSolarWatts = 1014.0,
                peakOutputWatts = 575.0,
                averageBatteryPercentage = 79.0,
                estimatedSavingsBrl = 2.86,
                gridAvoidancePercentage = 100.0
            ),
            points = listOf(
                HistoryPointDto(
                    timestamp = "2026-12-09T03:00:00.000Z",
                    label = "00:00",
                    solarWatts = 0.0,
                    outputWatts = 360.0,
                    netWatts = -360.0,
                    batteryPercentage = 80.0
                ),
                HistoryPointDto(
                    timestamp = "2026-12-09T20:35:00.000Z",
                    label = "17:35",
                    solarWatts = 900.0,
                    outputWatts = 575.0,
                    netWatts = 325.0,
                    batteryPercentage = 59.0
                )
            )
        )
    }

    var statisticsHandler: suspend () -> StatisticsResponseDto = {
        StatisticsResponseDto(
            success = true,
            data = StatisticsDataDto(
                estimatedEnergyKwh = 3.11,
                financialSavings = FinancialSavingsDto(
                    todayKwh = 3.11,
                    todaySavings = 2.86,
                    monthKwh = 58.38,
                    monthSavings = 53.71,
                    totalKwh = 233.52,
                    totalSavings = 214.84
                )
            )
        )
    }

    var paybackHandler: suspend () -> PaybackResponseDto = {
        PaybackResponseDto(
            success = true,
            data = PaybackDataDto(
                isConfigured = true,
                totalAccumulatedSavingsBrl = 214.84,
                amortizationPercentage = 4.8,
                remainingBalanceBrl = 4285.16,
                isBreakEvenAchieved = false,
                simplePayback = SimplePaybackDto(
                    estimatedBreakEvenDateIso = "2028-06-24T21:00:00.000Z",
                    remainingMonthsEstimate = 18.5
                )
            )
        )
    }

    var exportCsvHandler: suspend (String) -> ResponseBody = { range ->
        "\uFEFFhora,solarWatts\n00:00,0\nrange,$range\n"
            .toByteArray(Charsets.UTF_8)
            .toResponseBody("text/csv".toMediaType())
    }

    var exportReportHandler: suspend (String) -> ResponseBody = { period ->
        "<html><title>Relatório Analítico</title><body>periodo=$period</body></html>"
            .toByteArray(Charsets.UTF_8)
            .toResponseBody("text/html; charset=utf-8".toMediaType())
    }

    override suspend fun getStatistics(): StatisticsResponseDto {
        statisticsCalls.incrementAndGet()
        return statisticsHandler()
    }

    override suspend fun getHistory(range: String): HistoryResponseDto {
        historyCalls.incrementAndGet()
        synchronized(historyRanges) { historyRanges.add(range) }
        return historyHandler(range)
    }

    override suspend fun getPayback(): PaybackResponseDto {
        paybackCalls.incrementAndGet()
        return paybackHandler()
    }

    override suspend fun exportCsv(range: String, format: String): ResponseBody {
        exportCsvCalls.incrementAndGet()
        synchronized(exportCsvRanges) { exportCsvRanges.add(range) }
        return exportCsvHandler(range)
    }

    override suspend fun exportReportHtml(period: String, format: String): ResponseBody {
        exportReportCalls.incrementAndGet()
        synchronized(exportReportPeriods) { exportReportPeriods.add(period) }
        return exportReportHandler(period)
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
