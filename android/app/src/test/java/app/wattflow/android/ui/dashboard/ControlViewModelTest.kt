package app.wattflow.android.ui.dashboard

import app.wattflow.android.data.remote.dto.DashboardStatusDto
import app.wattflow.android.data.remote.dto.DashboardStatusResponseDto
import app.wattflow.android.data.remote.dto.SyncResponseDto
import app.wattflow.android.data.remote.dto.SyncResultDto
import app.wattflow.android.data.remote.dto.TestControlResponseDto
import app.wattflow.android.data.repository.SessionRepository
import app.wattflow.android.data.repository.TelemetryRepository
import app.wattflow.android.support.FakeAuthApi
import app.wattflow.android.support.FakeClock
import app.wattflow.android.support.FakeControlApi
import app.wattflow.android.support.FakeSyncApi
import app.wattflow.android.support.FakeTelemetryApi
import app.wattflow.android.support.FakeTelemetrySseClient
import app.wattflow.android.support.FakeTokenStore
import java.io.IOException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.HttpException
import retrofit2.Response as RetrofitResponse
import kotlin.random.Random

/**
 * Defesas do M2 (plano SS4.2): oraculo = contador de POST e lista de chaves
 * de idempotencia no fake, nunca log visual. Duplo toque=1, cancelar=0,
 * palavra invalida=0, retry da mesma intencao reusa a chave (1 efeito).
 */
@OptIn(ExperimentalCoroutinesApi::class)
class ControlViewModelTest {

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private class Harness(
        val viewModel: ControlViewModel,
        val telemetryRepository: TelemetryRepository,
        val sse: FakeTelemetrySseClient,
        val clock: FakeClock,
        val telemetryApi: FakeTelemetryApi,
        val syncApi: FakeSyncApi
    )

    private fun dashboard(
        stormActive: Boolean,
        syncTime: String = "2030-01-01T00:00:00.000Z"
    ) = DashboardStatusResponseDto(
        success = true,
        isAuthenticated = true,
        data = DashboardStatusDto(
            isConfigured = true,
            isStormModeActive = stormActive,
            lastBatteryPercentage = 50.0,
            lastSolarWatts = 100.0,
            lastOutputWatts = 50.0,
            lastAction = "DISABLE_ECOFLOW_AC",
            lastSyncTime = syncTime
        )
    )

    private fun newHarness(
        scope: TestScope,
        controlApi: FakeControlApi,
        syncApi: FakeSyncApi = FakeSyncApi()
    ): Harness {
        val clock = FakeClock()
        val store = FakeTokenStore().apply {
            accessToken = "access-teste"
            refreshToken = "refresh-teste"
        }
        val authApi = FakeAuthApi()
        val sessionRepository = SessionRepository(store, authApi, authApi, clock)
        val telemetryApi = FakeTelemetryApi().apply {
            handler = { dashboard(stormActive = false) }
        }
        val sse = FakeTelemetrySseClient()
        val telemetryRepository = TelemetryRepository(
            telemetryApi = telemetryApi,
            sseClient = sse,
            sessionRepository = sessionRepository,
            clock = clock,
            scope = scope,
            streamUrl = "http://127.0.0.1:3000/api/telemetry/stream",
            random = Random(42)
        )
        telemetryRepository.start()
        var keyCounter = 0
        val viewModel = ControlViewModel(
            controlApi = controlApi,
            telemetryRepository = telemetryRepository,
            sessionRepository = sessionRepository,
            clock = clock,
            idGenerator = { "key-${++keyCounter}" },
            syncApi = syncApi
        )
        return Harness(viewModel, telemetryRepository, sse, clock, telemetryApi, syncApi)
    }

    private fun emitAcEnabled(sse: FakeTelemetrySseClient, enabled: Boolean) {
        val flag = if (enabled) "true" else "false"
        sse.emit(
            "telemetry",
            """{"batteryPercentage":50,"solarInputWatts":100,"outputWatts":50,""" +
                """"isAcOutputEnabled":$flag,"updatedAt":"2030-01-01T00:01:00.000Z"}"""
        )
    }

