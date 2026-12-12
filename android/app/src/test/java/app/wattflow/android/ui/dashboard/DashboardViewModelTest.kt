package app.wattflow.android.ui.dashboard

import app.wattflow.android.data.remote.dto.DashboardStatusDto
import app.wattflow.android.data.remote.dto.DashboardStatusResponseDto
import app.wattflow.android.data.repository.SessionRepository
import app.wattflow.android.data.repository.TelemetryRepository
import app.wattflow.android.support.FakeAuthApi
import app.wattflow.android.support.FakeClock
import app.wattflow.android.support.FakeTelemetryApi
import app.wattflow.android.support.FakeTelemetrySseClient
import app.wattflow.android.support.FakeTokenStore
import kotlin.random.Random
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestCoroutineScheduler
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * F7O: ao (re)entrar no Dashboard, um poll imediato reflete configuracao
 * criada fora (wizard/seed) — o card BYOK nao fica stale. Oraculo = contador
 * de chamadas do dashboard-status no fake + isConfigured publicado.
 *
 * Scheduler MANUAL (runBlocking + runCurrent): o DashboardViewModel tem um
 * ticker de 1s em loop infinito no viewModelScope — sob runTest o scheduler
 * nunca fica idle e o teste trava no encerramento (avanco automatico).
 * Aqui so drenamos o instante atual, explicitamente.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class DashboardViewModelTest {

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    @Test
    fun reentrar_dispara_poll_e_atualiza_is_configured() {
        val scheduler = TestCoroutineScheduler()
        Dispatchers.setMain(StandardTestDispatcher(scheduler))
        runBlocking {
            val clock = FakeClock()
            val store = FakeTokenStore().apply {
                accessToken = "access-teste"
                refreshToken = "refresh-teste"
            }
            val authApi = FakeAuthApi()
            val sessionRepository = SessionRepository(store, authApi, authApi, clock)
            val api = FakeTelemetryApi().apply {
                handler = {
                    DashboardStatusResponseDto(
                        success = true,
                        data = DashboardStatusDto(isConfigured = false)
                    )
                }
            }
            val repository = TelemetryRepository(
                telemetryApi = api,
                sseClient = FakeTelemetrySseClient(),
                sessionRepository = sessionRepository,
                clock = clock,
                scope = CoroutineScope(StandardTestDispatcher(scheduler) + Job()),
                streamUrl = "http://127.0.0.1:3000/api/telemetry/stream",
                random = Random(42)
            )
            val vm = DashboardViewModel(
                telemetryRepository = repository,
                sessionRepository = sessionRepository,
                clock = clock
            )
            scheduler.runCurrent()

            assertEquals(false, vm.uiState.value.isConfigured)
            val callsBefore = api.dashboardCalls.get()

            // Configuracao criada fora (seed): reentrar deve buscar de novo.
            api.handler = {
                DashboardStatusResponseDto(
                    success = true,
                    data = DashboardStatusDto(isConfigured = true)
                )
            }
            vm.onScreenEntered()
            scheduler.runCurrent()

            assertEquals(callsBefore + 1, api.dashboardCalls.get())
            assertTrue(vm.uiState.value.isConfigured == true)
        }
    }
}
