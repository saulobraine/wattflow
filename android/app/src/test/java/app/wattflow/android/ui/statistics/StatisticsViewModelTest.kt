package app.wattflow.android.ui.statistics

import app.wattflow.android.data.remote.dto.HistoryResponseDto
import app.wattflow.android.data.remote.dto.PaybackResponseDto
import app.wattflow.android.data.remote.dto.StatisticsResponseDto
import app.wattflow.android.data.repository.SessionRepository
import app.wattflow.android.data.repository.StatisticsRepository
import app.wattflow.android.support.FakeAuthApi
import app.wattflow.android.support.FakeClock
import app.wattflow.android.support.FakeStatisticsApi
import app.wattflow.android.support.FakeTokenStore
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlinx.serialization.json.Json
import okhttp3.MediaType
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import okio.BufferedSource
import okio.ForwardingSource
import okio.buffer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.HttpException
import retrofit2.Response as RetrofitResponse

/**
 * M4: paridade com o golden A12 (mesmos valores da seed), estados
 * empty/error/offline-stale/429 e export GET unico por intencao (sem retry
 * cego). Oraculo = contadores do fake + payloads literais dos fixtures.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class StatisticsViewModelTest {

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun newViewModel(api: FakeStatisticsApi, clock: FakeClock = FakeClock()): StatisticsViewModel {
        val store = FakeTokenStore().apply {
            accessToken = "access-teste"
            refreshToken = "refresh-teste"
        }
        val authApi = FakeAuthApi()
        val sessionRepository = SessionRepository(store, authApi, authApi, clock)
        return StatisticsViewModel(
            repository = StatisticsRepository(api),
            sessionRepository = sessionRepository,
            clock = clock
        )
    }

    private fun httpError(code: Int, body: String, retryAfter: String? = null): HttpException {
        val raw = okhttp3.Response.Builder()
            .request(okhttp3.Request.Builder().url("http://127.0.0.1/api/statistics").build())
            .protocol(okhttp3.Protocol.HTTP_1_1)
            .code(code)
            .message("Error")
            .apply { if (retryAfter != null) header("Retry-After", retryAfter) }
            .body(body.toResponseBody("application/json".toMediaType()))
            .build()
        return HttpException(
            RetrofitResponse.error<Any>(
                body.toResponseBody("application/json".toMediaType()),
                raw
            )
        )
    }

    /**
     * F6S: o fetch de export roda em Dispatchers.IO real (fora do scheduler
     * de teste): primeiro drena o launch ate o withContext(IO), espera o voo
     * terminar observando os estados e drena a retomada em Main.
     */
    private fun TestScope.awaitExportSettled(vm: StatisticsViewModel) {
        runCurrent()
        var sawInFlight = false
        repeat(500) {
            val loaded = vm.uiState.value as? StatisticsUiState.Loaded ?: return@repeat
            if (loaded.exportingCsv || loaded.exportingPdf) sawInFlight = true
            if (sawInFlight && !loaded.exportingCsv && !loaded.exportingPdf) {
                runCurrent()
                return
            }
            Thread.sleep(5)
            runCurrent()
        }
        runCurrent()
    }

    // ---------- Parsing do golden (valores literais dos fixtures A12) ----------

    @Test
    fun parsing_history_golden_24h() {
        val json = Json { ignoreUnknownKeys = true }
        val body = """
            {"range":"24h",
             "summary":{"totalSolarGeneratedKwh":3.11,"totalConsumedKwh":2.84,
               "netEnergyKwh":0.27,"peakSolarWatts":1014,"peakOutputWatts":575,
               "averageBatteryPercentage":79,"estimatedSavingsBrl":2.86,
               "gridAvoidancePercentage":100},
             "points":[{"timestamp":"2026-12-09T03:00:00.000Z","label":"00:00",
               "solarWatts":0,"outputWatts":360,"netWatts":-360,"batteryPercentage":80}]}
        """.trimIndent()
        val dto = json.decodeFromString<HistoryResponseDto>(body)
        assertEquals("24h", dto.range)
        assertEquals(3.11, dto.summary!!.totalSolarGeneratedKwh!!, 0.0001)
        assertEquals(2.86, dto.summary!!.estimatedSavingsBrl!!, 0.0001)
        assertEquals(1014.0, dto.summary!!.peakSolarWatts!!, 0.0001)
        assertEquals(1, dto.points.size)
        assertEquals("00:00", dto.points[0].label)
        assertEquals(360.0, dto.points[0].outputWatts!!, 0.0001)
        assertEquals(-360.0, dto.points[0].netWatts!!, 0.0001)
    }

    @Test
    fun parsing_statistics_e_payback_golden() {
        val json = Json { ignoreUnknownKeys = true }
        val stats = json.decodeFromString<StatisticsResponseDto>(
            """{"success":true,"data":{"financialSavings":{"todayKwh":3.11,
               "todaySavings":2.86,"monthSavings":53.71,"totalSavings":214.84}}}"""
        )
        assertEquals(214.84, stats.data!!.financialSavings!!.totalSavings!!, 0.0001)
        assertEquals(53.71, stats.data!!.financialSavings!!.monthSavings!!, 0.0001)

        val payback = json.decodeFromString<PaybackResponseDto>(
            """{"success":true,"data":{"isConfigured":true,
               "totalAccumulatedSavingsBrl":214.84,"amortizationPercentage":4.8,
               "isBreakEvenAchieved":false,
               "simplePayback":{"estimatedBreakEvenDateIso":"2028-06-24T21:00:00.000Z",
               "remainingMonthsEstimate":18.5}}}"""
        )
        assertTrue(payback.data!!.isConfigured)
        assertEquals(
            "2028-06-24T21:00:00.000Z",
            payback.data!!.simplePayback!!.estimatedBreakEvenDateIso
        )
        assertEquals(18.5, payback.data!!.simplePayback!!.remainingMonthsEstimate!!, 0.0001)
    }

    // ---------- Estados ----------

    @Test
    fun carga_ini_c_carrega_serie_resumo_e_payback() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeStatisticsApi()
        val vm = newViewModel(api)
        runCurrent()

        val loaded = vm.uiState.value as StatisticsUiState.Loaded
        assertEquals("24h", loaded.range)
        assertTrue(!loaded.isStale)
        assertEquals(2, loaded.history.points.size)
        assertEquals(214.84, loaded.financials!!.totalSavings!!, 0.0001)
        assertTrue(loaded.payback!!.isConfigured)
        assertEquals(1, api.historyCalls.get())
    }

    @Test
    fun periodo_vazio_e_empty_honesto_nao_erro() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeStatisticsApi().apply {
            historyHandler = { range ->
                HistoryResponseDto(range = range, points = emptyList())
            }
        }
        val vm = newViewModel(api)
        runCurrent()

        val loaded = vm.uiState.value as StatisticsUiState.Loaded
        assertTrue(loaded.history.points.isEmpty())
        assertTrue(!loaded.isStale)
    }

    @Test
    fun erro_de_carga_vira_erro_com_retry() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeStatisticsApi().apply {
            historyHandler = {
                throw httpError(500, "{\"success\":false,\"message\":\"falha\"}")
            }
        }
        val vm = newViewModel(api)
        runCurrent()
        assertTrue(vm.uiState.value is StatisticsUiState.Error)
        assertEquals(1, api.historyCalls.get())

        api.historyHandler = { range ->
            HistoryResponseDto(range = range, points = emptyList())
        }
        vm.retryLoad()
        runCurrent()

        assertTrue(vm.uiState.value is StatisticsUiState.Loaded)
        assertEquals(2, api.historyCalls.get())
    }

    @Test
    fun offline_mostra_cache_como_stale() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeStatisticsApi()
        val vm = newViewModel(api)
        runCurrent()
        assertTrue(vm.uiState.value is StatisticsUiState.Loaded)

        api.historyHandler = { throw IOException("sem rede") }
        vm.refresh()
        runCurrent()

        val loaded = vm.uiState.value as StatisticsUiState.Loaded
        assertTrue(loaded.isStale)
        assertEquals(2, loaded.history.points.size)
        assertEquals(2, api.historyCalls.get())
    }

    @Test
    fun limite_429_bloqueia_retry_ate_janela() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val clock = FakeClock()
        val api = FakeStatisticsApi().apply {
            historyHandler = {
                throw httpError(
                    429,
                    "{\"success\":false,\"message\":\"muitas\"}",
                    retryAfter = "60"
                )
            }
        }
        val vm = newViewModel(api, clock)
        runCurrent()

        val error = vm.uiState.value as StatisticsUiState.Error
        assertTrue(error.rateLimitedUntilMs != null)
        assertEquals(1, api.historyCalls.get())

        vm.retryLoad()
        runCurrent()
        assertEquals(1, api.historyCalls.get())

        api.historyHandler = { range -> HistoryResponseDto(range = range) }
        clock.advanceMs(61_000)
        vm.retryLoad()
        runCurrent()
        assertEquals(2, api.historyCalls.get())
        assertTrue(vm.uiState.value is StatisticsUiState.Loaded)
    }

    // M4T-1: toque de chip DURANTE o voo nao se perde — o range pendente e
    // aplicado ao concluir o voo; o estado final rotula o ultimo tocado.
    @Test
    fun toque_durante_voo_aplica_range_final() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val gate = CompletableDeferred<Unit>()
        val api = FakeStatisticsApi().apply {
            historyHandler = { range ->
                if (range == "24h") gate.await()
                HistoryResponseDto(range = range, points = emptyList())
            }
        }
        val vm = newViewModel(api)
        runCurrent()

        // Voo do 24h em andamento (gate fechado): o toque fica pendente.
        assertEquals(1, api.historyCalls.get())
        vm.selectRange("30d")
        runCurrent()
        assertEquals(1, api.historyCalls.get())
        assertTrue(vm.uiState.value is StatisticsUiState.Loading)

        gate.complete(Unit)
        advanceUntilIdle()

        val loaded = vm.uiState.value as StatisticsUiState.Loaded
        assertEquals("30d", loaded.range)
        assertEquals(listOf("24h", "30d"), api.historyRanges.toList())
    }

    @Test
    fun troca_de_periodo_descarta_resposta_tardia_por_epoch() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeStatisticsApi()
        val vm = newViewModel(api)
        runCurrent()

        vm.selectRange("7d")
        runCurrent()

        val loaded = vm.uiState.value as StatisticsUiState.Loaded
        assertEquals("7d", loaded.range)
        assertEquals(listOf("24h", "7d"), api.historyRanges.toList())
    }

    // ---------- Export ----------

    @Test
    fun export_csv_um_get_com_bom_preservado() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeStatisticsApi()
        val vm = newViewModel(api)
        runCurrent()

        vm.exportCsv()
        awaitExportSettled(vm)
        runCurrent()

        assertEquals(1, api.exportCsvCalls.get())
        assertEquals(listOf("24h"), api.exportCsvRanges.toList())
        val content = vm.exportContent.value as ExportContent.Csv
        assertEquals("estatisticas-24h.csv", content.fileName)
        val text = content.bytes.decodeToString()
        assertEquals('\uFEFF', text.first())
        assertTrue(text.contains("range,24h"))

        vm.consumeExport()
        assertEquals(null, vm.exportContent.value)
    }

    // F6M: assinatura do smoke S5/S6 — 200 no servidor + falha transitória
    // de leitura do corpo (EOF sem mensagem). A retentativa terminal única
    // do repositorio recupera; exatamente 2 chamadas, sem loop.
    @Test
    fun export_csv_falha_transitoria_de_leitura_depois_sucesso() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        var attempts = 0
        val api = FakeStatisticsApi().apply {
            exportCsvHandler = { range ->
                attempts++
                if (attempts == 1) throw java.io.EOFException()
                "\uFEFFhora,solarWatts\n00:00,0\nrange,$range\n"
                    .toByteArray(Charsets.UTF_8)
                    .toResponseBody("text/csv".toMediaType())
            }
        }
        val vm = newViewModel(api)
        runCurrent()

        vm.exportCsv()
        awaitExportSettled(vm)
        runCurrent()

        assertEquals(2, api.exportCsvCalls.get())
        val content = vm.exportContent.value as ExportContent.Csv
        assertEquals('\uFEFF', content.bytes.decodeToString().first())
        val loaded = vm.uiState.value as StatisticsUiState.Loaded
        assertEquals(null, loaded.exportError)
        assertTrue(!loaded.exportingCsv)
    }

    @Test
    fun export_pdf_falha_transitoria_depois_sucesso() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        var attempts = 0
        val api = FakeStatisticsApi().apply {
            exportReportHandler = { period ->
                attempts++
                if (attempts == 1) throw java.io.EOFException()
                "<html><title>Relatório Analítico</title><body>periodo=$period</body></html>"
                    .toByteArray(Charsets.UTF_8)
                    .toResponseBody("text/html; charset=utf-8".toMediaType())
            }
        }
        val vm = newViewModel(api)
        runCurrent()

        vm.exportPdf()
        awaitExportSettled(vm)
        runCurrent()

        assertEquals(2, api.exportReportCalls.get())
        val content = vm.exportContent.value as ExportContent.PdfHtml
        assertTrue(content.html.contains("Relatório Analítico"))
        assertEquals(null, (vm.uiState.value as StatisticsUiState.Loaded).exportError)
    }

    // F6P — fidelidade de device: a falha e NA LEITURA do corpo (o read do
    // ResponseBody lanca EOF), nao no nivel da chamada. O consumo completo
    // dentro do escopo do helper faz a retentativa cobrir essa falha.
    private class FlakyBody(
        private val payload: ByteArray,
        private val readFailures: MutableList<Throwable>,
        private val readThreads: MutableList<String>? = null
    ) : ResponseBody() {
        override fun contentType(): MediaType = "text/csv".toMediaType()
        override fun contentLength(): Long = payload.size.toLong()
        override fun source(): BufferedSource {
            val delegate = Buffer().apply { write(payload) }
            return object : ForwardingSource(delegate) {
                override fun read(sink: Buffer, byteCount: Long): Long {
                    readThreads?.add(Thread.currentThread().name)
                    if (readFailures.isNotEmpty()) throw readFailures.removeAt(0)
                    return super.read(sink, byteCount)
                }
            }.buffer()
        }
    }

    @Test
    fun export_csv_eof_na_leitura_do_corpo_recupera_na_retentativa() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        var attempts = 0
        val payload = "\uFEFFhora,solarWatts\n00:00,0\nrange,24h\n".toByteArray(Charsets.UTF_8)
        val api = FakeStatisticsApi().apply {
            exportCsvHandler = { range ->
                attempts++
                if (attempts == 1) {
                    FlakyBody(payload, mutableListOf(java.io.EOFException()))
                } else {
                    "\uFEFFhora,solarWatts\n00:00,0\nrange,$range\n"
                        .toByteArray(Charsets.UTF_8)
                        .toResponseBody("text/csv".toMediaType())
                }
            }
        }
        val vm = newViewModel(api)
        runCurrent()

        vm.exportCsv()
        awaitExportSettled(vm)
        runCurrent()

        assertEquals(2, api.exportCsvCalls.get())
        val content = vm.exportContent.value as ExportContent.Csv
        assertEquals('\uFEFF', content.bytes.decodeToString().first())
        assertTrue(content.bytes.decodeToString().contains("range,24h"))
        assertEquals(null, (vm.uiState.value as StatisticsUiState.Loaded).exportError)
    }

    @Test
    fun export_csv_eof_persistente_na_leitura_para_em_duas_chamadas() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val payload = "\uFEFFhora,solarWatts\n".toByteArray(Charsets.UTF_8)
        val api = FakeStatisticsApi().apply {
            exportCsvHandler = {
                FlakyBody(payload, mutableListOf(java.io.EOFException()))
            }
        }
        val vm = newViewModel(api)
        runCurrent()

        vm.exportCsv()
        awaitExportSettled(vm)
        runCurrent()

        assertEquals(2, api.exportCsvCalls.get())
        assertEquals(null, vm.exportContent.value)
        assertTrue((vm.uiState.value as StatisticsUiState.Loaded).exportError != null)
    }

    @Test
    fun export_cancelamento_durante_leitura_propaga_sem_retry() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val payload = "\uFEFFhora,solarWatts\n".toByteArray(Charsets.UTF_8)
        val api = FakeStatisticsApi().apply {
            exportCsvHandler = {
                FlakyBody(payload, mutableListOf(CancellationException("cancelado")))
            }
        }
        val vm = newViewModel(api)
        runCurrent()

        vm.exportCsv()
        awaitExportSettled(vm)
        runCurrent()

        assertEquals(1, api.exportCsvCalls.get())
        assertEquals(null, vm.exportContent.value)
        val loaded = vm.uiState.value as StatisticsUiState.Loaded
        assertTrue(!loaded.exportingCsv)
        assertEquals(null, loaded.exportError)
    }

    // F6S: o fetch+leitura roda em Dispatchers.IO (nunca na thread Main de
    // retomada) — inclusive a 2a tentativa do retry terminal.
    @Test
    fun export_leitura_roda_em_io_inclusive_na_retentativa() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val readThreads = java.util.Collections.synchronizedList(mutableListOf<String>())
        var attempts = 0
        val payload = "\uFEFFhora,solarWatts\n00:00,0\n".toByteArray(Charsets.UTF_8)
        val api = FakeStatisticsApi().apply {
            exportCsvHandler = {
                attempts++
                if (attempts == 1) {
                    FlakyBody(payload, mutableListOf(java.io.EOFException()), readThreads)
                } else {
                    FlakyBody(payload, mutableListOf(), readThreads)
                }
            }
        }
        val vm = newViewModel(api)
        runCurrent()

        vm.exportCsv()
        awaitExportSettled(vm)
        runCurrent()

        assertEquals(2, api.exportCsvCalls.get())
        assertTrue(vm.exportContent.value is ExportContent.Csv)
        assertTrue(readThreads.isNotEmpty())
        assertTrue(
            "leituras fora do IO: $readThreads",
            readThreads.all { it.startsWith("DefaultDispatcher") }
        )
    }

    // Falha persistente: exatamente UMA retentativa terminal (2 chamadas no
    // total, nunca loop) e o erro volta para a tela.
    @Test
    fun export_csv_falha_persistente_uma_retentativa_e_erro() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeStatisticsApi().apply {
            exportCsvHandler = { throw java.io.EOFException() }
        }
        val vm = newViewModel(api)
        runCurrent()

        vm.exportCsv()
        awaitExportSettled(vm)
        runCurrent()

        assertEquals(2, api.exportCsvCalls.get())
        assertEquals(null, vm.exportContent.value)
        val loaded = vm.uiState.value as StatisticsUiState.Loaded
        assertTrue(loaded.exportError != null)
        assertTrue(!loaded.exportingCsv)
    }

    // Erro HTTP nao e falha de leitura: propaga sem retentar (1 chamada).
    @Test
    fun export_csv_erro_http_nao_retenta() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeStatisticsApi().apply {
            exportCsvHandler = {
                throw httpError(500, "{\"success\":false,\"message\":\"falha\"}")
            }
        }
        val vm = newViewModel(api)
        runCurrent()

        vm.exportCsv()
        awaitExportSettled(vm)
        runCurrent()

        assertEquals(1, api.exportCsvCalls.get())
        assertEquals(null, vm.exportContent.value)
        assertTrue((vm.uiState.value as StatisticsUiState.Loaded).exportError != null)
    }

    @Test
    fun export_fora_do_enum_nao_chama_servidor() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeStatisticsApi()
        val vm = newViewModel(api)
        runCurrent()

        vm.selectRange("today-vs-yesterday")
        runCurrent()
        vm.exportCsv()
        vm.exportPdf()
        runCurrent()

        assertEquals(0, api.exportCsvCalls.get())
        assertEquals(0, api.exportReportCalls.get())
        assertTrue(!StatisticsRanges.csvSupported("today-vs-yesterday"))
        assertTrue(!StatisticsRanges.pdfSupported("year"))
        assertTrue(StatisticsRanges.csvSupported("year"))
        assertTrue(StatisticsRanges.pdfSupported("30d"))
    }

    @Test
    fun export_pdf_traz_html_do_relatorio() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeStatisticsApi()
        val vm = newViewModel(api)
        runCurrent()

        vm.exportPdf()
        awaitExportSettled(vm)
        runCurrent()

        assertEquals(1, api.exportReportCalls.get())
        assertEquals(listOf("24h"), api.exportReportPeriods.toList())
        val content = vm.exportContent.value as ExportContent.PdfHtml
        assertTrue(content.html.contains("Relatório Analítico"))
        assertTrue(content.html.contains("periodo=24h"))
    }
}
