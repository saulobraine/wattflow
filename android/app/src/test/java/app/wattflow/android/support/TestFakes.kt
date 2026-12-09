package app.wattflow.android.support

import app.wattflow.android.core.network.TelemetrySseClient
import app.wattflow.android.core.security.TokenStore
import app.wattflow.android.core.time.WattFlowClock
import app.wattflow.android.data.remote.api.AuthApi
import app.wattflow.android.data.remote.api.AutomationsApi
import app.wattflow.android.data.remote.api.AppliancesApi
import app.wattflow.android.data.remote.api.ControlApi
import app.wattflow.android.core.push.PushInstallStore
import app.wattflow.android.core.push.PushTokenProvider
import app.wattflow.android.data.remote.api.ProfileApi
import app.wattflow.android.data.remote.api.PushApi
import app.wattflow.android.data.remote.api.SettingsApi
import app.wattflow.android.data.remote.api.StatisticsApi
import app.wattflow.android.data.remote.api.SyncApi
import app.wattflow.android.data.remote.api.TelemetryApi
import app.wattflow.android.data.remote.dto.AutomationsDataDto
import app.wattflow.android.data.remote.dto.AutomationsPostRequest
import app.wattflow.android.data.remote.dto.AutomationsPostResponseDto
import app.wattflow.android.data.remote.dto.AutomationsResponseDto
import app.wattflow.android.data.remote.dto.DashboardStatusResponseDto
import app.wattflow.android.data.remote.dto.SettingsAdvancedDataDto
import app.wattflow.android.data.remote.dto.SettingsAdvancedResponseDto
import app.wattflow.android.data.remote.dto.ApplianceBatchToggleRequestDto
import app.wattflow.android.data.remote.dto.ApplianceCreateRequestDto
import app.wattflow.android.data.remote.dto.ApplianceDto
import app.wattflow.android.data.remote.dto.ApplianceMutationResponseDto
import app.wattflow.android.data.remote.dto.AppliancesDataDto
import app.wattflow.android.data.remote.dto.AppliancesGetResponseDto
import app.wattflow.android.data.remote.dto.BatteryHealthDataDto
import app.wattflow.android.data.remote.dto.BatteryHealthResponseDto
import app.wattflow.android.data.remote.dto.DiscoverDeviceDto
import app.wattflow.android.data.remote.dto.DiscoverRequestDto
import app.wattflow.android.data.remote.dto.DiscoverResponseDto
import app.wattflow.android.data.remote.dto.SettingsDataDto
import app.wattflow.android.data.remote.dto.SettingsGetResponseDto
import app.wattflow.android.data.remote.dto.SettingsPostRequestDto
import app.wattflow.android.data.remote.dto.SettingsPostResponseDto
import app.wattflow.android.data.remote.dto.SettingsVersionDataDto
import app.wattflow.android.data.remote.dto.TestNotificationRequestDto
import app.wattflow.android.data.remote.dto.TestNotificationResponseDto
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
import app.wattflow.android.data.remote.dto.ChangePasswordRequestDto
import app.wattflow.android.data.remote.dto.LoginTwoFactorRequest
import app.wattflow.android.data.remote.dto.LogoutDeviceResponse
import app.wattflow.android.data.remote.dto.ProfileGetResponseDto
import app.wattflow.android.data.remote.dto.ProfilePatchRequestDto
import app.wattflow.android.data.remote.dto.PushTokenDeleteRequestDto
import app.wattflow.android.data.remote.dto.PushTokenRegisterRequestDto
import app.wattflow.android.data.remote.dto.PushTokenResponseDto
import app.wattflow.android.data.remote.dto.RegisterRequestDto
import app.wattflow.android.data.remote.dto.RegisterResponseDto
import app.wattflow.android.data.remote.dto.ProfilePatchResponseDto
import app.wattflow.android.data.remote.dto.RevokeSessionsDataDto
import app.wattflow.android.data.remote.dto.RevokeSessionsResponseDto
import app.wattflow.android.data.remote.dto.SessionItemDto
import app.wattflow.android.data.remote.dto.SessionsListDataDto
import app.wattflow.android.data.remote.dto.SessionsListResponseDto
import app.wattflow.android.data.remote.dto.SimpleAuthResponseDto
import app.wattflow.android.data.remote.dto.SyncResponseDto
import app.wattflow.android.data.remote.dto.SyncResultDto
import app.wattflow.android.data.remote.dto.TwoFactorDataDto
import app.wattflow.android.data.remote.dto.TwoFactorRequestDto
import app.wattflow.android.data.remote.dto.TwoFactorResponseDto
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
    val logoutAllCalls = AtomicInteger(0)
    val registerCalls = AtomicInteger(0)

    /** Log ordenado compartilhado com os fakes de push (ordem de logout). */
    @Volatile
    var eventLog: MutableList<String>? = null

    @Volatile
    var lastLoginRequest: LoginRequest? = null

    @Volatile
    var lastTotpRequest: LoginTwoFactorRequest? = null

    @Volatile
    var lastRegisterRequest: RegisterRequestDto? = null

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
    var logoutAllHandler: suspend () -> LogoutDeviceResponse = {
        LogoutDeviceResponse(success = true, scope = "all_sessions")
    }
    var registerHandler: suspend (RegisterRequestDto) -> RegisterResponseDto = {
        throw IOException("register nao configurado")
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
        eventLog?.add("auth-logout-device")
        return logoutHandler()
    }

    override suspend fun logoutAll(): LogoutDeviceResponse {
        logoutAllCalls.incrementAndGet()
        eventLog?.add("auth-logout-all")
        return logoutAllHandler()
    }

    override suspend fun register(request: RegisterRequestDto): RegisterResponseDto {
        registerCalls.incrementAndGet()
        lastRegisterRequest = request
        return registerHandler(request)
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

/** Ajustes M5: handlers reconfiguraveis + requests/chaves registrados. */
class FakeSettingsApi : SettingsApi {
    val getCalls = AtomicInteger(0)
    val saveCalls = AtomicInteger(0)
    val discoverCalls = AtomicInteger(0)
    val testCalls = AtomicInteger(0)
    val healthCalls = AtomicInteger(0)
    val saveKeys = mutableListOf<String>()
    val saveRequests = mutableListOf<SettingsPostRequestDto>()
    val discoverRequests = mutableListOf<DiscoverRequestDto>()
    val testRequests = mutableListOf<TestNotificationRequestDto>()

    var getHandler: suspend () -> SettingsGetResponseDto = {
        SettingsGetResponseDto(
            success = true,
            data = SettingsDataDto(
                ecoflowEndpointRegion = "https://api.ecoflow.com",
                ecoflowAccessKey = "AK-TESTE",
                hasEcoflowAccessSecret = true,
                ecoflowAccessSecretMasked = "••••ABCD",
                ecoflowSerialNumber = "SN-ANTIGO-1111",
                hasTelegramBotToken = true,
                telegramBotTokenMasked = "••••WXYZ",
                telegramChatId = "12345",
                hasWhatsappApiKey = false,
                whatsappPhoneNumber = "+5511999999999",
                isNotificationActive = true,
                energyCostPerKwh = 0.92,
                currencySymbol = "R$",
                batteryCapacityWh = 5120,
                totalCapexBrl = 4500.0,
                updatedAt = "2030-01-01T00:00:00.000Z"
            )
        )
    }

    var saveHandler: suspend (SettingsPostRequestDto, String) -> SettingsPostResponseDto =
        { _, _ ->
            SettingsPostResponseDto(
                success = true,
                data = SettingsVersionDataDto(updatedAt = "2030-01-01T01:00:00.000Z")
            )
        }

    var discoverHandler: suspend (DiscoverRequestDto) -> DiscoverResponseDto = {
        DiscoverResponseDto(
            success = true,
            message = "2 dispositivo(s) encontrado(s) na conta EcoFlow.",
            devices = listOf(
                DiscoverDeviceDto(
                    sn = "SN-NOVO-2222",
                    deviceName = "Delta 2",
                    productName = "DELTA 2",
                    online = 1
                ),
                DiscoverDeviceDto(
                    sn = "SN-OUTRO-3333",
                    deviceName = "River 2",
                    productName = "RIVER 2",
                    online = 0
                )
            ),
            count = 2
        )
    }

    var testNotificationHandler: suspend (TestNotificationRequestDto) -> TestNotificationResponseDto =
        { request ->
            TestNotificationResponseDto(
                success = true,
                message = "Notificação de teste enviada.",
                channel = request.channel
            )
        }

    var batteryHealthHandler: suspend () -> BatteryHealthResponseDto = {
        BatteryHealthResponseDto(
            success = true,
            data = BatteryHealthDataDto(
                currentTempCelsius = 27.5,
                thermalRiskLevel = "OPTIMAL",
                bmsSohPercentage = 98.0,
                bmsCycleCount = 42,
                voltageVolts = null,
                amperageAmps = null,
                powerWatts = null
            )
        )
    }

    override suspend fun getSettings(): SettingsGetResponseDto {
        getCalls.incrementAndGet()
        return getHandler()
    }

    override suspend fun saveSettings(
        request: SettingsPostRequestDto,
        idempotencyKey: String
    ): SettingsPostResponseDto {
        saveCalls.incrementAndGet()
        synchronized(saveKeys) { saveKeys.add(idempotencyKey) }
        synchronized(saveRequests) { saveRequests.add(request) }
        return saveHandler(request, idempotencyKey)
    }

    override suspend fun discoverDevices(request: DiscoverRequestDto): DiscoverResponseDto {
        discoverCalls.incrementAndGet()
        synchronized(discoverRequests) { discoverRequests.add(request) }
        return discoverHandler(request)
    }

    override suspend fun testNotification(
        request: TestNotificationRequestDto
    ): TestNotificationResponseDto {
        testCalls.incrementAndGet()
        synchronized(testRequests) { testRequests.add(request) }
        return testNotificationHandler(request)
    }

    override suspend fun getBatteryHealth(): BatteryHealthResponseDto {
        healthCalls.incrementAndGet()
        return batteryHealthHandler()
    }
}

/** Cargas M5: lista + totais do servidor, mutacoes contadas. */
class FakeAppliancesApi : AppliancesApi {
    val getCalls = AtomicInteger(0)
    val createCalls = AtomicInteger(0)
    val toggleCalls = AtomicInteger(0)
    val deleteCalls = AtomicInteger(0)
    val toggleRequests = mutableListOf<ApplianceBatchToggleRequestDto>()
    val deleteIds = mutableListOf<String>()

    var getHandler: suspend () -> AppliancesGetResponseDto = {
        AppliancesGetResponseDto(
            success = true,
            data = AppliancesDataDto(
                appliances = listOf(
                    ApplianceDto(
                        id = "app-1",
                        name = "Geladeira",
                        category = "ESSENTIAL",
                        averageWatts = 150,
                        isActiveInSimulation = true
                    ),
                    ApplianceDto(
                        id = "app-2",
                        name = "Ar-condicionado",
                        category = "HEAVY",
                        averageWatts = 900,
                        isActiveInSimulation = true
                    )
                ),
                totalSimulatedWatts = 1050.0,
                simulatedRuntimeMinutes = 210.0,
                formattedSimulatedRuntime = "3h 30min",
                batteryCapacityWh = 5120,
                batteryPercentage = 80.0
            )
        )
    }

    var createHandler: suspend (ApplianceCreateRequestDto) -> ApplianceMutationResponseDto = {
        ApplianceMutationResponseDto(success = true)
    }

    var toggleHandler: suspend (ApplianceBatchToggleRequestDto) -> ApplianceMutationResponseDto = {
        ApplianceMutationResponseDto(success = true)
    }

    var deleteHandler: suspend (String) -> ApplianceMutationResponseDto = {
        ApplianceMutationResponseDto(success = true)
    }

    override suspend fun getAppliances(): AppliancesGetResponseDto {
        getCalls.incrementAndGet()
        return getHandler()
    }

    override suspend fun createAppliance(
        request: ApplianceCreateRequestDto
    ): ApplianceMutationResponseDto {
        createCalls.incrementAndGet()
        return createHandler(request)
    }

    override suspend fun toggleAppliances(
        request: ApplianceBatchToggleRequestDto
    ): ApplianceMutationResponseDto {
        toggleCalls.incrementAndGet()
        synchronized(toggleRequests) { toggleRequests.add(request) }
        return toggleHandler(request)
    }

    override suspend fun deleteAppliance(id: String): ApplianceMutationResponseDto {
        deleteCalls.incrementAndGet()
        synchronized(deleteIds) { deleteIds.add(id) }
        return deleteHandler(id)
    }
}

/** ProfileApi falsa (M6): handlers por verbo + registro de pedidos/acoes. */
class FakeProfileApi : ProfileApi {
    val getCalls = AtomicInteger(0)
    val patchCalls = AtomicInteger(0)
    val changePasswordCalls = AtomicInteger(0)
    val twoFactorCalls = AtomicInteger(0)
    val listSessionsCalls = AtomicInteger(0)
    val revokeCalls = AtomicInteger(0)
    val revokeOthersCalls = AtomicInteger(0)

    @Volatile
    var lastPatchRequest: ProfilePatchRequestDto? = null

    @Volatile
    var lastChangePasswordRequest: ChangePasswordRequestDto? = null

    val twoFactorRequests = mutableListOf<TwoFactorRequestDto>()
    val revokedIds = mutableListOf<String>()

    var getHandler: suspend () -> ProfileGetResponseDto = {
        ProfileGetResponseDto(
            success = true,
            data = ProfileDataDtoFixture.profile
        )
    }
    var patchHandler: suspend (ProfilePatchRequestDto) -> ProfilePatchResponseDto = {
        ProfilePatchResponseDto(success = true, data = ProfileDataDtoFixture.profile)
    }
    var changePasswordHandler: suspend (ChangePasswordRequestDto) -> SimpleAuthResponseDto = {
        SimpleAuthResponseDto(success = true)
    }
    var twoFactorHandler: suspend (TwoFactorRequestDto) -> TwoFactorResponseDto = { request ->
        when (request.action) {
            "SETUP" -> TwoFactorResponseDto(
                success = true,
                data = TwoFactorDataDto(
                    secret = "SEGREDO-DE-TESTE",
                    otpauthUrl = "otpauth://totp/WattFlow:user?secret=SEGREDO-DE-TESTE",
                    qrCodeDataUrl = "data:image/png;base64,iVBORw0KGgo=",
                    twoFactorEnabled = false
                )
            )
            "VERIFY_AND_ENABLE" -> TwoFactorResponseDto(success = true)
            "DISABLE" -> TwoFactorResponseDto(success = true)
            else -> TwoFactorResponseDto(success = false, message = "acao desconhecida")
        }
    }
    var listSessionsHandler: suspend () -> SessionsListResponseDto = {
        SessionsListResponseDto(
            success = true,
            data = SessionsListDataDto(sessions = ProfileDataDtoFixture.sessions)
        )
    }
    var revokeHandler: suspend (String) -> RevokeSessionsResponseDto = {
        RevokeSessionsResponseDto(success = true, data = RevokeSessionsDataDto(revokedCount = 1))
    }
    var revokeOthersHandler: suspend () -> RevokeSessionsResponseDto = clearRevokeOthersDefault()

    override suspend fun getProfile(): ProfileGetResponseDto {
        getCalls.incrementAndGet()
        return getHandler()
    }

    override suspend fun updateProfile(request: ProfilePatchRequestDto): ProfilePatchResponseDto {
        patchCalls.incrementAndGet()
        lastPatchRequest = request
        return patchHandler(request)
    }

    override suspend fun changePassword(request: ChangePasswordRequestDto): SimpleAuthResponseDto {
        changePasswordCalls.incrementAndGet()
        lastChangePasswordRequest = request
        return changePasswordHandler(request)
    }

    override suspend fun twoFactor(request: TwoFactorRequestDto): TwoFactorResponseDto {
        twoFactorCalls.incrementAndGet()
        synchronized(twoFactorRequests) { twoFactorRequests.add(request) }
        return twoFactorHandler(request)
    }

    override suspend fun listSessions(): SessionsListResponseDto {
        listSessionsCalls.incrementAndGet()
        return listSessionsHandler()
    }

    override suspend fun revokeSession(id: String): RevokeSessionsResponseDto {
        revokeCalls.incrementAndGet()
        synchronized(revokedIds) { revokedIds.add(id) }
        return revokeHandler(id)
    }

    override suspend fun revokeOtherSessions(): RevokeSessionsResponseDto {
        revokeOthersCalls.incrementAndGet()
        return revokeOthersHandler()
    }
}

private fun clearRevokeOthersDefault(): suspend () -> RevokeSessionsResponseDto = {
    RevokeSessionsResponseDto(success = true, data = RevokeSessionsDataDto(revokedCount = 2))
}

/** SyncApi falsa (M6): contador + handler configuravel. */
class FakeSyncApi : SyncApi {
    val calls = AtomicInteger(0)

    var handler: suspend () -> SyncResponseDto = {
        SyncResponseDto(
            success = true,
            data = SyncResultDto(
                hasExecutedSuccessfully = true,
                detailMessage = "Ciclo executado com sucesso."
            )
        )
    }

    override suspend fun syncNow(): SyncResponseDto {
        calls.incrementAndGet()
        return handler()
    }
}

/** Fixtures de perfil/sessoes compartilhadas pelos CTs do M6 (sem segredos reais). */
object ProfileDataDtoFixture {
    val profile = app.wattflow.android.data.remote.dto.ProfileDataDto(
        id = "user-1",
        email = "usuario@exemplo.com",
        fullName = "Usuário Teste",
        createdAt = "2030-01-01T00:00:00.000Z",
        updatedAt = "2030-01-02T00:00:00.000Z",
        twoFactorEnabled = false
    )

    val sessions = listOf(
        SessionItemDto(
            id = "sess-atual",
            userAgent = "WattFlow Android (este aparelho)",
            ip = "203.0.113.10",
            createdAt = "2030-01-01T00:00:00.000Z",
            lastSeenAt = "2030-01-05T00:00:00.000Z",
            isCurrent = true
        ),
        SessionItemDto(
            id = "sess-web",
            userAgent = "Navegador de teste",
            ip = "203.0.113.11",
            createdAt = "2030-01-02T00:00:00.000Z",
            lastSeenAt = "2030-01-04T00:00:00.000Z",
            isCurrent = false
        )
    )
}

/** PushApi falsa (M7): contadores + pedidos capturados + log ordenado. */
class FakePushApi : PushApi {
    val registerCalls = AtomicInteger(0)
    val unregisterCalls = AtomicInteger(0)
    val registerRequests = mutableListOf<PushTokenRegisterRequestDto>()
    val unregisterRequests = mutableListOf<PushTokenDeleteRequestDto>()

    @Volatile
    var eventLog: MutableList<String>? = null

    var registerHandler: suspend (PushTokenRegisterRequestDto) -> PushTokenResponseDto = {
        PushTokenResponseDto(success = true)
    }
    var unregisterHandler: suspend (PushTokenDeleteRequestDto) -> PushTokenResponseDto = {
        PushTokenResponseDto(success = true)
    }

    override suspend fun registerPushToken(
        request: PushTokenRegisterRequestDto
    ): PushTokenResponseDto {
        registerCalls.incrementAndGet()
        synchronized(registerRequests) { registerRequests.add(request) }
        eventLog?.add("push-register")
        return registerHandler(request)
    }

    override suspend fun unregisterPushToken(
        request: PushTokenDeleteRequestDto
    ): PushTokenResponseDto {
        unregisterCalls.incrementAndGet()
        synchronized(unregisterRequests) { unregisterRequests.add(request) }
        eventLog?.add("push-unregister")
        return unregisterHandler(request)
    }
}

/** Fonte de token falsa (M7): configuracao/token controlados pelo teste. */
class FakePushTokenProvider : PushTokenProvider {
    @Volatile
    var configured: Boolean = true

    @Volatile
    var token: String? = "token-fcm-teste"

    override val isFirebaseConfigured: Boolean get() = configured

    override suspend fun fetchToken(): String? = if (configured) token else null
}

/** Store de instalacao em memoria (M7): deviceId fixo e flag de priming. */
class FakePushInstallStore : PushInstallStore {
    @Volatile
    var deviceIdValue: String = "install-teste"

    @Volatile
    var priming: Boolean = false

    override suspend fun deviceId(): String = deviceIdValue

    override suspend fun primingShown(): Boolean = priming

    override suspend fun setPrimingShown() {
        priming = true
    }
}
