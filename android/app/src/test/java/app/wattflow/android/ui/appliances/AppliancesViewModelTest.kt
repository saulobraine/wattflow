package app.wattflow.android.ui.appliances

import app.wattflow.android.data.remote.dto.ApplianceBatchToggleRequestDto
import app.wattflow.android.data.repository.SessionRepository
import app.wattflow.android.support.FakeAppliancesApi
import app.wattflow.android.support.FakeAuthApi
import app.wattflow.android.support.FakeClock
import app.wattflow.android.support.FakeTokenStore
import java.io.IOException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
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
 * M5 appliances: totais do servidor (sem recalculo), 409 duplicado visivel,
 * excluir somente com confirmacao (cancelar = 0 DELETE), offline sem
 * enfileirar. Oraculo = contadores/requests do fake.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class AppliancesViewModelTest {

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun newViewModel(api: FakeAppliancesApi): AppliancesViewModel {
        val clock = FakeClock()
        val store = FakeTokenStore().apply {
            accessToken = "access-teste"
            refreshToken = "refresh-teste"
        }
        val authApi = FakeAuthApi()
        val sessionRepository = SessionRepository(store, authApi, authApi, clock)
        return AppliancesViewModel(
            appliancesApi = api,
            sessionRepository = sessionRepository,
            clock = clock
        )
    }

    private fun duplicate409(): HttpException {
        val body = "{\"success\":false,\"error\":\"duplicate_appliance_name\"," +
            "\"message\":\"Já existe uma carga com este nome.\"}"
        val raw = okhttp3.Response.Builder()
            .request(okhttp3.Request.Builder().url("http://127.0.0.1/api/appliances").build())
            .protocol(okhttp3.Protocol.HTTP_1_1)
            .code(409)
            .message("Conflict")
            .body(body.toResponseBody("application/json".toMediaType()))
            .build()
        return HttpException(
            RetrofitResponse.error<Any>(
                body.toResponseBody("application/json".toMediaType()),
                raw
            )
        )
    }

    @Test
    fun simulador_usa_totais_do_servidor() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeAppliancesApi()
        val vm = newViewModel(api)
        runCurrent()

        val loaded = vm.uiState.value as AppliancesUiState.Loaded
        assertEquals(2, loaded.appliances.size)
        assertEquals(1050.0, loaded.totalSimulatedWatts!!, 0.0001)
        assertEquals("3h 30min", loaded.formattedSimulatedRuntime)
        // Parametro do simulador (fallback do servidor) — exposto como tal.
        assertEquals(80.0, loaded.simulatorBatteryPercentage!!, 0.0001)
    }

    @Test
    fun duplicado_409_visivel() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeAppliancesApi().apply {
            createHandler = { throw duplicate409() }
        }
        val vm = newViewModel(api)
        runCurrent()

        vm.addAppliance("Geladeira", "ESSENTIAL", "150")
        runCurrent()

        val loaded = vm.uiState.value as AppliancesUiState.Loaded
        assertEquals(1, api.createCalls.get())
        assertTrue(loaded.errorMessage!!.contains("Já existe"))
        // F7O: busy liberado e lista do servidor intacta (sem o duplicado).
        assertTrue(!loaded.busy)
        assertEquals(2, loaded.appliances.size)
    }

    // F7O (b): corrigido o nome e tentado de novo com sucesso, o erro some
    // (o reload pos-sucesso limpa o mutationError — nada de erro stale).
    @Test
    fun erro_some_ao_salvar_com_sucesso() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        var failFirst = true
        val api = FakeAppliancesApi().apply {
            createHandler = {
                if (failFirst) {
                    failFirst = false
                    throw duplicate409()
                }
                app.wattflow.android.data.remote.dto.ApplianceMutationResponseDto(success = true)
            }
        }
        val vm = newViewModel(api)
        runCurrent()

        vm.addAppliance("Geladeira", "ESSENTIAL", "150")
        runCurrent()
        var loaded = vm.uiState.value as AppliancesUiState.Loaded
        assertTrue(loaded.errorMessage!!.contains("Já existe"))

        vm.addAppliance("Freezer", "ESSENTIAL", "180")
        runCurrent()
        loaded = vm.uiState.value as AppliancesUiState.Loaded
        assertEquals(2, api.createCalls.get())
        assertEquals(null, loaded.errorMessage)
        assertTrue(!loaded.busy)
    }

    @Test
    fun excluir_exige_confirmacao_cancelar_nao_deleta() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeAppliancesApi()
        val vm = newViewModel(api)
        runCurrent()

        val target = (vm.uiState.value as AppliancesUiState.Loaded).appliances.first()
        vm.requestDelete(target)
        runCurrent()
        var loaded = vm.uiState.value as AppliancesUiState.Loaded
        assertEquals(target, loaded.pendingDelete)
        assertEquals(0, api.deleteCalls.get())

        vm.cancelDelete()
        runCurrent()
        loaded = vm.uiState.value as AppliancesUiState.Loaded
        assertEquals(null, loaded.pendingDelete)
        assertEquals(0, api.deleteCalls.get())

        vm.requestDelete(target)
        vm.confirmDelete()
        runCurrent()
        assertEquals(1, api.deleteCalls.get())
        assertEquals(listOf("app-1"), api.deleteIds.toList())
    }

    // B-1 (F7L): CT em nivel de FIO — serializa com a MESMA config de Json
    // do app (NetworkModule:46-51; encodeDefaults fica false de proposito) e
    // assevera que o literal chega ao corpo. A assercao de objeto sozinha
    // deu falsa confianca no F7J.
    @Test
    fun toggle_lote_serializa_action_no_fio() {
        val appJson = Json {
            ignoreUnknownKeys = true
            explicitNulls = false
        }
        val body = appJson.encodeToString(
            ApplianceBatchToggleRequestDto(
                action = "toggleSimulation",
                applianceIds = listOf("app-1"),
                isActive = true
            )
        )
        assertTrue("corpo sem action: $body", body.contains("\"toggleSimulation\""))
        assertTrue(body.contains("\"applianceIds\""))
        assertTrue(body.contains("\"app-1\""))
    }

    @Test
    fun toggle_lote_e_recarrrega_do_servidor() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeAppliancesApi()
        val vm = newViewModel(api)
        runCurrent()
        val getsBefore = api.getCalls.get()

        val target = (vm.uiState.value as AppliancesUiState.Loaded).appliances.first()
        vm.toggle(target, active = false)
        runCurrent()

        assertEquals(1, api.toggleCalls.get())
        val request = api.toggleRequests.single()
        // F7J: discriminador literal que o schema do backend exige.
        assertEquals("toggleSimulation", request.action)
        assertEquals(listOf("app-1"), request.applianceIds)
        assertEquals(false, request.isActive)
        // Sucesso relê a lista (totais do servidor, nao calculo local).
        assertTrue(api.getCalls.get() > getsBefore)
    }

    @Test
    fun offline_criar_nao_enfileira() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeAppliancesApi().apply {
            createHandler = { throw IOException("sem rede") }
        }
        val vm = newViewModel(api)
        runCurrent()

        vm.addAppliance("TV", "COMFORT", "120")
        runCurrent()

        val loaded = vm.uiState.value as AppliancesUiState.Loaded
        assertEquals(1, api.createCalls.get())
        assertTrue(loaded.errorMessage!!.contains("Sem conexão"))

        advanceUntilIdle()
        assertEquals(1, api.createCalls.get())
    }
}
