package app.wattflow.android.ui.statistics

import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.wattflow.android.core.network.AppError
import app.wattflow.android.core.network.toAppError
import app.wattflow.android.core.time.WattFlowClock
import app.wattflow.android.data.remote.dto.FinancialSavingsDto
import app.wattflow.android.data.remote.dto.HistoryResponseDto
import app.wattflow.android.data.remote.dto.PaybackDataDto
import app.wattflow.android.data.repository.SessionRepository
import app.wattflow.android.data.repository.SessionState
import app.wattflow.android.data.repository.StatisticsRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import javax.inject.Inject
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * Ranges que o backend suporta de verdade (impl-m4-backend §3/§7, N21):
 * history aceita os cinco; o CSV de statistics/export aceita 24h/7d/30d/year;
 * o relatorio (reports/export) aceita period=24h/7d/30d/month/custom.
 * Nunca inventar janela: export fora do enum e bloqueado aqui e na tela.
 */
object StatisticsRanges {
    const val DAY = "24h"
    const val WEEK = "7d"
    const val MONTH = "30d"
    const val YEAR = "year"
    const val TODAY_VS_YESTERDAY = "today-vs-yesterday"

    val all: List<String> = listOf(DAY, WEEK, MONTH, YEAR, TODAY_VS_YESTERDAY)

    fun label(range: String): String = when (range) {
        DAY -> "24 horas"
        WEEK -> "7 dias"
        MONTH -> "30 dias"
        YEAR -> "Ano"
        TODAY_VS_YESTERDAY -> "Hoje × ontem"
        else -> range
    }

    fun csvSupported(range: String): Boolean = range in setOf(DAY, WEEK, MONTH, YEAR)

    fun pdfSupported(range: String): Boolean = range in setOf(DAY, WEEK, MONTH)
}

sealed interface StatisticsUiState {
    data object Loading : StatisticsUiState

    data class Error(
        val message: String,
        val rateLimitedUntilMs: Long? = null
    ) : StatisticsUiState

    data class Loaded(
        val range: String,
        val history: HistoryResponseDto,
        val financials: FinancialSavingsDto?,
        val payback: PaybackDataDto?,
        val isStale: Boolean = false,
        val rateLimitedUntilMs: Long? = null,
        val isRefreshing: Boolean = false,
        val exportingCsv: Boolean = false,
        val exportingPdf: Boolean = false,
        val exportError: String? = null
    ) : StatisticsUiState
}

private const val EXPORT_LOG_TAG = "WattFlowStats"

/** Conteudo pronto para a tela compartilhar/imprimir (consumo unico). */
sealed interface ExportContent {
    class Csv(val bytes: ByteArray, val fileName: String) : ExportContent
    data class PdfHtml(val html: String) : ExportContent
}

/**
 * Estatisticas do M4: uma requisicao explicita por range (sem polling),
 * resposta tardia descartada por epoch, 429 com Retry-After sem loop,
 * offline mostrando o cache em memoria como stale honesto. Os numeros sao
 * os do servidor — payback exibido como calculado, nunca recalculado.
 */
