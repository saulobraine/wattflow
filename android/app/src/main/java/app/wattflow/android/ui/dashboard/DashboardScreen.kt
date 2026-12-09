package app.wattflow.android.ui.dashboard

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.wattflow.android.data.repository.ConnectionStatus
import app.wattflow.android.data.repository.SessionState
import app.wattflow.android.ui.components.ConnectionStatusIndicator
import kotlin.math.abs

/**
 * Painel glance SOMENTE-LEITURA do M1: fonte atual, SOC, solar/saida/liquido
 * (todos do mesmo snapshot), idade do dado e selo honesto de conexao.
 * Sem storm/sync/test-control (M2): nada nesta tela finge agir.
 * O banner de nao-configurado e status informativo NAO-navegavel, sem botao
 * (Pulse B1 - o CTA BYOK so nasce com a tela do M5).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DashboardScreen(
    onSessionExpired: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: DashboardViewModel = hiltViewModel()
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val sessionState by viewModel.sessionState.collectAsStateWithLifecycle()

    LaunchedEffect(sessionState) {
        if (sessionState is SessionState.Unauthenticated) {
            onSessionExpired()
        }
    }

    Scaffold(
        modifier = modifier,
        topBar = {
            TopAppBar(
                title = { Text("Painel de Energia") },
                actions = {
                    ConnectionStatusIndicator(status = uiState.status)
                    // Sem material-icons-extended no scaffold: sair nomeado em texto.
                    TextButton(
                        onClick = viewModel::logout,
                        modifier = Modifier
                            .heightIn(min = 48.dp)
                            .semantics { contentDescription = "Sair da conta" }
                    ) {
                        Text("Sair")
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
            uiState.userEmail?.let { email ->
                Text(
                    text = email,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }

            if (uiState.isConfigured == false) {
                Card(modifier = Modifier.fillMaxWidth()) {
                    Text(
                        text = "Sua estação ainda não foi configurada. " +
                            "A configuração guiada chega na etapa de ajustes.",
                        style = MaterialTheme.typography.bodyMedium,
                        modifier = Modifier.padding(16.dp)
                    )
                }
            }

            when {
                uiState.isLoadingEssential -> {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 32.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        CircularProgressIndicator(
                            modifier = Modifier.semantics {
                                contentDescription = "Carregando painel"
                            }
                        )
                        Spacer(modifier = Modifier.height(12.dp))
                        Text(
                            text = "Carregando painel...",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
                uiState.snapshot == null -> {
                    Card(modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.padding(16.dp)) {
                            Text(
                                text = "Não foi possível carregar o painel",
                                style = MaterialTheme.typography.titleMedium
                            )
                            Text(
                                text = uiState.errorMessage
                                    ?: "Erro inesperado ao carregar o status.",
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(top = 8.dp, bottom = 16.dp)
                            )
                            Button(
                                onClick = viewModel::retry,
                                modifier = Modifier
                                    .heightIn(min = 48.dp)
                                    .semantics {
                                        contentDescription = "Tentar carregar o painel novamente"
                                    }
                            ) {
                                Text("Tentar de novo")
                            }
                        }
                    }
                }
                else -> {
                    val snapshot = uiState.snapshot
                    if (uiState.isEmpty) {
                        Card(modifier = Modifier.fillMaxWidth()) {
                            Text(
                                text = "Sem leituras ainda. Assim que o próximo ciclo " +
                                    "de telemetria chegar, os valores aparecem aqui.",
                                style = MaterialTheme.typography.bodyMedium,
                                modifier = Modifier.padding(16.dp)
                            )
                        }
                    }
                    Card(modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.padding(16.dp)) {
                            val sourceText = when (snapshot?.acOutputEnabled) {
                                true -> "FONTE: SOLAR / BATERIA"
                                false -> "FONTE: REDE (ATS BYPASS)"
                                null -> "FONTE NÃO CONFIRMADA"
                            }
                            Text(
                                text = sourceText,
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold,
                                color = when (snapshot?.acOutputEnabled) {
                                    true -> MaterialTheme.colorScheme.primary
                                    false -> MaterialTheme.colorScheme.tertiary
                                    null -> MaterialTheme.colorScheme.onSurfaceVariant
                                }
                            )
                            Spacer(modifier = Modifier.height(12.dp))
                            MetricRow(
                                label = "Bateria",
                                value = snapshot?.batteryPercentage?.let { formatNumber(it, "%") }
                                    ?: "—"
                            )
                            MetricRow(
                                label = "Solar",
                                value = snapshot?.solarWatts?.let { formatNumber(it, "W") } ?: "—"
                            )
                            MetricRow(
                                label = "Saída para a casa",
                                value = snapshot?.outputWatts?.let { formatNumber(it, "W") } ?: "—"
                            )
                            MetricRow(
                                label = "Líquido (solar − saída)",
                                value = snapshot?.netWatts?.let { formatNet(it) } ?: "—"
                            )
                            snapshot?.batteryTempCelsius?.let { temp ->
                                MetricRow(
                                    label = "Temperatura da bateria",
                                    value = formatNumber(temp, "°C", decimals = 1)
                                )
                            }
                            Spacer(modifier = Modifier.height(8.dp))
                            Text(
                                text = when (uiState.status) {
                                    ConnectionStatus.LIVE ->
                                        if (snapshot == null) {
                                            "Conectado — aguardando telemetria"
                                        } else {
                                            "Atualizado há ${uiState.ageSeconds ?: 0}s (tempo real)"
                                        }
                                    ConnectionStatus.POLLING ->
                                        "Atualizado há ${uiState.ageSeconds ?: 0}s (polling)"
                                    ConnectionStatus.CONNECTING,
                                    ConnectionStatus.RECONNECTING ->
                                        "Reconectando... último dado há ${uiState.ageSeconds ?: 0}s"
                                    ConnectionStatus.OFFLINE ->
                                        "Sem conexão — último dado há ${uiState.ageSeconds ?: 0}s"
                                },
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                    uiState.errorMessage?.let { message ->
                        Card(modifier = Modifier.fillMaxWidth()) {
                            Column(modifier = Modifier.padding(16.dp)) {
                                Text(
                                    text = message,
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.error
                                )
                                Spacer(modifier = Modifier.height(8.dp))
                                Button(
                                    onClick = viewModel::retry,
                                    modifier = Modifier.heightIn(min = 48.dp)
                                ) {
                                    Text("Tentar de novo")
                                }
                            }
                        }
                    }
                }
            }

            Text(
                text = "Painel somente-leitura no M1. Storm, sincronicidade manual " +
                    "e teste de comutação chegam na etapa de controles.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun MetricRow(label: String, value: String) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 4.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Text(
            text = value,
            style = MaterialTheme.typography.titleMedium.copy(
                fontFamily = FontFamily.Monospace
            ),
            fontWeight = FontWeight.Bold
        )
    }
}

private fun formatNumber(value: Double, unit: String, decimals: Int = 0): String {
    val formatted = if (decimals == 0) {
        value.toInt().toString()
    } else {
        String.format("%.${decimals}f", value).replace(".", ",")
    }
    return if (unit.isEmpty()) formatted else "$formatted $unit"
}

private fun formatNet(value: Double): String {
    val absolute = formatNumber(abs(value), "W")
    return if (value >= 0) "+$absolute" else "−$absolute"
}
