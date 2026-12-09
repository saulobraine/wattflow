package app.wattflow.android.ui.automations

import app.wattflow.android.data.remote.dto.AdvancedDto
import app.wattflow.android.data.remote.dto.AutomationsDataDto
import app.wattflow.android.data.remote.dto.AutomationsPostRequest
import app.wattflow.android.data.remote.dto.AutomationsPostResponseDto
import app.wattflow.android.data.remote.dto.AutomationsResponseDto
import app.wattflow.android.data.repository.SessionRepository
import app.wattflow.android.support.FakeAuthApi
import app.wattflow.android.support.FakeAutomationsApi
import app.wattflow.android.support.FakeClock
import app.wattflow.android.support.FakeTokenStore
import java.io.IOException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.HttpException
import retrofit2.Response as RetrofitResponse

/**
 * Defesas do M3 (plano SS5.3): oraculo = contador de POST + chave registrada
 * no fake. Load falho bloqueia Salvar (0 POST); salvar valido = 1 POST com
 * expectedUpdatedAt + chave; 409 nao sobrescreve; retry ambiguo reusa a chave;
 * dirty guard nunca perde edicao sem confirmacao.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class AutomationsViewModelTest {

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun newViewModel(api: FakeAutomationsApi): AutomationsViewModel {
        val clock = FakeClock()
        val store = FakeTokenStore().apply {
            accessToken = "access-teste"
            refreshToken = "refresh-teste"
        }
        val authApi = FakeAuthApi()
        val sessionRepository = SessionRepository(store, authApi, authApi, clock)
        var keyCounter = 0
        return AutomationsViewModel(
            automationsApi = api,
            sessionRepository = sessionRepository,
            clock = clock,
            idGenerator = { "key-${++keyCounter}" }
        )
    }

    private fun httpError(code: Int, body: String): HttpException =
        HttpException(
            RetrofitResponse.error<Any>(
                code,
                body.toResponseBody("application/json".toMediaType())
            )
        )

    private fun conflict409(serverVersion: String): HttpException {
        val body = "{\"success\":false,\"error\":\"automations_conflict\"," +
            "\"message\":\"As automações mudaram no servidor.\"," +
            "\"data\":{\"updatedAt\":\"$serverVersion\"}}"
        val raw = okhttp3.Response.Builder()
            .request(okhttp3.Request.Builder().url("http://127.0.0.1/api/automations").build())
            .protocol(okhttp3.Protocol.HTTP_1_1)
            .code(409)
            .message("Conflict")
            .body(body.toResponseBody("application/json".toMediaType()))
            .build()
        return HttpException(
            RetrofitResponse.error<AutomationsPostResponseDto>(
                body.toResponseBody("application/json".toMediaType()),
                raw
            )
        )
    }

    // F8B/R-M5-1 — nivel de fio: campo advanced deliberadamente IGUAL ao
    // default do DTO precisa estar no corpo (com encodeDefaults=false ele
    // sumiria e o servidor manteria o valor antigo). Config de Json igual a
    // do app (NetworkModule:46-51), replicada com o mesmo acoplamento do
    // CT de fio do toggle (F7L).
    @Test
    fun advanced_campo_igual_ao_default_presente_no_fio() {
        val appJson = Json {
            ignoreUnknownKeys = true
            explicitNulls = false
        }
        val body = appJson.encodeToString(
            AutomationsPostRequest(
                turnOnThreshold = 90,
                turnOffThreshold = 30,
                isAutomationActive = true,
                advanced = AdvancedDto()
            )
        )
        assertTrue("peakStartTime default sumiu do fio: $body", body.contains("\"peakStartTime\":\"17:30\""))
        assertTrue(body.contains("\"autoStormReserveThreshold\":85"))
        assertTrue(body.contains("\"isAutoStormActive\":false"))
        assertTrue(body.contains("\"minAcChargingWatts\":200"))
        assertTrue(body.contains("\"maxAdaptiveThreshold\":60"))
    }

    // F8B: o @EncodeDefault(ALWAYS) nao pode mudar o decode — campo ausente
    // no GET continua aplicando o default espelhado do servidor (N4).
    @Test
    fun advanced_decode_ausente_aplica_default_espelhado() {
        val appJson = Json {
            ignoreUnknownKeys = true
            explicitNulls = false
        }
        val decoded = appJson.decodeFromString<AdvancedDto>(
            """{"peakStartTime":"18:00","autoStormReserveThreshold":70}"""
        )
        assertEquals("18:00", decoded.peakStartTime)
        assertEquals(70, decoded.autoStormReserveThreshold)
        assertEquals(false, decoded.isAutoStormActive)
        assertEquals(200, decoded.minAcChargingWatts)
        assertEquals("21:00", decoded.peakEndTime)
        assertEquals(null, decoded.intermediateStartTime)
    }

    @Test
    fun load_failure_bloqueia_salvar_zero_post_e_retry_carrega() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeAutomationsApi().apply {
            automationsHandler = {
                throw httpError(
                    500,
                    "{\"success\":false,\"error\":\"automations_unavailable\"," +
                        "\"message\":\"Falha ao carregar as automações. Tente novamente.\"}"
                )
            }
        }
        val vm = newViewModel(api)
        runCurrent()

        assertTrue(vm.uiState.value is AutomationsUiState.LoadError)

        vm.save()
        runCurrent()
        assertEquals(0, api.saveCalls.get())

        api.automationsHandler = {
            AutomationsResponseDto(
                success = true,
                data = AutomationsDataDto(
                    turnOnThreshold = 88,
                    turnOffThreshold = 33,
                    isAutomationActive = true,
                    hysteresisWindowMinutes = 7,
                    updatedAt = "2030-01-01T00:00:00.000Z"
                )
            )
        }
        vm.retryLoad()
        runCurrent()

        val loaded = vm.uiState.value as AutomationsUiState.Loaded
        assertEquals(88, loaded.form.turnOnThreshold)
        assertEquals(33, loaded.form.turnOffThreshold)
        assertEquals("2030-01-01T00:00:00.000Z", loaded.serverVersion)
        assertTrue(!loaded.isUnconfigured)
    }

    @Test
    fun salvar_valido_um_post_com_expected_e_chave() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeAutomationsApi()
        val vm = newViewModel(api)
        runCurrent()

        vm.onTurnOnThresholdChange(80f)
        assertTrue((vm.uiState.value as AutomationsUiState.Loaded).dirty)

        vm.save()
        runCurrent()

        assertEquals(1, api.saveCalls.get())
        assertEquals(listOf("key-1"), api.saveKeys.toList())
        val request = api.saveRequests.single()
        assertEquals(80, request.turnOnThreshold)
        assertEquals("2030-01-01T00:00:00.000Z", request.expectedUpdatedAt)
        assertEquals(false, request.advanced.isAutoStormActive)
        assertEquals(85, request.advanced.autoStormReserveThreshold)

        val loaded = vm.uiState.value as AutomationsUiState.Loaded
        assertTrue(loaded.saveState is SaveState.Saved)
        assertTrue(!loaded.dirty)
        assertEquals("2030-01-01T00:05:00.000Z", loaded.serverVersion)
    }

    @Test
    fun conflito_409_nao_sobrescreve_e_expoe_estado_com_versao() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeAutomationsApi().apply {
            saveHandler = { _, _ -> throw conflict409("2030-01-01T01:00:00.000Z") }
        }
        val vm = newViewModel(api)
        runCurrent()

        vm.onTurnOnThresholdChange(80f)
        vm.save()
        runCurrent()

        var loaded = vm.uiState.value as AutomationsUiState.Loaded
        val conflict = loaded.saveState as SaveState.Conflict
        assertEquals("2030-01-01T01:00:00.000Z", conflict.serverVersion)
        // Nada foi sobrescrito: edicao local intacta, versao conhecida segue a antiga.
        assertEquals(80, loaded.form.turnOnThreshold)
        assertTrue(loaded.dirty)
        assertEquals("2030-01-01T00:00:00.000Z", loaded.serverVersion)
        assertEquals(1, api.saveCalls.get())

        // Escolha explicita: salvar como intencao NOVA sobre a versao do servidor.
        api.saveHandler = { request, _ ->
            AutomationsPostResponseDto(
                success = true,
                message = "Automations saved successfully.",
                data = AutomationsDataDto(
                    turnOnThreshold = request.turnOnThreshold,
                    turnOffThreshold = request.turnOffThreshold,
                    isAutomationActive = request.isAutomationActive,
                    hysteresisWindowMinutes = request.hysteresisWindowMinutes,
                    updatedAt = "2030-01-01T01:05:00.000Z"
                )
            )
        }
        vm.saveOverServerVersion()
        runCurrent()

        assertEquals(2, api.saveCalls.get())
        assertEquals(listOf("key-1", "key-2"), api.saveKeys.toList())
        assertEquals(
            "2030-01-01T01:00:00.000Z",
            api.saveRequests[1].expectedUpdatedAt
        )
        loaded = vm.uiState.value as AutomationsUiState.Loaded
        assertTrue(loaded.saveState is SaveState.Saved)
        assertTrue(!loaded.dirty)
        assertEquals("2030-01-01T01:05:00.000Z", loaded.serverVersion)
    }

    @Test
    fun retry_ambiguo_reusa_a_mesma_chave() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        var attempts = 0
        val api = FakeAutomationsApi().apply {
            saveHandler = { request, _ ->
                attempts++
                if (attempts == 1) throw IOException("timeout ambiguo")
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
        }
        val vm = newViewModel(api)
        runCurrent()

        vm.onTurnOnThresholdChange(75f)
        vm.save()
        runCurrent()

        assertTrue(
            (vm.uiState.value as AutomationsUiState.Loaded).saveState is
                SaveState.OfflineAmbiguous
        )
        assertEquals(1, api.saveCalls.get())

        vm.retrySave()
        runCurrent()

        assertEquals(2, api.saveCalls.get())
        assertEquals(listOf("key-1", "key-1"), api.saveKeys.toList())
        assertTrue(
            (vm.uiState.value as AutomationsUiState.Loaded).saveState is SaveState.Saved
        )
    }

    @Test
    fun dirty_guard_reload_nao_perde_edicao_sem_confirmacao() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeAutomationsApi()
        val vm = newViewModel(api)
        runCurrent()

        vm.onTurnOnThresholdChange(80f)
        assertTrue((vm.uiState.value as AutomationsUiState.Loaded).dirty)

        // Mudanca externa no servidor durante a edicao.
        api.automationsHandler = {
            AutomationsResponseDto(
                success = true,
                data = AutomationsDataDto(
                    turnOnThreshold = 70,
                    turnOffThreshold = 25,
                    isAutomationActive = true,
                    hysteresisWindowMinutes = 5,
                    updatedAt = "2030-01-01T01:00:00.000Z"
                )
            )
        }

        vm.reload()
        runCurrent()

        var loaded = vm.uiState.value as AutomationsUiState.Loaded
        assertTrue(loaded.confirmingDiscard)
        assertEquals(80, loaded.form.turnOnThreshold)

        vm.cancelReloadDiscard()
        loaded = vm.uiState.value as AutomationsUiState.Loaded
        assertTrue(!loaded.confirmingDiscard)
        assertEquals(80, loaded.form.turnOnThreshold)

        vm.reload()
        vm.confirmReloadDiscard()
        runCurrent()

        loaded = vm.uiState.value as AutomationsUiState.Loaded
        assertEquals(70, loaded.form.turnOnThreshold)
        assertTrue(!loaded.dirty)
        assertEquals("2030-01-01T01:00:00.000Z", loaded.serverVersion)
    }

    private fun reused409(): HttpException {
        val body = "{\"success\":false,\"error\":\"idempotency_key_reused\"," +
            "\"message\":\"Idempotency key reused with different payload.\"}"
        val raw = okhttp3.Response.Builder()
            .request(okhttp3.Request.Builder().url("http://127.0.0.1/api/automations").build())
            .protocol(okhttp3.Protocol.HTTP_1_1)
            .code(409)
            .message("Conflict")
            .body(body.toResponseBody("application/json".toMediaType()))
            .build()
        return HttpException(
            RetrofitResponse.error<AutomationsPostResponseDto>(
                body.toResponseBody("application/json".toMediaType()),
                raw
            )
        )
    }

    private fun successEcho(updatedAt: String): (AutomationsPostRequest, String) -> AutomationsPostResponseDto =
        { request, _ ->
            AutomationsPostResponseDto(
                success = true,
                message = "Automations saved successfully.",
                data = AutomationsDataDto(
                    turnOnThreshold = request.turnOnThreshold,
                    turnOffThreshold = request.turnOffThreshold,
                    isAutomationActive = request.isAutomationActive,
                    hysteresisWindowMinutes = request.hysteresisWindowMinutes,
                    updatedAt = updatedAt
                )
            )
        }

    // M3T-B1 (1): ambiguo -> editar campo -> Salvar (botao, nao retry) = POST
    // com payload novo e chave NOVA. Nunca o par misto que virava 409 reused.
    @Test
    fun ambiguo_editar_salvar_gera_chave_nova_sem_conflito() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        var attempts = 0
        val api = FakeAutomationsApi().apply {
            saveHandler = { request, key ->
                attempts++
                if (attempts == 1) throw IOException("timeout ambiguo")
                successEcho("2030-01-01T00:05:00.000Z")(request, key)
            }
        }
        val vm = newViewModel(api)
        runCurrent()

        vm.onTurnOnThresholdChange(80f)
        vm.save()
        runCurrent()
        assertTrue(
            (vm.uiState.value as AutomationsUiState.Loaded).saveState is
                SaveState.OfflineAmbiguous
        )
        assertEquals(listOf("key-1"), api.saveKeys.toList())

        // Edita apos a ambiguidade e toca SALVAR (caminho do botao, nao retrySave).
        vm.onTurnOnThresholdChange(75f)
        vm.save()
        runCurrent()

        assertEquals(2, api.saveCalls.get())
        assertEquals(listOf("key-1", "key-2"), api.saveKeys.toList())
        assertEquals(75, api.saveRequests[1].turnOnThreshold)
        val loaded = vm.uiState.value as AutomationsUiState.Loaded
        assertTrue(loaded.saveState is SaveState.Saved)
        assertTrue(!loaded.dirty)
    }

    // M3T-B1 (2): ambiguo -> Salvar sem editar = mesma chave (1 efeito).
    @Test
    fun ambiguo_salvar_sem_editar_reusa_chave_via_botao() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        var attempts = 0
        val api = FakeAutomationsApi().apply {
            saveHandler = { request, key ->
                attempts++
                if (attempts == 1) throw IOException("timeout ambiguo")
                successEcho("2030-01-01T00:05:00.000Z")(request, key)
            }
        }
        val vm = newViewModel(api)
        runCurrent()

        vm.onTurnOnThresholdChange(80f)
        vm.save()
        runCurrent()
        assertTrue(
            (vm.uiState.value as AutomationsUiState.Loaded).saveState is
                SaveState.OfflineAmbiguous
        )

        vm.save()
        runCurrent()

        assertEquals(2, api.saveCalls.get())
        assertEquals(listOf("key-1", "key-1"), api.saveKeys.toList())
        assertTrue(
            (vm.uiState.value as AutomationsUiState.Loaded).saveState is SaveState.Saved
        )
    }

    // M3T-B1 (3): 409 sem serverVersion (reused) nao oferece sobrescrita:
    // saveOverServerVersion e no-op e nenhum POST sem expectedUpdatedAt sai.
    @Test
    fun conflito_409_sem_versao_nao_oferece_sobrescrita() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeAutomationsApi().apply {
            saveHandler = { _, _ -> throw reused409() }
        }
        val vm = newViewModel(api)
        runCurrent()

        vm.onTurnOnThresholdChange(80f)
        vm.save()
        runCurrent()

        val loaded = vm.uiState.value as AutomationsUiState.Loaded
        val conflict = loaded.saveState as SaveState.Conflict
        assertEquals(null, conflict.serverVersion)
        assertEquals(1, api.saveCalls.get())

        vm.saveOverServerVersion()
        runCurrent()

        assertEquals(1, api.saveCalls.get())
        val after = vm.uiState.value as AutomationsUiState.Loaded
        assertTrue(after.saveState is SaveState.Conflict)
        assertEquals(80, after.form.turnOnThreshold)
        assertTrue(after.dirty)
    }

    @Test
    fun hora_invalida_valida_sem_post() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeAutomationsApi()
        val vm = newViewModel(api)
        runCurrent()

        vm.onAdvancedChange { it.copy(peakStartTime = "99:99") }
        vm.save()
        runCurrent()

        assertEquals(0, api.saveCalls.get())
        assertTrue(
            (vm.uiState.value as AutomationsUiState.Loaded).saveState is
                SaveState.ValidationError
        )
    }
}
