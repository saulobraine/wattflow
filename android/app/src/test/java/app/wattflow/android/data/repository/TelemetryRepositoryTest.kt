package app.wattflow.android.data.repository

import app.wattflow.android.core.network.TelemetrySseException
import app.wattflow.android.support.FakeAuthApi
import app.wattflow.android.support.FakeClock
import app.wattflow.android.support.FakeTelemetryApi
import app.wattflow.android.support.FakeTelemetrySseClient
import app.wattflow.android.support.FakeTokenStore
import app.wattflow.android.data.remote.dto.DashboardStatusDto
import app.wattflow.android.data.remote.dto.DashboardStatusResponseDto
import java.io.IOException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.HttpException
import retrofit2.Response as RetrofitResponse
import kotlin.random.Random

@OptIn(ExperimentalCoroutinesApi::class)
class TelemetryRepositoryTest {

    private fun dashboardResponse(
        battery: Double?,
        solar: Double?,
        output: Double?,
        action: String?,
        syncTime: String,
        configured: Boolean = true
    ) = DashboardStatusResponseDto(
        success = true,
        isAuthenticated = true,
        data = DashboardStatusDto(
            isConfigured = configured,
            lastBatteryPercentage = battery,
            lastSolarWatts = solar,
            lastOutputWatts = output,
            lastAction = action,
            lastSyncTime = syncTime
        )
    )

    private fun sseJson(battery: Int, solar: Int, output: Int, updatedAt: String): String =
        """{"batteryPercentage":$battery,"solarInputWatts":$solar,"outputWatts":$output,""" +
            """"isAcOutputEnabled":true,"updatedAt":"$updatedAt"}"""

    private fun newRepository(
        testScope: kotlinx.coroutines.test.TestScope,
        api: FakeTelemetryApi,
        sse: FakeTelemetrySseClient,
        store: FakeTokenStore,
        clock: FakeClock,
        sessionRepo: SessionRepository
    ): TelemetryRepository = TelemetryRepository(
        telemetryApi = api,
        sseClient = sse,
        sessionRepository = sessionRepo,
        clock = clock,
        scope = testScope,
        streamUrl = "http://127.0.0.1:3000/api/telemetry/stream",
        random = Random(42)
    )

    private fun sessionWithFreshAccess(
        store: FakeTokenStore,
        clock: FakeClock,
        api: FakeAuthApi = FakeAuthApi()
    ): SessionRepository {
        // Access fresco (2030) em memoria: refreshAccess nao chama a rede.
        store.accessToken = "access-teste"
        store.refreshToken = "refresh-teste"
        val repo = SessionRepository(store, api, api, clock)
        return repo
    }

    @Test
    fun start_abre_um_stream_e_aplica_snapshot_sse() = runTest {
        val clock = FakeClock()
        val store = FakeTokenStore()
        val session = sessionWithFreshAccess(store, clock)
        // Expiracao conhecida e distante: injeta via login seguido de estado manual.
        val api = FakeTelemetryApi().apply {
            handler = {
                dashboardResponse(95.0, 1400.0, 420.0, "ENABLE_ECOFLOW_AC", "2030-01-01T00:00:00.000Z")
            }
        }
        val sse = FakeTelemetrySseClient()
        val repo = newRepository(this, api, sse, store, clock, session)

        repo.start()
        repo.start()
        runCurrent()

        assertEquals(1, sse.connectCalls.get())
        assertEquals("http://127.0.0.1:3000/api/telemetry/stream", sse.lastUrl)

        sse.emit("telemetry", sseJson(87, 910, 360, "2030-01-01T00:01:00.000Z"))
        runCurrent()

        val data = repo.state.value
        assertEquals(ConnectionStatus.LIVE, data.status)
        assertEquals(87.0, data.snapshot?.batteryPercentage)
        assertEquals(550.0, data.snapshot?.netWatts)
        assertEquals(true, data.snapshot?.acOutputEnabled)

        repo.stop()
    }

    @Test
    fun stop_cancela_stream_e_ignora_evento_tardio() = runTest {
        val clock = FakeClock()
        val store = FakeTokenStore()
        val session = sessionWithFreshAccess(store, clock)
        val api = FakeTelemetryApi().apply {
            handler = {
                dashboardResponse(50.0, 100.0, 50.0, "ENABLE_ECOFLOW_AC", "2030-01-01T00:00:00.000Z")
            }
        }
        val sse = FakeTelemetrySseClient()
        val repo = newRepository(this, api, sse, store, clock, session)

        repo.start()
        runCurrent()
        sse.emit("telemetry", sseJson(87, 910, 360, "2030-01-01T00:01:00.000Z"))
        runCurrent()
        assertEquals(87.0, repo.state.value.snapshot?.batteryPercentage)

        repo.stop()
        runCurrent()
        assertTrue(sse.cancelled)
        assertEquals(ConnectionStatus.OFFLINE, repo.state.value.status)

        // Callback tardio da listener antiga: nao pode ressuscitar dado nem status.
        sse.emit("telemetry", sseJson(10, 1, 1, "2030-01-01T00:02:00.000Z"))
        runCurrent()
        assertEquals(87.0, repo.state.value.snapshot?.batteryPercentage)
    }

