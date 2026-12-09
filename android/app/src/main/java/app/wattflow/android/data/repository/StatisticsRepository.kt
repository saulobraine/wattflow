package app.wattflow.android.data.repository

import app.wattflow.android.core.network.AppError
import app.wattflow.android.core.network.toAppError
import app.wattflow.android.data.remote.api.StatisticsApi
import app.wattflow.android.data.remote.dto.FinancialSavingsDto
import app.wattflow.android.data.remote.dto.HistoryResponseDto
import app.wattflow.android.data.remote.dto.PaybackDataDto
import java.io.IOException
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext

/**
 * Leitura M4 com cache em memoria da ultima carga boa por range: offline
 * (ou 429/5xx) devolve o snapshot como STALE explicito — nunca finge dado
 * novo nem enfileira escrita (esta tela nao escreve nada).
 *
 * A serie (history) e obrigatoria; financeiros/payback degradam para null
 * ("indisponivel") sem derrubar a tela — exceto 401, que sempre propaga
 * para a limpeza de sessao.
 */
@Singleton
class StatisticsRepository @Inject constructor(
    private val api: StatisticsApi
) {

    data class Snapshot(
        val range: String,
        val history: HistoryResponseDto,
        val financials: FinancialSavingsDto?,
        val payback: PaybackDataDto?
    )

    sealed interface LoadOutcome {
        data class Fresh(val snapshot: Snapshot) : LoadOutcome
        data class Stale(val snapshot: Snapshot, val error: AppError) : LoadOutcome
        data class Failure(val error: AppError) : LoadOutcome
    }

    private val cacheLock = Any()
    private val cache = mutableMapOf<String, Snapshot>()

    fun cached(range: String): Snapshot? = synchronized(cacheLock) { cache[range] }

    suspend fun load(range: String): LoadOutcome {
        val snapshot = try {
            coroutineScope {
                val historyAsync = async { api.getHistory(range) }
                val statsAsync = async { runCatching { api.getStatistics() } }
                val paybackAsync = async { runCatching { api.getPayback() } }
                val history = historyAsync.await()
                val stats = statsAsync.await()
                val payback = paybackAsync.await()
                rethrowUnauthorized(stats.exceptionOrNull())
                rethrowUnauthorized(payback.exceptionOrNull())
                Snapshot(
                    range = range,
                    history = history,
                    financials = stats.getOrNull()
                        ?.takeIf { it.success }
                        ?.data
                        ?.financialSavings,
                    payback = payback.getOrNull()
                        ?.takeIf { it.success }
                        ?.data
                )
            }
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            val appError = error.toAppError()
            val lastGood = cached(range)
            return if (lastGood != null) {
                LoadOutcome.Stale(lastGood, appError)
            } else {
                LoadOutcome.Failure(appError)
            }
        }
        synchronized(cacheLock) { cache[range] = snapshot }
        return LoadOutcome.Fresh(snapshot)
    }

    private fun rethrowUnauthorized(error: Throwable?) {
        if (error != null && error.toAppError() is AppError.Unauthorized) {
            throw error
        }
    }

    /**
     * Bytes crus do CSV (BOM do servidor preservado ate o arquivo compartilhado).
     * F6P: a leitura COMPLETA do corpo (use + bytes) fica dentro do escopo do
     * helper — chamada e consumo nao podem se separar.
     */
    suspend fun fetchCsv(range: String): ByteArray =
        readExportOnceWithTerminalRetry { api.exportCsv(range).use { it.bytes() } }

    /** HTML do relatorio (format=pdf entrega HTML — decisao N23). */
    suspend fun fetchReportHtml(period: String): String =
        readExportOnceWithTerminalRetry { api.exportReportHtml(period).use { it.string() } }

    /**
     * Dispatcher do fetch+leitura de export. F6S: o consumo do corpo
     * @Streaming (bytes/string) e IO BLOQUEANTE de socket — retomado na
     * thread do viewModelScope (Main) ele lanca NetworkOnMainThreadException
     * (provado no logcat do F6R em 6/6 toques falhos; sucessos intermitentes
     * eram leituras ja bufferizadas, sem syscall). Todo o bloco do helper —
     * chamada, consumo completo e retentativa — roda confinado aqui.
     */
    private val exportDispatcher: CoroutineDispatcher = Dispatchers.IO

    /**
     * F6M/F6S: UMA retentativa terminal, somente em IOException de transporte
     * (HTTP/negocio, incl. 401 terminal, e cancelamento propagam de imediato;
     * no maximo 2 chamadas, sem loop), com o bloco inteiro em IO para a
     * leitura bloqueante nunca tocar a thread Main.
     */
    private suspend fun <T> readExportOnceWithTerminalRetry(block: suspend () -> T): T =
        withContext(exportDispatcher) {
            try {
                return@withContext block()
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: IOException) {
                return@withContext block()
            }
        }
}
