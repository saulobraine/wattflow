package app.wattflow.android.ui.appliances

import androidx.compose.foundation.background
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
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.wattflow.android.data.repository.SessionState
import app.wattflow.android.ui.statistics.PtBrFormatters

/**
 * Gerenciador de cargas M5: toggles de simulacao, adicionar (409 duplicado
 * visivel), excluir somente com confirmacao nomeada e simulador unico com
 * os totais do servidor. O percentual exibido e parametro do simulador —
 * nunca apresentado como SOC medido.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AppliancesScreen(
    onBack: () -> Unit,
    onSessionExpired: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: AppliancesViewModel = hiltViewModel()
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val sessionState by viewModel.sessionState.collectAsStateWithLifecycle()

    LaunchedEffect(sessionState) {
        if (sessionState is SessionState.Unauthenticated) {
            onSessionExpired()
        }
    }

    // F7O: todo erro de mutacao aparece como snackbar (overlay sempre visivel,
    // independente da posicao de rolagem) + texto inline no formulario.
    val snackbarHostState = remember { SnackbarHostState() }
    val mutationError = (uiState as? AppliancesUiState.Loaded)?.errorMessage
    LaunchedEffect(mutationError) {
        val message = mutationError ?: return@LaunchedEffect
        snackbarHostState.showSnackbar(message)
    }

    Scaffold(
        modifier = modifier,
        snackbarHost = { SnackbarHost(snackbarHostState) },
        topBar = {
            TopAppBar(
                title = { Text("Cargas e simulador") },
                navigationIcon = {
                    IconButton(
                        onClick = onBack,
                        modifier = Modifier.semantics {
                            contentDescription = "Voltar aos ajustes"
                        }
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                            contentDescription = "Voltar aos ajustes"
                        )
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
            when (val state = uiState) {
                AppliancesUiState.Loading -> Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(
                        text = "Carregando cargas…",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    repeat(3) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(72.dp)
                                .background(MaterialTheme.colorScheme.surfaceVariant)
                        )
                    }
                }
                is AppliancesUiState.LoadError -> Card(modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(16.dp)) {
                        Text(
                            text = "Não foi possível carregar as cargas",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            text = state.message,
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(top = 6.dp)
                        )
                        TextButton(
                            onClick = viewModel::retryLoad,
                            modifier = Modifier.heightIn(min = 48.dp)
                        ) {
                            Text("Tentar de novo")
                        }
                    }
                }
                is AppliancesUiState.Loaded -> AppliancesLoaded(state, viewModel)
            }
        }
    }

    val loaded = uiState as? AppliancesUiState.Loaded
    val pendingDelete = loaded?.pendingDelete
    if (pendingDelete != null) {
        AlertDialog(
            onDismissRequest = viewModel::cancelDelete,
            title = { Text("Excluir carga?") },
            text = {
                Text(
                    "Excluir \"${pendingDelete.name ?: "carga"}\" da lista? " +
                        "Esta ação não pode ser desfeita."
                )
            },
            confirmButton = {
                TextButton(
                    onClick = viewModel::confirmDelete,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Excluir")
                }
            },
            dismissButton = {
                TextButton(
                    onClick = viewModel::cancelDelete,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Cancelar")
                }
            }
        )
    }
}

@Composable
private fun AppliancesLoaded(state: AppliancesUiState.Loaded, viewModel: AppliancesViewModel) {
    var newName by remember { mutableStateOf("") }
    var newCategory by remember { mutableStateOf("CUSTOM") }
    var newWatts by remember { mutableStateOf("") }

    // Simulador unico: totais do servidor, param. de bateria rotulado como tal.
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                text = "Simulador de autonomia",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold
            )
            SimulatorRow("Carga marcada", PtBrFormatters.watts(state.totalSimulatedWatts))
            SimulatorRow(
                "Autonomia estimada",
                state.formattedSimulatedRuntime ?: "—"
            )
            SimulatorRow(
                "Capacidade considerada",
                state.batteryCapacityWh?.let { PtBrFormatters.integer(it) + " Wh" } ?: "—"
            )
            SimulatorRow(
                "Parâmetro do simulador",
                PtBrFormatters.percent(state.simulatorBatteryPercentage, 0)
            )
            Text(
                text = "Totais calculados no servidor a partir das cargas marcadas; " +
                    "o parâmetro acima é da simulação, não a bateria medida.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 6.dp)
            )
            if (state.busy) {
                Text(
                    text = "Atualizando…",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 4.dp)
                )
            }
        }
    }

    if (state.appliances.isEmpty()) {
        Card(modifier = Modifier.fillMaxWidth()) {
            Text(
                text = "Nenhuma carga cadastrada. Adicione a primeira abaixo.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(16.dp)
            )
        }
    }

    state.appliances.forEach { appliance ->
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = appliance.name ?: "Carga",
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.SemiBold
                        )
                        Text(
                            text = "${appliance.category ?: "—"} · " +
                                PtBrFormatters.watts(appliance.averageWatts?.toDouble()),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    Switch(
                        checked = appliance.isActiveInSimulation ?: false,
                        onCheckedChange = { checked -> viewModel.toggle(appliance, checked) },
                        enabled = !state.busy,
                        modifier = Modifier.semantics {
                            contentDescription =
                                "Simular ${appliance.name ?: "carga"} ligada"
                        }
                    )
                }
                TextButton(
                    onClick = { viewModel.requestDelete(appliance) },
                    enabled = !state.busy,
                    modifier = Modifier
                        .heightIn(min = 48.dp)
                        .semantics {
                            contentDescription = "Excluir ${appliance.name ?: "carga"}"
                        }
                ) {
                    Text("Excluir")
                }
            }
        }
    }

    Card(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                text = "Adicionar carga",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold
            )
            OutlinedTextField(
                value = newName,
                onValueChange = { newName = it },
                label = { Text("Nome da carga") },
                singleLine = true,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 8.dp)
                    .semantics { contentDescription = "Nome da nova carga" }
            )
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                listOf("ESSENTIAL", "COMFORT", "HEAVY", "CUSTOM").forEach { category ->
                    FilterChip(
                        selected = newCategory == category,
                        onClick = { newCategory = category },
                        label = { Text(category.lowercase().replaceFirstChar { c -> c.uppercase() }) },
                        modifier = Modifier.heightIn(min = 48.dp)
                    )
                }
            }
            OutlinedTextField(
                value = newWatts,
                onValueChange = { newWatts = it },
                label = { Text("Potência média (W)") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 8.dp)
                    .semantics { contentDescription = "Potência média da nova carga" }
            )
            Spacer(modifier = Modifier.height(8.dp))
            Button(
                onClick = {
                    viewModel.addAppliance(newName, newCategory, newWatts)
                },
                enabled = !state.busy,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .semantics { contentDescription = "Adicionar carga" }
            ) {
                Text("Adicionar")
            }
            // F7O: erro inline junto ao formulario (persistente; o snackbar e o aviso imediato).
            state.errorMessage?.let { message ->
                Text(
                    text = message,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.error,
                    modifier = Modifier
                        .padding(top = 8.dp)
                        .semantics { contentDescription = "Erro ao adicionar carga: $message" }
                )
                TextButton(
                    onClick = viewModel::dismissError,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Dispensar")
                }
            }
        }
    }
}

@Composable
private fun SimulatorRow(label: String, value: String) {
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