    @Test
    fun queda_sse_cai_para_polling_sem_misturar_fontes_antigas() = runTest {
        val clock = FakeClock()
        val store = FakeTokenStore()
        val session = sessionWithFreshAccess(store, clock)
        val api = FakeTelemetryApi().apply {
            handler = {
                // Polling mais velho que o SSE vivo: nao pode sobrescrever (frescor).
                dashboardResponse(48.0, 240.0, 0.0, "DISABLE_ECOFLOW_AC", "2030-01-01T00:00:30.000Z")
            }
        }
        val sse = FakeTelemetrySseClient()
        val repo = newRepository(this, api, sse, store, clock, session)

        repo.start()
        runCurrent()
        sse.emit("telemetry", sseJson(87, 910, 360, "2030-01-01T00:01:00.000Z"))
        runCurrent()
        assertEquals(ConnectionStatus.LIVE, repo.state.value.status)

        sse.fail(TelemetrySseException(null))
        runCurrent()

        // Polling de fallback disparou, mas o dado SSE (mais novo) permanece inteiro.
        assertTrue(repo.state.value.status != ConnectionStatus.LIVE)
        assertEquals(87.0, repo.state.value.snapshot?.batteryPercentage)
        assertEquals(910.0, repo.state.value.snapshot?.solarWatts)

        // Agora o polling traz dado mais novo que o SSE: aplica atomicamente.
        api.handler = {
            dashboardResponse(48.0, 240.0, 0.0, "DISABLE_ECOFLOW_AC", "2030-01-01T00:02:00.000Z")
        }
        repo.retryNow()
        runCurrent()

        assertEquals(48.0, repo.state.value.snapshot?.batteryPercentage)
        assertEquals(false, repo.state.value.snapshot?.acOutputEnabled)
        assertEquals(ConnectionStatus.POLLING, repo.state.value.status)

        repo.stop()
    }

    @Test
    fun polling_em_voo_pula_ticks_e_epoch_descarta_resposta_antiga() = runTest {
        val clock = FakeClock()
        val store = FakeTokenStore()
        val session = sessionWithFreshAccess(store, clock)
        val gate = CompletableDeferred<Unit>()
        var callNumber = 0
        val api = FakeTelemetryApi().apply {
            handler = {
                callNumber++
                if (callNumber == 1) {
                    gate.await()
                    // Resposta antiga do voo 1, com timestamp ate MAIS novo:
                    // so o epoch pode descartar (frescor aceitaria).
                    dashboardResponse(11.0, 10.0, 10.0, "ENABLE_ECOFLOW_AC", "2030-01-01T00:05:00.000Z")
                } else {
                    dashboardResponse(22.0, 20.0, 20.0, "ENABLE_ECOFLOW_AC", "2030-01-01T00:01:00.000Z")
                }
            }
        }
        val sse = FakeTelemetrySseClient()
        val repo = newRepository(this, api, sse, store, clock, session)

        repo.start()
        runCurrent()
        assertEquals(1, api.dashboardCalls.get())

        // Ticks durante o voo sao pulados (guarda de voo).
        advanceTimeBy(15_000)
        runCurrent()
        assertEquals(1, api.dashboardCalls.get())

        // Retry invalida o epoch do voo 1; a nova carga vence.
        repo.retryNow()
        runCurrent()
        assertEquals(2, api.dashboardCalls.get())
        assertEquals(22.0, repo.state.value.snapshot?.batteryPercentage)

        gate.complete(Unit)
        runCurrent()
        assertEquals(22.0, repo.state.value.snapshot?.batteryPercentage)

        repo.stop()
    }

    @Test
    fun polling_401_limpa_sessao_e_para() = runTest {
        val clock = FakeClock()
        val store = FakeTokenStore()
        val session = sessionWithFreshAccess(store, clock)
        val api = FakeTelemetryApi().apply {
            handler = {
                throw HttpException(
                    RetrofitResponse.error<DashboardStatusResponseDto>(
                        401,
                        "{\"success\":false}".toResponseBody("application/json".toMediaType())
                    )
                )
            }
        }
        val sse = FakeTelemetrySseClient()
        val repo = newRepository(this, api, sse, store, clock, session)

        repo.start()
        runCurrent()

        assertTrue(store.cleared)
        assertEquals(SessionState.Unauthenticated, session.state.value)
        assertEquals(ConnectionStatus.OFFLINE, repo.state.value.status)
    }

