package app.wattflow.android.ui.statistics

import android.content.Context
import android.content.Intent
import android.print.PrintAttributes
import android.print.PrintManager
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.FileProvider
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.wattflow.android.data.remote.dto.HistoryPointDto
import app.wattflow.android.data.repository.SessionState
import java.io.File
import kotlinx.coroutines.delay

/**
 * Estatisticas do M4: serie do periodo (history), totais financeiros e
 * payback como o servidor calcula, exportacao honesta (CSV compartilhado;
 * relatorio HTML impresso via WebView+PrintManager — o servidor nao gera
 * PDF). Estados: skeleton, vazio honesto, erro com retry, stale offline,
 * 429 com contagem — nada de spinner infinito nem dado inventado.
 * O grafico e desenhado em Canvas (sem dependencia nova de chart).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun StatisticsScreen(
    onBack: () -> Unit,
    onSessionExpired: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: StatisticsViewModel = hiltViewModel()
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val sessionState by viewModel.sessionState.collectAsStateWithLifecycle()
    val exportContent by viewModel.exportContent.collectAsStateWithLifecycle()
    val context = LocalContext.current

    var pdfHtml by remember { mutableStateOf<String?>(null) }

    // M4T-2: Recarregar travado durante a janela 429 (o VM tambem recusa —
    // defesa em profundidade, sem no-op silencioso ao toque).
    val rateLimitedUntilMs = when (val state = uiState) {
        is StatisticsUiState.Loaded -> state.rateLimitedUntilMs
        is StatisticsUiState.Error -> state.rateLimitedUntilMs
        else -> null
    }
    val nowMs = rememberNowTicking(rateLimitedUntilMs)
    val reloadEnabled = rateLimitedUntilMs == null || nowMs >= rateLimitedUntilMs

    LaunchedEffect(sessionState) {
        if (sessionState is SessionState.Unauthenticated) {
            onSessionExpired()
        }
    }

    LaunchedEffect(exportContent) {
        when (val content = exportContent) {
            is ExportContent.Csv -> {
                shareCsv(context, content.bytes, content.fileName)
                viewModel.consumeExport()
            }
            is ExportContent.PdfHtml -> {
                pdfHtml = content.html
                viewModel.consumeExport()
            }
            null -> Unit
        }
    }

    Scaffold(
        modifier = modifier,
        topBar = {
            TopAppBar(
                title = { Text("Estatísticas") },
                navigationIcon = {
                    IconButton(
                        onClick = onBack,
                        modifier = Modifier.semantics {
                            contentDescription = "Voltar ao painel"
                        }
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                            contentDescription = "Voltar ao painel"
                        )
                    }
                },
                actions = {
                    if (uiState is StatisticsUiState.Loaded) {
                        TextButton(
                            onClick = viewModel::refresh,
                            enabled = reloadEnabled,
                            modifier = Modifier
                                .heightIn(min = 48.dp)
                                .semantics { contentDescription = "Recarregar estatísticas" }
                        ) {
                            Text("Recarregar")
                        }
                    }
                }
            )
        }
    ) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            RangeChips(
                selectedRange = when (val state = uiState) {
                    is StatisticsUiState.Loaded -> state.range
                    else -> StatisticsRanges.DAY
                },
                onSelect = viewModel::selectRange
            )

            when (val state = uiState) {
                StatisticsUiState.Loading -> StatisticsSkeleton()
                is StatisticsUiState.Error -> StatisticsError(
                    message = state.message,
                    rateLimitedUntilMs = state.rateLimitedUntilMs,
                    onRetry = viewModel::retryLoad
                )
                is StatisticsUiState.Loaded -> StatisticsLoaded(
                    state = state,
                    onExportCsv = viewModel::exportCsv,
                    onExportPdf = viewModel::exportPdf,
                    onDismissExportError = viewModel::dismissExportError
                )
            }

            pdfHtml?.let { html ->
                ReportPreview(
                    html = html,
                    onClose = { pdfHtml = null }
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun RangeChips(selectedRange: String, onSelect: (String) -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        StatisticsRanges.all.forEach { range ->
            FilterChip(
                selected = range == selectedRange,
                onClick = { onSelect(range) },
                label = { Text(StatisticsRanges.label(range)) },
                modifier = Modifier
                    .heightIn(min = 48.dp)
                    .semantics { contentDescription = "Período ${StatisticsRanges.label(range)}" }
            )
        }
    }
}

@Composable
private fun StatisticsSkeleton() {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(
            text = "Carregando estatísticas…",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        repeat(3) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(96.dp)
                    .background(MaterialTheme.colorScheme.surfaceVariant)
            )
        }
    }
}

@Composable
private fun rememberNowTicking(untilMs: Long?): Long {
    var nowMs by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(untilMs) {
        if (untilMs != null) {
            while (true) {
                nowMs = System.currentTimeMillis()
                if (nowMs >= untilMs) break
                delay(1000)
            }
        }
    }
    return nowMs
}

@Composable
private fun StatisticsError(message: String, rateLimitedUntilMs: Long?, onRetry: () -> Unit) {
    val nowMs = rememberNowTicking(rateLimitedUntilMs)
    val remainingSeconds = rateLimitedUntilMs?.let { ((it - nowMs) / 1000).coerceAtLeast(0) }
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                text = "Não foi possível carregar as estatísticas",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold
            )
            Text(
                text = message,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 6.dp)
            )
            if (remainingSeconds != null && remainingSeconds > 0) {
                Text(
                    text = "Muitas consultas. Tente de novo em ${remainingSeconds}s.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error,
                    modifier = Modifier.padding(top = 4.dp)
                )
            }
            TextButton(
                onClick = onRetry,
                enabled = remainingSeconds == null || remainingSeconds <= 0L,
                modifier = Modifier
                    .heightIn(min = 48.dp)
                    .semantics { contentDescription = "Tentar carregar as estatísticas de novo" }
            ) {
                Text("Tentar de novo")
            }
        }
    }
}

@Composable
private fun StatisticsLoaded(
    state: StatisticsUiState.Loaded,
    onExportCsv: () -> Unit,
    onExportPdf: () -> Unit,
    onDismissExportError: () -> Unit
) {
    val summary = state.history.summary
    val nowMs = rememberNowTicking(state.rateLimitedUntilMs)
    val remainingSeconds = state.rateLimitedUntilMs
        ?.let { ((it - nowMs) / 1000).coerceAtLeast(0) }

    if (state.isStale) {
        Card(modifier = Modifier.fillMaxWidth()) {
            Text(
                text = "Sem conexão no momento — mostrando os últimos dados " +
                    "carregados deste período.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(16.dp)
            )
        }
    }
    if (remainingSeconds != null && remainingSeconds > 0) {
        Text(
            text = "Muitas consultas. Recarregar disponível em ${remainingSeconds}s.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.error
        )
    }
    if (state.isRefreshing) {
        Text(
            text = "Atualizando…",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }

    // Resumo do periodo (history.summary) + totais financeiros (statistics).
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                text = "Resumo — ${StatisticsRanges.label(state.range)}",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold
            )
            StatRow("Energia gerada", PtBrFormatters.kwh(summary?.totalSolarGeneratedKwh))
            StatRow("Energia consumida", PtBrFormatters.kwh(summary?.totalConsumedKwh))
            StatRow("Energia líquida", PtBrFormatters.kwh(summary?.netEnergyKwh))
            StatRow("Economia no período", PtBrFormatters.brl(summary?.estimatedSavingsBrl))
            StatRow("Pico solar", PtBrFormatters.watts(summary?.peakSolarWatts))
            StatRow("Pico de saída", PtBrFormatters.watts(summary?.peakOutputWatts))
            StatRow("Autonomia da rede", PtBrFormatters.percent(summary?.gridAvoidancePercentage, 0))
            state.financials?.let { financials ->
                StatRow("Economia hoje", PtBrFormatters.brl(financials.todaySavings))
                StatRow("Economia no mês", PtBrFormatters.brl(financials.monthSavings))
                StatRow("Economia total", PtBrFormatters.brl(financials.totalSavings))
            } ?: StatRow("Economia total", "indisponível no momento")
        }
    }

    // Serie temporal do periodo.
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                text = "Série temporal",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold
            )
            if (state.history.points.isEmpty()) {
                Text(
                    text = "Sem dados de telemetria no período selecionado.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 8.dp)
                )
            } else {
                SeriesChart(state.history.points)
                Text(
                    text = "Solar (área) e saída (linha), em watts. " +
                        "Valores do servidor para o período.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 4.dp)
                )
            }
        }
    }

    PaybackCard(state)

    ExportCard(
        state = state,
        remainingSeconds = remainingSeconds,
        onExportCsv = onExportCsv,
        onExportPdf = onExportPdf,
        onDismissExportError = onDismissExportError
    )
}

@Composable
private fun StatRow(label: String, value: String) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(top = 6.dp),
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Text(
            text = value,
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = FontWeight.SemiBold
        )
    }
}

@Composable
private fun PaybackCard(state: StatisticsUiState.Loaded) {
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                text = "Payback",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold
            )
            val payback = state.payback
            when {
                payback == null -> Text(
                    text = "Resumo de payback indisponível no momento.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 6.dp)
                )
                !payback.isConfigured -> Text(
                    text = "Payback não configurado: defina o investimento (CAPEX) " +
                        "e as tarifas nos ajustes para ver a amortização.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 6.dp)
                )
                else -> {
                    StatRow("Economia acumulada", PtBrFormatters.brl(payback.totalAccumulatedSavingsBrl))
                    StatRow("Amortizado", PtBrFormatters.percent(payback.amortizationPercentage, 1))
                    StatRow("Saldo restante", PtBrFormatters.brl(payback.remainingBalanceBrl))
                    if (payback.isBreakEvenAchieved == true) {
                        StatRow(
                            "Break-even",
                            PtBrFormatters.isoDatePtBr(payback.actualBreakEvenDateIso)
                        )
                    } else {
                        StatRow(
                            "Break-even estimado",
                            PtBrFormatters.isoDatePtBr(payback.simplePayback?.estimatedBreakEvenDateIso)
                        )
                        payback.simplePayback?.remainingMonthsEstimate?.let { months ->
                            StatRow("Restante estimado", "${PtBrFormatters.number(months, 1)} meses")
                        }
                    }
                    payback.tenYearProjection?.let { projection ->
                        StatRow(
                            "Projeção 10 anos (líquido)",
                            PtBrFormatters.brl(projection.lifetimeNetProfitBrl)
                        )
                        StatRow("ROI em 10 anos", PtBrFormatters.percent(projection.lifetimeRoiPercentage, 1))
                    }
                    Text(
                        text = "Cálculo do servidor, exibido como retornado.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(top = 6.dp)
                    )
                }
            }
        }
    }
}

@Composable
private fun ExportCard(
    state: StatisticsUiState.Loaded,
    remainingSeconds: Long?,
    onExportCsv: () -> Unit,
    onExportPdf: () -> Unit,
    onDismissExportError: () -> Unit
) {
    val csvSupported = StatisticsRanges.csvSupported(state.range)
    val pdfSupported = StatisticsRanges.pdfSupported(state.range)
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                text = "Exportar",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold
            )
            Spacer(modifier = Modifier.height(8.dp))
            Button(
                onClick = onExportCsv,
                enabled = csvSupported && !state.exportingCsv,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .semantics { contentDescription = "Exportar CSV do período e compartilhar" }
            ) {
                Text(if (state.exportingCsv) "Gerando CSV…" else "Baixar e compartilhar CSV")
            }
            if (!csvSupported) {
                Text(
                    text = "O CSV não cobre este período (use 24h, 7 dias, 30 dias ou Ano).",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 4.dp)
                )
            }
            Spacer(modifier = Modifier.height(8.dp))
            OutlinedButton(
                onClick = onExportPdf,
                enabled = pdfSupported && !state.exportingPdf,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .semantics { contentDescription = "Carregar relatório para imprimir em PDF" }
            ) {
                Text(if (state.exportingPdf) "Carregando relatório…" else "Imprimir relatório (PDF)")
            }
            if (!pdfSupported) {
                Text(
                    text = "O relatório não cobre este período (use 24h, 7 dias ou 30 dias).",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 4.dp)
                )
            }
            Text(
                text = "O servidor entrega o relatório como página para impressão — " +
                    "o PDF é gerado localmente pelo sistema.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 6.dp)
            )
            state.exportError?.let { message ->
                Text(
                    text = message,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.error,
                    modifier = Modifier.padding(top = 8.dp)
                )
                TextButton(
                    onClick = onDismissExportError,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Dispensar")
                }
            }
            if (remainingSeconds != null && remainingSeconds > 0) {
                Text(
                    text = "Aguarde ${remainingSeconds}s para novas consultas.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error
                )
            }
        }
    }
}

@Composable
private fun SeriesChart(points: List<HistoryPointDto>) {
    val solarColor = MaterialTheme.colorScheme.primary
    val outputColor = MaterialTheme.colorScheme.tertiary
    val axisColor = MaterialTheme.colorScheme.outline
    val peakSolar = points.maxOfOrNull { it.solarWatts ?: 0.0 } ?: 0.0
    val peakOutput = points.maxOfOrNull { it.outputWatts ?: 0.0 } ?: 0.0
    val scaleMax = maxOf(peakSolar, peakOutput, 1.0)
    Canvas(
        modifier = Modifier
            .fillMaxWidth()
            .height(180.dp)
            .padding(top = 8.dp)
            .semantics {
                contentDescription =
                    "Gráfico do período: pico solar ${PtBrFormatters.watts(peakSolar)}, " +
                        "pico de saída ${PtBrFormatters.watts(peakOutput)}, " +
                        "${points.size} pontos"
            }
    ) {
        val width = size.width
        val height = size.height
        drawLine(axisColor, Offset(0f, height), Offset(width, height), strokeWidth = 2f)

        fun xFor(index: Int): Float =
            if (points.size == 1) width / 2f else width * index / (points.size - 1)
        fun yFor(value: Double): Float = height - (value / scaleMax * height).toFloat()

        // M4T-3: nulo = indisponivel, nunca zero fabricado — a linha QUEBRA
        // nos nulos (trechos entre pontos nao-nulos consecutivos); um ponto
        // isolado entre nulos vira um ponto solto, nao uma reta ate o zero.
        fun runsOf(values: (HistoryPointDto) -> Double?): List<List<Pair<Int, Double>>> {
            val runs = mutableListOf<MutableList<Pair<Int, Double>>>()
            var currentRun: MutableList<Pair<Int, Double>>? = null
            points.forEachIndexed { index, point ->
                val value = values(point)
                if (value == null) {
                    currentRun = null
                } else {
                    val run = currentRun ?: mutableListOf<Pair<Int, Double>>().also {
                        runs.add(it)
                        currentRun = it
                    }
                    run.add(index to value)
                }
            }
            return runs
        }

        fun strokePath(run: List<Pair<Int, Double>>): Path = Path().apply {
            run.forEachIndexed { position, (index, value) ->
                val x = xFor(index)
                val y = yFor(value)
                if (position == 0) moveTo(x, y) else lineTo(x, y)
            }
        }

        runsOf { it.solarWatts }.forEach { run ->
            if (run.size == 1) {
                val (index, value) = run.single()
                drawCircle(solarColor, radius = 4f, center = Offset(xFor(index), yFor(value)))
            } else {
                val line = strokePath(run)
                val fill = Path().apply {
                    addPath(line)
                    lineTo(xFor(run.last().first), height)
                    lineTo(xFor(run.first().first), height)
                    close()
                }
                drawPath(fill, solarColor.copy(alpha = 0.18f))
                drawPath(line, solarColor, style = Stroke(width = 3f))
            }
        }

        runsOf { it.outputWatts }.forEach { run ->
            if (run.size == 1) {
                val (index, value) = run.single()
                drawCircle(outputColor, radius = 4f, center = Offset(xFor(index), yFor(value)))
            } else {
                drawPath(strokePath(run), outputColor, style = Stroke(width = 3f))
            }
        }
    }
    Row(
        modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(
            text = "Início: ${points.firstOrNull()?.label ?: "—"}",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Text(
            text = "Pico solar: ${PtBrFormatters.watts(peakSolar)}",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Text(
            text = "Fim: ${points.lastOrNull()?.label ?: "—"}",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

@Composable
private fun ReportPreview(html: String, onClose: () -> Unit) {
    val context = LocalContext.current
    var webView by remember { mutableStateOf<WebView?>(null) }
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                text = "Relatório (página do servidor)",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold
            )
            Text(
                text = "Confira abaixo e toque em imprimir para gerar o PDF no sistema.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 4.dp, bottom = 8.dp)
            )
            AndroidView(
                factory = { ctx ->
                    WebView(ctx).apply {
                        webViewClient = WebViewClient()
                        loadData(html, "text/html; charset=utf-8", null)
                        webView = this
                    }
                },
                update = { view ->
                    if (webView === view) {
                        // Conteudo ja carregado no factory; nada a recarregar.
                    }
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(320.dp)
            )
            Spacer(modifier = Modifier.height(8.dp))
            Button(
                onClick = {
                    val target = webView ?: return@Button
                    val printManager =
                        context.getSystemService(Context.PRINT_SERVICE) as PrintManager
                    printManager.print(
                        "Relatório WattFlow",
                        target.createPrintDocumentAdapter("Relatório WattFlow"),
                        PrintAttributes.Builder().build()
                    )
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .semantics { contentDescription = "Imprimir relatório em PDF" }
            ) {
                Text("Imprimir em PDF")
            }
            TextButton(
                onClick = onClose,
                modifier = Modifier.heightIn(min = 48.dp)
            ) {
                Text("Fechar relatório")
            }
        }
    }
}

private fun shareCsv(context: Context, bytes: ByteArray, fileName: String) {
    val dir = File(context.cacheDir, "exports").apply { mkdirs() }
    val file = File(dir, fileName)
    file.writeBytes(bytes)
    val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
    val intent = Intent(Intent.ACTION_SEND).apply {
        type = "text/csv"
        putExtra(Intent.EXTRA_STREAM, uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    context.startActivity(Intent.createChooser(intent, "Compartilhar CSV"))
}