    @Test
    fun duplo_toque_na_confirmacao_emite_um_post_e_confirma_no_readback() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val gate = CompletableDeferred<Unit>()
        val controlApi = FakeControlApi().apply {
            testHandler = { _, _ ->
                gate.await()
                TestControlResponseDto(success = true, message = "AC ligada")
            }
        }
        val harness = newHarness(this, controlApi)
        runCurrent()
        val vm = harness.viewModel

        vm.openAcConfirmation(AcTarget.ON)
        vm.confirmAcWord("LIGAR")
        vm.confirmAcWord("LIGAR")
        runCurrent()

        assertEquals(1, controlApi.testCalls.get())
        assertEquals(listOf("key-1"), controlApi.testKeys.toList())
        assertTrue(vm.uiState.value.ac is AcControlState.Sending)

        gate.complete(Unit)
        runCurrent()
        assertTrue(vm.uiState.value.ac is AcControlState.AwaitingReadback)

        emitAcEnabled(harness.sse, enabled = true)
        runCurrent()

        val confirmed = vm.uiState.value.ac as AcControlState.Confirmed
        assertEquals(AcTarget.ON, confirmed.target)
        assertEquals("AC ligada", confirmed.message)
        assertTrue(!vm.uiState.value.isBusy)

        harness.telemetryRepository.stop()
    }

    @Test
    fun cancelar_e_palavra_invalida_emitem_zero_post() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val controlApi = FakeControlApi()
        val harness = newHarness(this, controlApi)
        runCurrent()
        val vm = harness.viewModel

        vm.openAcConfirmation(AcTarget.OFF)
        vm.cancelAcConfirmation()
        assertEquals(AcControlState.Idle, vm.uiState.value.ac)
        assertEquals(0, controlApi.testCalls.get())

        vm.openAcConfirmation(AcTarget.ON)
        vm.confirmAcWord("LIGA")
        runCurrent()
        assertTrue(vm.uiState.value.ac is AcControlState.WordRejected)
        assertEquals(0, controlApi.testCalls.get())

        // Corrige a palavra (trim+uppercase): ai sim, exatamente 1 POST.
        vm.confirmAcWord(" ligar ")
        runCurrent()
        assertEquals(1, controlApi.testCalls.get())

        harness.telemetryRepository.stop()
    }

    @Test
    fun erro_de_negocio_200_success_false_exibe_erro_sem_travar() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val controlApi = FakeControlApi().apply {
            testHandler = { _, _ ->
                TestControlResponseDto(
                    success = false,
                    message = "A EcoFlow recusou a comutação."
                )
            }
        }
        val harness = newHarness(this, controlApi)
        runCurrent()
        val vm = harness.viewModel

        vm.openAcConfirmation(AcTarget.ON)
        vm.confirmAcWord("LIGAR")
        runCurrent()

        val state = vm.uiState.value.ac as AcControlState.BusinessError
        assertEquals("A EcoFlow recusou a comutação.", state.message)
        assertEquals(1, controlApi.testCalls.get())
        assertTrue(!vm.uiState.value.isBusy)

        vm.dismissAcResult()
        assertEquals(AcControlState.Idle, vm.uiState.value.ac)

        harness.telemetryRepository.stop()
    }

    @Test
    fun retry_da_mesma_intencao_reusa_chave_com_um_unico_efeito() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val executedKeys = mutableSetOf<String>()
        var physicalEffects = 0
        val controlApi = FakeControlApi().apply {
            testHandler = { _, key ->
                if (key in executedKeys) {
                    TestControlResponseDto(success = true, message = "replay")
                } else {
                    executedKeys.add(key)
                    physicalEffects++
                    // Timeout ambiguo: executou no servidor, resposta nao chegou.
                    throw IOException("timeout apos executar")
                }
            }
        }
        val harness = newHarness(this, controlApi)
        runCurrent()
        val vm = harness.viewModel

        vm.openAcConfirmation(AcTarget.ON)
        vm.confirmAcWord("LIGAR")
        runCurrent()

        assertTrue(vm.uiState.value.ac is AcControlState.OfflineAmbiguous)
        assertEquals(1, physicalEffects)

        vm.retryAc()
        runCurrent()

        assertEquals(2, controlApi.testCalls.get())
        assertEquals(listOf("key-1", "key-1"), controlApi.testKeys.toList())
        assertEquals(1, physicalEffects)
        assertTrue(vm.uiState.value.ac is AcControlState.AwaitingReadback)

        emitAcEnabled(harness.sse, enabled = true)
        runCurrent()
        assertTrue(vm.uiState.value.ac is AcControlState.Confirmed)

        harness.telemetryRepository.stop()
    }

    @Test
    fun storm_sheet_cancela_zero_post_e_desligar_e_um_toque() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val controlApi = FakeControlApi()
        val harness = newHarness(this, controlApi)
        runCurrent()
        val vm = harness.viewModel

        vm.requestStormOn()
        assertTrue(vm.uiState.value.storm is StormControlState.AwaitingOnConfirmation)
        vm.cancelStormConfirmation()
        assertEquals(0, controlApi.stormCalls.get())

        vm.requestStormOn()
        vm.confirmStormOn()
        runCurrent()
        assertEquals(1, controlApi.stormCalls.get())
        assertEquals(listOf(true), controlApi.stormDesired.toList())
        assertTrue(vm.uiState.value.storm is StormControlState.AwaitingReadback)

        harness.telemetryApi.handler = { dashboard(stormActive = true) }
        advanceTimeBy(5_000)
        runCurrent()
        assertTrue(vm.uiState.value.storm is StormControlState.Confirmed)

        vm.dismissStormResult()
        vm.stormOff()
        runCurrent()
        assertEquals(2, controlApi.stormCalls.get())
        assertEquals(listOf(true, false), controlApi.stormDesired.toList())

        harness.telemetryApi.handler = { dashboard(stormActive = false) }
        advanceTimeBy(5_000)
        runCurrent()
        assertTrue(vm.uiState.value.storm is StormControlState.Confirmed)

        harness.telemetryRepository.stop()
    }

    @Test
    fun storm_429_bloqueia_retry_ate_a_janela_com_a_mesma_chave() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val controlApi = FakeControlApi().apply {
            stormHandler = { _, _ -> throw rateLimitedHttp() }
        }
        val harness = newHarness(this, controlApi)
        runCurrent()
        val vm = harness.viewModel

        vm.stormOff()
        runCurrent()
        assertEquals(1, controlApi.stormCalls.get())
        val limited = vm.uiState.value.storm as StormControlState.RateLimited
        assertEquals(30, limited.retryAfterSeconds)

        vm.retryStorm()
        runCurrent()
        assertEquals(1, controlApi.stormCalls.get())

        harness.clock.advanceMs(31_000)
        vm.retryStorm()
        runCurrent()
        assertEquals(2, controlApi.stormCalls.get())
        assertEquals(listOf("key-1", "key-1"), controlApi.stormKeys.toList())

        harness.telemetryRepository.stop()
    }

    @Test
    fun storm_off_apos_on_ambiguo_usa_chave_nova_sem_reused() = runTest {
        // M2-B1: ON ambiguo retem a chave; Desligar (intencao oposta) gera chave nova.
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        var stormAttempts = 0
        val controlApi = FakeControlApi().apply {
            stormHandler = { request, _ ->
                stormAttempts++
                if (stormAttempts == 1) {
                    throw IOException("timeout ambiguo apos aplicar")
                }
                app.wattflow.android.data.remote.dto.StormModeResponseDto(
                    success = true,
                    message = "ok",
                    data = app.wattflow.android.data.remote.dto.StormModeDataDto(
                        isStormModeActive = request.isStormModeActive,
                        acSwitchedToGrid = false
                    )
                )
            }
        }
        val harness = newHarness(this, controlApi)
        runCurrent()
        val vm = harness.viewModel

        vm.requestStormOn()
        vm.confirmStormOn()
        runCurrent()
        assertTrue(vm.uiState.value.storm is StormControlState.OfflineAmbiguous)
        assertEquals(1, controlApi.stormCalls.get())

        // O poll seguinte mostra o storm ATIVO (o ON ambiguo aplicou no servidor).
        harness.telemetryApi.handler = { dashboard(stormActive = true) }
        advanceTimeBy(5_000)
        runCurrent()
        assertEquals(true, vm.uiState.value.stormActive)

        vm.stormOff()
        runCurrent()

        assertEquals(2, controlApi.stormCalls.get())
        assertEquals(listOf("key-1", "key-2"), controlApi.stormKeys.toList())
        assertEquals(listOf(true, false), controlApi.stormDesired.toList())

        harness.telemetryApi.handler = { dashboard(stormActive = false) }
        advanceTimeBy(5_000)
        runCurrent()
        assertTrue(vm.uiState.value.storm is StormControlState.Confirmed)

        harness.telemetryRepository.stop()
    }

    @Test
    fun storm_readback_confirma_em_live_sem_tick_periodico() = runTest {
        // M2-B2: com o SSE saudavel (LIVE) o loop nao polla; o readback forca
        // um poll imediato pos-200 e confirma sem esperar tick futuro.
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val controlApi = FakeControlApi()
        val harness = newHarness(this, controlApi)
        runCurrent()

        emitAcEnabled(harness.sse, enabled = false)
        runCurrent()
        assertEquals(
            app.wattflow.android.data.repository.ConnectionStatus.LIVE,
            harness.telemetryRepository.state.value.status
        )
        assertEquals(1, harness.telemetryApi.dashboardCalls.get())

        harness.telemetryApi.handler = { dashboard(stormActive = true) }
        val vm = harness.viewModel
        vm.requestStormOn()
        vm.confirmStormOn()
        runCurrent()

        // Confirmou com o pollNow pos-200: exatamente 1 poll extra, sem tick de 5s.
        assertEquals(2, harness.telemetryApi.dashboardCalls.get())
        assertTrue(vm.uiState.value.storm is StormControlState.Confirmed)
        assertEquals(
            app.wattflow.android.data.repository.ConnectionStatus.LIVE,
            harness.telemetryRepository.state.value.status
        )

        harness.telemetryRepository.stop()
    }

    @Test
    fun ac_readback_em_live_forca_pollNow_e_confirma_so_com_leitura_nova() = runTest {
        // M6/R-M5-4: em LIVE o loop nao polla; o POST 200 forca pollNow()
        // (oraculo = dashboardCalls +1 sem tick de 5s) e a confirmacao so
        // vem de leitura realmente nova com o AC no estado desejado — o DTO
        // de poll nao carrega o campo AC, logo o SSE seguinte confirma.
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val controlApi = FakeControlApi()
        val harness = newHarness(this, controlApi)
        runCurrent()

        emitAcEnabled(harness.sse, enabled = false)
        runCurrent()
        assertEquals(
            app.wattflow.android.data.repository.ConnectionStatus.LIVE,
            harness.telemetryRepository.state.value.status
        )
        assertEquals(1, harness.telemetryApi.dashboardCalls.get())

        val vm = harness.viewModel
        vm.openAcConfirmation(AcTarget.ON)
        vm.confirmAcWord("LIGAR")
        runCurrent()

        assertEquals(1, controlApi.testCalls.get())
        assertEquals(2, harness.telemetryApi.dashboardCalls.get())
        assertTrue(vm.uiState.value.ac is AcControlState.AwaitingReadback)

        harness.sse.emit(
            "telemetry",
            """{"batteryPercentage":50,"solarInputWatts":100,"outputWatts":50,""" +
                """"isAcOutputEnabled":true,"updatedAt":"2030-01-01T00:03:00.000Z"}"""
        )
        runCurrent()

        val confirmed = vm.uiState.value.ac as AcControlState.Confirmed
        assertEquals(AcTarget.ON, confirmed.target)
        assertTrue(!vm.uiState.value.isBusy)

        harness.telemetryRepository.stop()
    }

    @Test
    fun sync_manual_sucesso_exibe_o_detalhe_do_servidor() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val syncApi = FakeSyncApi()
        val harness = newHarness(this, FakeControlApi(), syncApi)
        runCurrent()

        harness.viewModel.syncNow()
        harness.viewModel.syncNow()
        runCurrent()

        assertEquals(1, syncApi.calls.get())
        val done = harness.viewModel.uiState.value.sync as SyncUiState.Done
        assertEquals("Ciclo executado com sucesso.", done.message)

        harness.telemetryRepository.stop()
    }

    @Test
    fun sync_manual_recusa_200_success_false_vira_falha_nomeada() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val syncApi = FakeSyncApi().apply {
            handler = {
                SyncResponseDto(success = false, message = "Estação não configurada.")
            }
        }
        val harness = newHarness(this, FakeControlApi(), syncApi)
        runCurrent()

        harness.viewModel.syncNow()
        runCurrent()

        val failed = harness.viewModel.uiState.value.sync as SyncUiState.Failed
        assertEquals("Estação não configurada.", failed.message)

        harness.telemetryRepository.stop()
    }

    @Test
    fun sync_manual_429_respeita_a_janela_e_libera_depois() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val syncApi = FakeSyncApi().apply {
            handler = { throw syncRateLimitedHttp() }
        }
        val harness = newHarness(this, FakeControlApi(), syncApi)
        runCurrent()

        harness.viewModel.syncNow()
        runCurrent()

        val limited = harness.viewModel.uiState.value.sync as SyncUiState.RateLimited
        assertEquals(harness.clock.nowMs() + 30_000L, limited.untilMs)
        assertEquals(1, syncApi.calls.get())

        // Dentro da janela: toque nao emite POST.
        harness.viewModel.syncNow()
        runCurrent()
        assertEquals(1, syncApi.calls.get())

        // Apos a janela: sincroniza de novo (agora com sucesso).
        syncApi.handler = {
            SyncResponseDto(success = true, data = SyncResultDto(detailMessage = "ok"))
        }
        harness.clock.advanceMs(31_000)
        harness.viewModel.syncNow()
        runCurrent()
        assertEquals(2, syncApi.calls.get())
        assertTrue(harness.viewModel.uiState.value.sync is SyncUiState.Done)

        harness.telemetryRepository.stop()
    }

    @Test
    fun sync_manual_offline_vira_falha_sem_tocar_a_sessao() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val syncApi = FakeSyncApi().apply {
            handler = { throw IOException("sem rota") }
        }
        val harness = newHarness(this, FakeControlApi(), syncApi)
        runCurrent()

        harness.viewModel.syncNow()
        runCurrent()

        val failed = harness.viewModel.uiState.value.sync as SyncUiState.Failed
        assertEquals("Sem conexão com o servidor.", failed.message)

        harness.telemetryRepository.stop()
    }

    private fun syncRateLimitedHttp(): HttpException {
        val body = "{\"success\":false,\"message\":\"Muitas sincronizações.\"}"
        val raw = okhttp3.Response.Builder()
            .request(okhttp3.Request.Builder().url("http://127.0.0.1/api/sync").build())
            .protocol(okhttp3.Protocol.HTTP_1_1)
            .code(429)
            .message("Too Many Requests")
            .header("Retry-After", "30")
            .body(body.toResponseBody("application/json".toMediaType()))
            .build()
        return HttpException(
            RetrofitResponse.error<SyncResponseDto>(
                body.toResponseBody("application/json".toMediaType()),
                raw
            )
        )
    }

    private fun rateLimitedHttp(): HttpException {
        val body = "{\"success\":false,\"message\":\"Muitas tentativas.\"}"
        val raw = okhttp3.Response.Builder()
            .request(okhttp3.Request.Builder().url("http://127.0.0.1/api/storm-mode").build())
            .protocol(okhttp3.Protocol.HTTP_1_1)
            .code(429)
            .message("Too Many Requests")
            .header("Retry-After", "30")
            .body(body.toResponseBody("application/json".toMediaType()))
            .build()
        return HttpException(
            RetrofitResponse.error<app.wattflow.android.data.remote.dto.StormModeResponseDto>(
                body.toResponseBody("application/json".toMediaType()),
                raw
            )
        )
    }
}