@HiltViewModel
class StatisticsViewModel @Inject constructor(
    private val repository: StatisticsRepository,
    private val sessionRepository: SessionRepository,
    private val clock: WattFlowClock
) : ViewModel() {

    val sessionState: StateFlow<SessionState> = sessionRepository.state

    private val _uiState = MutableStateFlow<StatisticsUiState>(StatisticsUiState.Loading)
    val uiState: StateFlow<StatisticsUiState> = _uiState.asStateFlow()

    private val _exportContent = MutableStateFlow<ExportContent?>(null)
    val exportContent: StateFlow<ExportContent?> = _exportContent.asStateFlow()

    private val loadInFlight = AtomicBoolean(false)
    private val exportInFlight = AtomicBoolean(false)
    private val loadEpoch = AtomicLong(0)

    @Volatile
    private var rateLimitedUntilMs: Long? = null

    private var currentRange: String = StatisticsRanges.DAY

    /**
     * M4T-1: toque de chip durante um voo nao se perde — o range pedido e
     * enfileirado aqui e aplicado ao concluir o voo (comparecendo no titulo
     * do proximo load). Cancelar+relancar foi descartado: exigiria plumbing
     * de Job e mudaria a semantica de cancelamento do repositorio; a fila de
     * um pendente e a menor mudanca segura sobre a serializacao CAS atual.
     */
    @Volatile
    private var pendingRange: String? = null

    init {
        load(StatisticsRanges.DAY)
    }

    fun selectRange(range: String) {
        if (range == currentRange && _uiState.value is StatisticsUiState.Loaded) {
            load(range)
            return
        }
        currentRange = range
        load(range)
    }

    fun retryLoad() {
        load(currentRange)
    }

    /** Recarrega mantendo o dado visivel (isRefreshing) quando ja ha tela cheia. */
    fun refresh() {
        load(currentRange, keepVisible = true)
    }

    fun rateLimitRemainingMs(): Long? {
        val until = rateLimitedUntilMs ?: return null
        val remaining = until - clock.nowMs()
        return if (remaining > 0) remaining else null
    }

    private fun load(range: String, keepVisible: Boolean = false) {
        if (rateLimitRemainingMs() != null) return
        if (!loadInFlight.compareAndSet(false, true)) {
            // Voo em andamento: enfileira o pedido em vez de descarta-lo (M4T-1).
            pendingRange = range
            return
        }
        val myEpoch = loadEpoch.incrementAndGet()
        val previous = _uiState.value as? StatisticsUiState.Loaded
        if (!(keepVisible && previous != null && previous.range == range)) {
            _uiState.value = StatisticsUiState.Loading
        } else {
            _uiState.update {
                (it as? StatisticsUiState.Loaded)?.copy(isRefreshing = true) ?: it
            }
        }
        viewModelScope.launch {
            try {
                when (val outcome = repository.load(range)) {
                    is StatisticsRepository.LoadOutcome.Fresh -> {
                        if (loadEpoch.get() != myEpoch) return@launch
                        rateLimitedUntilMs = null
                        _uiState.value = StatisticsUiState.Loaded(
                            range = range,
                            history = outcome.snapshot.history,
                            financials = outcome.snapshot.financials,
                            payback = outcome.snapshot.payback
                        )
                    }
                    is StatisticsRepository.LoadOutcome.Stale -> {
                        if (loadEpoch.get() != myEpoch) return@launch
                        val until = applyErrorSideEffects(outcome.error)
                        _uiState.value = StatisticsUiState.Loaded(
                            range = range,
                            history = outcome.snapshot.history,
                            financials = outcome.snapshot.financials,
                            payback = outcome.snapshot.payback,
                            isStale = true,
                            rateLimitedUntilMs = until
                        )
                    }
                    is StatisticsRepository.LoadOutcome.Failure -> {
                        if (loadEpoch.get() != myEpoch) return@launch
                        val until = applyErrorSideEffects(outcome.error)
                        _uiState.value = StatisticsUiState.Error(
                            message = outcome.error.message
                                ?: "Não foi possível carregar as estatísticas.",
                            rateLimitedUntilMs = until
                        )
                    }
                }
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                if (loadEpoch.get() != myEpoch) return@launch
                val until = applyErrorSideEffects(error)
                _uiState.value = StatisticsUiState.Error(
                    message = error.message ?: "Não foi possível carregar as estatísticas.",
                    rateLimitedUntilMs = until
                )
            } finally {
                loadInFlight.set(false)
                // M4T-1: aplica o toque enfileirado durante o voo (se divergir).
                val next = pendingRange
                pendingRange = null
                if (next != null && next != range) {
                    load(next)
                }
            }
        }
    }

    /** Retorna o until do 429 (se houver) e limpa a sessao num 401. */
    private fun applyErrorSideEffects(error: Throwable): Long? {
        val appError = if (error is AppError) error else error.toAppError()
        return when (appError) {
            is AppError.Unauthorized -> {
                sessionRepository.clearSession()
                null
            }
            is AppError.RateLimited -> {
                val until = clock.nowMs() + (appError.retryAfterSeconds ?: 60) * 1000L
                rateLimitedUntilMs = until
                until
            }
            else -> rateLimitedUntilMs?.takeIf { clock.nowMs() < it }
        }
    }

    // ---------- Export (GET unico por toque, sem retry cego) ----------

    fun exportCsv() {
        val loaded = _uiState.value as? StatisticsUiState.Loaded ?: return
        if (!StatisticsRanges.csvSupported(loaded.range)) return
        if (!exportInFlight.compareAndSet(false, true)) return
        val range = loaded.range
        _uiState.update {
            (it as? StatisticsUiState.Loaded)
                ?.copy(exportingCsv = true, exportError = null) ?: it
        }
        viewModelScope.launch {
            try {
                val bytes = repository.fetchCsv(range)
                _exportContent.value = ExportContent.Csv(bytes, "estatisticas-$range.csv")
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                logExportFailure("csv", error)
                applyErrorSideEffects(error)
                _uiState.update {
                    (it as? StatisticsUiState.Loaded)?.copy(
                        exportError = error.message
                            ?: "Não foi possível gerar o CSV. Tente novamente."
                    ) ?: it
                }
            } finally {
                exportInFlight.set(false)
                _uiState.update {
                    (it as? StatisticsUiState.Loaded)?.copy(exportingCsv = false) ?: it
                }
            }
        }
    }

    fun exportPdf() {
        val loaded = _uiState.value as? StatisticsUiState.Loaded ?: return
        if (!StatisticsRanges.pdfSupported(loaded.range)) return
        if (!exportInFlight.compareAndSet(false, true)) return
        val period = loaded.range
        _uiState.update {
            (it as? StatisticsUiState.Loaded)
                ?.copy(exportingPdf = true, exportError = null) ?: it
        }
        viewModelScope.launch {
            try {
                val html = repository.fetchReportHtml(period)
                _exportContent.value = ExportContent.PdfHtml(html)
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                logExportFailure("pdf", error)
                applyErrorSideEffects(error)
                _uiState.update {
                    (it as? StatisticsUiState.Loaded)?.copy(
                        exportError = error.message
                            ?: "Não foi possível carregar o relatório. Tente novamente."
                    ) ?: it
                }
            } finally {
                exportInFlight.set(false)
                _uiState.update {
                    (it as? StatisticsUiState.Loaded)?.copy(exportingPdf = false) ?: it
                }
            }
        }
    }

    fun consumeExport() {
        _exportContent.value = null
    }

    /**
     * F6P: diagnostico SOMENTE de classe+mensagem da excecao do fetch de
     * export (nunca corpo, token ou PII) — o catch silencioso era parte do
     * problema: sem isso o re-smoke nao classifica a falha real. O
     * runCatching protege o stub de Log nos testes JVM; no device loga.
     */
    private fun logExportFailure(kind: String, error: Throwable) {
        runCatching {
            Log.w(
                EXPORT_LOG_TAG,
                "export $kind falhou: ${error.javaClass.simpleName}: ${error.message}"
            )
        }
    }

    fun dismissExportError() {
        _uiState.update {
            (it as? StatisticsUiState.Loaded)?.copy(exportError = null) ?: it
        }
    }
}