    @Test
    fun polling_offline_mantem_snapshot_com_status_offline() = runTest {
        val clock = FakeClock()
        val store = FakeTokenStore()
        val session = sessionWithFreshAccess(store, clock)
        var fail = false
        val api = FakeTelemetryApi().apply {
            handler = {
                if (fail) throw IOException("sem rede")
                dashboardResponse(70.0, 500.0, 200.0, "ENABLE_ECOFLOW_AC", "2030-01-01T00:00:00.000Z")
            }
        }
        val sse = FakeTelemetrySseClient()
        val repo = newRepository(this, api, sse, store, clock, session)

        repo.start()
        runCurrent()
        assertEquals(70.0, repo.state.value.snapshot?.batteryPercentage)

        fail = true
        repo.retryNow()
        runCurrent()

        assertEquals(ConnectionStatus.OFFLINE, repo.state.value.status)
        assertEquals(70.0, repo.state.value.snapshot?.batteryPercentage)
        assertTrue(repo.state.value.lastError != null)

        repo.stop()
    }

    @Test
    fun backoff_apos_401_limita_chamadas_de_refresh_e_para_no_teto() = runTest {
        // M1-B3: refresh transient apos 401 nao reabre na hora; o reconectar
        // passa pelo backoff e para apos 5 falhas consecutivas (OFFLINE).
        val clock = FakeClock()
        val store = FakeTokenStore()
        val authApi = FakeAuthApi().apply {
            refreshHandler = { throw IOException("sem rede") }
        }
        val session = sessionWithFreshAccess(store, clock, authApi)
        val api = FakeTelemetryApi().apply {
            handler = { throw IOException("sem rede") }
        }
        val sse = FakeTelemetrySseClient()
        val repo = newRepository(this, api, sse, store, clock, session)

        repo.start()
        runCurrent()
        assertEquals(1, sse.connectCalls.get())

        sse.fail(TelemetrySseException(httpCode = 401))
        runCurrent()

        // Refresh forcado falhou transient: NENHUMA reconexao imediata.
        assertEquals(1, sse.connectCalls.get())
        val refreshAfterFirst401 = authApi.refreshCalls.get()
        assertTrue(refreshAfterFirst401 >= 2)

        advanceTimeBy(3_000)
        runCurrent()
        // Apos o backoff (~2s+jitter), reconectou exatamente uma vez.
        assertEquals(2, sse.connectCalls.get())

        repeat(5) {
            sse.fail(TelemetrySseException(httpCode = 401))
            runCurrent()
            advanceTimeBy(20_000)
            runCurrent()
        }

        val refreshAtCap = authApi.refreshCalls.get()
        val connectAtCap = sse.connectCalls.get()
        advanceTimeBy(60_000)
        runCurrent()

        // Teto atingido: tempo passando nao emite refresh nem conexao novos.
        assertEquals(refreshAtCap, authApi.refreshCalls.get())
        assertEquals(connectAtCap, sse.connectCalls.get())
        assertEquals(ConnectionStatus.OFFLINE, repo.state.value.status)

        repo.stop()
    }

    @Test
    fun polling_429_respeita_retry_after_sem_emitir_requests() = runTest {
        val clock = FakeClock()
        val store = FakeTokenStore()
        val session = sessionWithFreshAccess(store, clock)
        val api = FakeTelemetryApi().apply {
            handler = { throw rateLimitedHttp() }
        }
        val sse = FakeTelemetrySseClient()
        val repo = newRepository(this, api, sse, store, clock, session)

        repo.start()
        runCurrent()
        assertEquals(1, api.dashboardCalls.get())

        // Dentro da janela de 30s do Retry-After, os ticks nao emitem request.
        clock.advanceMs(10_000)
        advanceTimeBy(10_000)
        runCurrent()
        assertEquals(1, api.dashboardCalls.get())

        // Apos a janela, o proximo tick volta a chamar.
        clock.advanceMs(21_000)
        advanceTimeBy(5_000)
        runCurrent()
        assertEquals(2, api.dashboardCalls.get())

        repo.stop()
    }

    private fun rateLimitedHttp(): HttpException {
        val body = "{\"success\":false,\"message\":\"Muitas tentativas.\"}"
        val raw = okhttp3.Response.Builder()
            .request(okhttp3.Request.Builder().url("http://127.0.0.1/api/dashboard-status").build())
            .protocol(okhttp3.Protocol.HTTP_1_1)
            .code(429)
            .message("Too Many Requests")
            .header("Retry-After", "30")
            .body(body.toResponseBody("application/json".toMediaType()))
            .build()
        return HttpException(
            RetrofitResponse.error<DashboardStatusResponseDto>(
                body.toResponseBody("application/json".toMediaType()),
                raw
            )
        )
    }
}

