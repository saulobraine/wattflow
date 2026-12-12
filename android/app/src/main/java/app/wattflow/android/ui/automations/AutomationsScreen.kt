package app.wattflow.android.ui.automations

import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Slider
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.wattflow.android.data.repository.SessionState
import kotlinx.coroutines.delay

/**
 * Tela Automacoes do M3 (plano SS5.3/SS3.4): limiares completos + grupos
 * avancados recolhiveis, barra fixa de salvar com estado sujo visivel.
 * Load falho = erro inline + Salvar bloqueado, sem defaults editaveis (B2);
 * reload com edicao pede confirmacao de descarte (C09, no ViewModel).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AutomationsScreen(
    onBack: () -> Unit,
    onSessionExpired: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: AutomationsViewModel = hiltViewModel()
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val sessionState by viewModel.sessionState.collectAsStateWithLifecycle()
    var nowMs by remember { mutableStateOf(System.currentTimeMillis()) }

    LaunchedEffect(Unit) {
        while (true) {
            delay(1000)
            nowMs = System.currentTimeMillis()
        }
    }

    LaunchedEffect(sessionState) {
        if (sessionState is SessionState.Unauthenticated) {
            onSessionExpired()
        }
    }

    val loaded = uiState as? AutomationsUiState.Loaded
    val canSave = loaded != null && loaded.dirty &&
        loaded.saveState !is SaveState.Saving &&
        loaded.saveState !is SaveState.RateLimited

    Scaffold(
        modifier = modifier,
        topBar = {
            TopAppBar(
                title = { Text("Automações") },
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
                    if (loaded != null) {
                        TextButton(
                            onClick = viewModel::reload,
                            modifier = Modifier
                                .heightIn(min = 48.dp)
                                .semantics { contentDescription = "Recarregar automações do servidor" }
                        ) {
                            Text("Recarregar")
                        }
                    }
                }
            )
        },
        bottomBar = {
            Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp)) {
                if (loaded?.dirty == true) {
                    Text(
                        text = "Alterações não salvas",
                        color = MaterialTheme.colorScheme.secondary,
                        style = MaterialTheme.typography.bodyMedium,
                        modifier = Modifier.padding(bottom = 6.dp)
                    )
                }
                Button(
                    onClick = viewModel::save,
                    enabled = canSave,
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 52.dp)
                        .semantics { contentDescription = "Salvar alterações de automações" }
                ) {
                    when {
                        loaded?.saveState is SaveState.Saving -> {
                            CircularProgressIndicator(
                                modifier = Modifier.padding(end = 8.dp),
                                color = MaterialTheme.colorScheme.onPrimary
                            )
                            Text("Salvando...")
                        }
                        else -> Text("Salvar alterações")
                    }
                }
            }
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
                AutomationsUiState.Loading -> {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 40.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        CircularProgressIndicator(
                            modifier = Modifier.semantics {
                                contentDescription = "Carregando automações"
                            }
                        )
                        Spacer(modifier = Modifier.height(12.dp))
                        Text(
                            text = "Carregando automações...",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
                is AutomationsUiState.LoadError -> {
                    Card(modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.padding(16.dp)) {
                            Text(
                                text = "Não foi possível carregar as automações",
                                style = MaterialTheme.typography.titleMedium
                            )
                            Text(
                                text = state.message,
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.error,
                                modifier = Modifier.padding(top = 8.dp, bottom = 8.dp)
                            )
                            Text(
                                text = "Salvar está bloqueado até a leitura concluir. " +
                                    "Nenhum valor padrão está sendo exibido como atual.",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                            Spacer(modifier = Modifier.height(12.dp))
                            Button(
                                onClick = viewModel::retryLoad,
                                modifier = Modifier
                                    .heightIn(min = 48.dp)
                                    .semantics {
                                        contentDescription = "Tentar carregar as automações novamente"
                                    }
                            ) {
                                Text("Tentar de novo")
                            }
                        }
                    }
                }
                is AutomationsUiState.Loaded -> {
                    LoadedContent(
                        state = state,
                        nowMs = nowMs,
                        viewModel = viewModel
                    )
                }
            }
        }
    }

    val currentLoaded = uiState as? AutomationsUiState.Loaded
    if (currentLoaded?.confirmingDiscard == true) {
        AlertDialog(
            onDismissRequest = viewModel::cancelReloadDiscard,
            title = { Text("Descartar alterações?") },
            text = {
                Text(
                    "Recarregar do servidor descarta suas edições ainda não salvas."
                )
            },
            confirmButton = {
                Button(
                    onClick = viewModel::confirmReloadDiscard,
                    modifier = Modifier
                        .heightIn(min = 48.dp)
                        .semantics { contentDescription = "Descartar e recarregar do servidor" }
                ) {
                    Text("Recarregar")
                }
            },
            dismissButton = {
                TextButton(
                    onClick = viewModel::cancelReloadDiscard,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Cancelar")
                }
            }
        )
    }
}

@Composable
private fun LoadedContent(
    state: AutomationsUiState.Loaded,
    nowMs: Long,
    viewModel: AutomationsViewModel
) {
    val form = state.form
    var expandedGroups by rememberSaveable {
        mutableStateOf(setOf("autoStorm", "tarifa"))
    }

    if (state.isUnconfigured) {
        Card(modifier = Modifier.fillMaxWidth()) {
            Text(
                text = "Você ainda não configurou as automações. Os valores abaixo " +
                    "são os padrões do servidor — edite e salve para ativar suas regras.",
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.padding(16.dp)
            )
        }
    }

    SaveFeedback(
        saveState = state.saveState,
        nowMs = nowMs,
        onRetry = viewModel::retrySave,
        onDismiss = viewModel::dismissSaveResult,
        onReloadFromConflict = viewModel::reloadFromConflict,
        onSaveOverConflict = viewModel::saveOverServerVersion
    )

    Card(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                text = "Limiares da ATS (SOC)",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold
            )
            SwitchRow(
                label = "Automação ativa",
                checked = form.isAutomationActive,
                onCheckedChange = viewModel::onAutomationActiveChange
            )
            LabeledSlider(
                label = "Liga a bateria em",
                valueText = "${form.turnOnThreshold}%",
                value = form.turnOnThreshold.toFloat(),
                valueRange = 0f..100f,
                onValueChange = viewModel::onTurnOnThresholdChange
            )
            LabeledSlider(
                label = "Volta à rede em",
                valueText = "${form.turnOffThreshold}%",
                value = form.turnOffThreshold.toFloat(),
                valueRange = 0f..100f,
                onValueChange = viewModel::onTurnOffThresholdChange
            )
            Text(
                text = "Liga a bateria em ${form.turnOnThreshold}% · volta à rede em " +
                    "${form.turnOffThreshold}%.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            LabeledSlider(
                label = "Janela de histerese",
                valueText = "${form.hysteresisWindowMinutes} min",
                value = form.hysteresisWindowMinutes.toFloat(),
                valueRange = 2f..30f,
                onValueChange = viewModel::onHysteresisChange
            )
        }
    }

    val advanced = form.advanced

    GroupSection(
        title = "Auto-Storm",
        summary = if (advanced.isAutoStormActive) {
            "Ativo · reserva ${advanced.autoStormReserveThreshold}%"
        } else {
            "Reserva automática em tempestade"
        },
        expanded = "autoStorm" in expandedGroups,
        onToggle = {
            expandedGroups = expandedGroups.toggleGroup("autoStorm")
        },
        masterChecked = advanced.isAutoStormActive,
        onMasterChange = { checked ->
            viewModel.onAdvancedChange { it.copy(isAutoStormActive = checked) }
        }
    ) {
        LabeledSlider(
            label = "Reserva emergencial",
            valueText = "${advanced.autoStormReserveThreshold}%",
            value = advanced.autoStormReserveThreshold.toFloat(),
            valueRange = 50f..100f,
            onValueChange = { value ->
                viewModel.onAdvancedChange {
                    it.copy(autoStormReserveThreshold = value.toInt())
                }
            }
        )
        LabeledSlider(
            label = "Gatilho de chuva",
            valueText = "${advanced.autoStormRainThresholdMm.toInt()} mm",
            value = advanced.autoStormRainThresholdMm.toFloat(),
            valueRange = 5f..150f,
            onValueChange = { value ->
                viewModel.onAdvancedChange {
                    it.copy(autoStormRainThresholdMm = value.toDouble())
                }
            }
        )
        SwitchRow(
            label = "Pré-carga AC ao detectar tempestade",
            checked = advanced.autoStormPrechargeAc,
            onCheckedChange = { checked ->
                viewModel.onAdvancedChange { it.copy(autoStormPrechargeAc = checked) }
            }
        )
    }

    GroupSection(
        title = "Smart Charging",
        summary = if (advanced.isSmartChargingActive) {
            "Ativo · ${advanced.minAcChargingWatts}–${advanced.maxAcChargingWatts} W"
        } else {
            "Recarga AC inteligente pós-blackout"
        },
        expanded = "smart" in expandedGroups,
        onToggle = { expandedGroups = expandedGroups.toggleGroup("smart") },
        masterChecked = advanced.isSmartChargingActive,
        onMasterChange = { checked ->
            viewModel.onAdvancedChange { it.copy(isSmartChargingActive = checked) }
        }
    ) {
        StepperRow(
            label = "Potência mínima de recarga",
            valueText = "${advanced.minAcChargingWatts} W",
            onMinus = {
                viewModel.onAdvancedChange {
                    it.copy(
                        minAcChargingWatts = (it.minAcChargingWatts - 100).coerceAtLeast(100)
                    )
                }
            },
            onPlus = {
                viewModel.onAdvancedChange {
                    it.copy(
                        minAcChargingWatts = (it.minAcChargingWatts + 100).coerceAtMost(1000)
                    )
                }
            }
        )
        StepperRow(
            label = "Potência máxima de recarga",
            valueText = "${advanced.maxAcChargingWatts} W",
            onMinus = {
                viewModel.onAdvancedChange {
                    it.copy(
                        maxAcChargingWatts = (it.maxAcChargingWatts - 100).coerceAtLeast(200)
                    )
                }
            },
            onPlus = {
                viewModel.onAdvancedChange {
                    it.copy(
                        maxAcChargingWatts = (it.maxAcChargingWatts + 100).coerceAtMost(3600)
                    )
                }
            }
        )
        SwitchRow(
            label = "Carregar só fora da ponta",
            checked = advanced.chargeOnlyOffPeak,
            onCheckedChange = { checked ->
                viewModel.onAdvancedChange { it.copy(chargeOnlyOffPeak = checked) }
            }
        )
        SwitchRow(
            label = "Pré-carga em dia nublado",
            checked = advanced.cloudyPrechargeActive,
            onCheckedChange = { checked ->
                viewModel.onAdvancedChange { it.copy(cloudyPrechargeActive = checked) }
            }
        )
    }

    GroupSection(
        title = "Tarifa Branca (horária)",
        summary = if (advanced.isTimeOfUseActive) {
            "Ativo · ponta ${advanced.peakStartTime}–${advanced.peakEndTime}"
        } else {
            "Janela de ponta e reservas de economia"
        },
        expanded = "tarifa" in expandedGroups,
        onToggle = { expandedGroups = expandedGroups.toggleGroup("tarifa") },
        masterChecked = advanced.isTimeOfUseActive,
        onMasterChange = { checked ->
            viewModel.onAdvancedChange { it.copy(isTimeOfUseActive = checked) }
        }
    ) {
        SwitchRow(
            label = "Tarifa dinâmica",
            checked = advanced.isDynamicTariffActive,
            onCheckedChange = { checked ->
                viewModel.onAdvancedChange { it.copy(isDynamicTariffActive = checked) }
            }
        )
        SwitchRow(
            label = "Somente dias úteis",
            checked = advanced.timeOfUseWeekdaysOnly,
            onCheckedChange = { checked ->
                viewModel.onAdvancedChange { it.copy(timeOfUseWeekdaysOnly = checked) }
            }
        )
        TimeFieldRow(
            label = "Início da ponta (HH:mm)",
            value = advanced.peakStartTime
        ) { value ->
            viewModel.onAdvancedChange { it.copy(peakStartTime = value) }
        }
        TimeFieldRow(
            label = "Fim da ponta (HH:mm)",
            value = advanced.peakEndTime
        ) { value ->
            viewModel.onAdvancedChange { it.copy(peakEndTime = value) }
        }
        TimeFieldRow(
            label = "Início intermediário (opcional)",
            value = advanced.intermediateStartTime ?: ""
        ) { value ->
            viewModel.onAdvancedChange {
                it.copy(intermediateStartTime = value.ifBlank { null })
            }
        }
        TimeFieldRow(
            label = "Fim intermediário (opcional)",
            value = advanced.intermediateEndTime ?: ""
        ) { value ->
            viewModel.onAdvancedChange {
                it.copy(intermediateEndTime = value.ifBlank { null })
            }
        }
        LabeledSlider(
            label = "Reserva mínima na ponta",
            valueText = "${advanced.peakDischargeReserveLimit}%",
            value = advanced.peakDischargeReserveLimit.toFloat(),
            valueRange = 10f..50f,
            onValueChange = { value ->
                viewModel.onAdvancedChange {
                    it.copy(peakDischargeReserveLimit = value.toInt())
                }
            }
        )
        LabeledSlider(
            label = "Limite de descarga na ponta",
            valueText = "${advanced.peakReserveThreshold}%",
            value = advanced.peakReserveThreshold.toFloat(),
            valueRange = 5f..50f,
            onValueChange = { value ->
                viewModel.onAdvancedChange {
                    it.copy(peakReserveThreshold = value.toInt())
                }
            }
        )
        SwitchRow(
            label = "Bloquear recarga AC na ponta",
            checked = advanced.blockAcChargingDuringPeak,
            onCheckedChange = { checked ->
                viewModel.onAdvancedChange {
                    it.copy(blockAcChargingDuringPeak = checked)
                }
            }
        )
    }

    GroupSection(
        title = "Operação Diurna e Adaptativa",
        summary = if (advanced.isAdaptiveHysteresisActive) {
            "Adaptativa ativa"
        } else if (advanced.isDaylightOnlyActive) {
            "Somente no período solar"
        } else {
            "Refinos de operação"
        },
        expanded = "diurna" in expandedGroups,
        onToggle = { expandedGroups = expandedGroups.toggleGroup("diurna") },
        masterChecked = advanced.isDaylightOnlyActive,
        onMasterChange = { checked ->
            viewModel.onAdvancedChange { it.copy(isDaylightOnlyActive = checked) }
        }
    ) {
        SwitchRow(
            label = "Histerese adaptativa ao clima",
            checked = advanced.isAdaptiveHysteresisActive,
            onCheckedChange = { checked ->
                viewModel.onAdvancedChange {
                    it.copy(isAdaptiveHysteresisActive = checked)
                }
            }
        )
        LabeledSlider(
            label = "Limite adaptativo mínimo",
            valueText = "${advanced.minAdaptiveThreshold}%",
            value = advanced.minAdaptiveThreshold.toFloat(),
            valueRange = 10f..50f,
            onValueChange = { value ->
                viewModel.onAdvancedChange {
                    it.copy(minAdaptiveThreshold = value.toInt())
                }
            }
        )
        LabeledSlider(
            label = "Limite adaptativo máximo",
            valueText = "${advanced.maxAdaptiveThreshold}%",
            value = advanced.maxAdaptiveThreshold.toFloat(),
            valueRange = 30f..80f,
            onValueChange = { value ->
                viewModel.onAdvancedChange {
                    it.copy(maxAdaptiveThreshold = value.toInt())
                }
            }
        )
        Text(
            text = "A previsão solar não é carregada nesta tela; os limiares " +
                "adaptativos valem pelo estado atual do servidor.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = 8.dp)
        )
    }
}

@Composable
private fun SaveFeedback(
    saveState: SaveState,
    nowMs: Long,
    onRetry: () -> Unit,
    onDismiss: () -> Unit,
    onReloadFromConflict: () -> Unit,
    onSaveOverConflict: () -> Unit
) {
    when (val state = saveState) {
        SaveState.Idle,
        SaveState.Saving -> Unit
        is SaveState.Saved -> {
            FeedbackCard(state.message, success = true, onDismiss = onDismiss)
        }
        is SaveState.BusinessError -> {
            FeedbackCard(state.message, error = true, onDismiss = onDismiss)
        }
        is SaveState.ValidationError -> {
            FeedbackCard(state.message, error = true, onDismiss = onDismiss)
        }
        is SaveState.RateLimited -> {
            val remaining = ((state.untilMs - nowMs).coerceAtLeast(0) + 999) / 1000
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Text(
                        text = "Aguarde ${remaining}s para tentar de novo.",
                        color = MaterialTheme.colorScheme.error,
                        style = MaterialTheme.typography.bodyMedium
                    )
                    TextButton(
                        onClick = onRetry,
                        enabled = remaining <= 0,
                        modifier = Modifier.heightIn(min = 48.dp)
                    ) {
                        Text("Tentar novamente")
                    }
                    TextButton(onClick = onDismiss, modifier = Modifier.heightIn(min = 48.dp)) {
                        Text("Dispensar")
                    }
                }
            }
        }
        SaveState.OfflineAmbiguous -> {
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Text(
                        text = "Sem conexão ao salvar. Nada foi enfileirado — se o " +
                            "servidor processou, tentar de novo com a mesma intenção é seguro.",
                        color = MaterialTheme.colorScheme.error,
                        style = MaterialTheme.typography.bodyMedium
                    )
                    TextButton(
                        onClick = onRetry,
                        modifier = Modifier.heightIn(min = 48.dp)
                    ) {
                        Text("Tentar novamente")
                    }
                    TextButton(onClick = onDismiss, modifier = Modifier.heightIn(min = 48.dp)) {
                        Text("Dispensar")
                    }
                }
            }
        }
        SaveState.InProgress -> {
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Text(
                        text = "Já existe um salvamento em andamento para esta intenção. " +
                            "Tente de novo em alguns minutos; se persistir, dispense e " +
                            "confirme uma nova intenção.",
                        color = MaterialTheme.colorScheme.error,
                        style = MaterialTheme.typography.bodyMedium
                    )
                    TextButton(
                        onClick = onRetry,
                        modifier = Modifier.heightIn(min = 48.dp)
                    ) {
                        Text("Tentar novamente")
                    }
                    TextButton(onClick = onDismiss, modifier = Modifier.heightIn(min = 48.dp)) {
                        Text("Dispensar")
                    }
                }
            }
        }
        is SaveState.Conflict -> {
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Text(
                        text = "As automações mudaram no servidor",
                        style = MaterialTheme.typography.titleMedium
                    )
                    Text(
                        text = state.message,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(top = 6.dp)
                    )
                    Text(
                        text = if (state.serverVersion != null) {
                            "Versão atual do servidor: ${state.serverVersion}. " +
                                "Suas alterações não foram salvas."
                        } else {
                            // 409 sem versão (ex.: chave reutilizada): a única
                            // saída honesta é recarregar e começar do estado
                            // atual — nunca sobrescrever sem expectedUpdatedAt.
                            "O servidor não informou a versão atual. " +
                                "Suas alterações não foram salvas."
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(top = 4.dp, bottom = 10.dp)
                    )
                    if (state.serverVersion != null) {
                        Button(
                            onClick = onSaveOverConflict,
                            modifier = Modifier
                                .fillMaxWidth()
                                .heightIn(min = 48.dp)
                                .semantics {
                                    contentDescription =
                                        "Manter minhas alterações e salvar sobre a versão atual do servidor"
                                }
                        ) {
                            Text("Manter minhas alterações e salvar")
                        }
                        Spacer(modifier = Modifier.height(8.dp))
                    }
                    OutlinedButton(
                        onClick = onReloadFromConflict,
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 48.dp)
                            .semantics {
                                contentDescription = "Recarregar do servidor, descartando minhas alterações"
                            }
                    ) {
                        Text("Recarregar do servidor")
                    }
                }
            }
        }
        is SaveState.Failed -> {
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Text(
                        text = state.message,
                        color = MaterialTheme.colorScheme.error,
                        style = MaterialTheme.typography.bodyMedium
                    )
                    if (state.retryable) {
                        TextButton(
                            onClick = onRetry,
                            modifier = Modifier.heightIn(min = 48.dp)
                        ) {
                            Text("Tentar novamente")
                        }
                    }
                    TextButton(onClick = onDismiss, modifier = Modifier.heightIn(min = 48.dp)) {
                        Text("Dispensar")
                    }
                }
            }
        }
    }
}

@Composable
private fun FeedbackCard(message: String, success: Boolean = false, error: Boolean = false, onDismiss: () -> Unit) {
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                text = message,
                style = MaterialTheme.typography.bodyMedium,
                color = when {
                    error -> MaterialTheme.colorScheme.error
                    success -> MaterialTheme.colorScheme.primary
                    else -> MaterialTheme.colorScheme.onSurfaceVariant
                },
                modifier = Modifier.semantics { contentDescription = message }
            )
            TextButton(onClick = onDismiss, modifier = Modifier.heightIn(min = 48.dp)) {
                Text("Dispensar")
            }
        }
    }
}

@Composable
private fun GroupSection(
    title: String,
    summary: String,
    expanded: Boolean,
    onToggle: () -> Unit,
    masterChecked: Boolean,
    onMasterChange: (Boolean) -> Unit,
    content: @Composable () -> Unit
) {
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = title,
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        text = summary,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                Switch(
                    checked = masterChecked,
                    onCheckedChange = onMasterChange,
                    modifier = Modifier.semantics {
                        contentDescription = "$title ligado ou desligado"
                    }
                )
                IconButton(
                    onClick = onToggle,
                    modifier = Modifier
                        .heightIn(min = 48.dp)
                        .semantics {
                            contentDescription = if (expanded) {
                                "Recolher $title"
                            } else {
                                "Expandir $title"
                            }
                        }
                ) {
                    Icon(
                        imageVector = if (expanded) {
                            Icons.Filled.KeyboardArrowUp
                        } else {
                            Icons.Filled.KeyboardArrowDown
                        },
                        contentDescription = null
                    )
                }
            }
            if (expanded) {
                Spacer(modifier = Modifier.height(10.dp))
                content()
            }
        }
    }
}

@Composable
private fun SwitchRow(label: String, checked: Boolean, onCheckedChange: (Boolean) -> Unit) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 4.dp)
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodyMedium,
            modifier = Modifier.weight(1f)
        )
        Switch(
            checked = checked,
            onCheckedChange = onCheckedChange,
            modifier = Modifier.semantics { contentDescription = label }
        )
    }
}

@Composable
private fun LabeledSlider(
    label: String,
    valueText: String,
    value: Float,
    valueRange: ClosedFloatingPointRange<Float>,
    onValueChange: (Float) -> Unit
) {
    Column(modifier = Modifier.padding(vertical = 4.dp)) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
            modifier = Modifier.fillMaxWidth()
        ) {
            Text(text = label, style = MaterialTheme.typography.bodyMedium)
            Text(
                text = valueText,
                style = MaterialTheme.typography.titleMedium.copy(
                    fontFamily = FontFamily.Monospace
                ),
                fontWeight = FontWeight.Bold
            )
        }
        Slider(
            value = value,
            onValueChange = onValueChange,
            valueRange = valueRange,
            modifier = Modifier.semantics { contentDescription = label }
        )
    }
}

@Composable
private fun StepperRow(
    label: String,
    valueText: String,
    onMinus: () -> Unit,
    onPlus: () -> Unit
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 4.dp)
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodyMedium,
            modifier = Modifier.weight(1f)
        )
        OutlinedButton(
            onClick = onMinus,
            modifier = Modifier
                .heightIn(min = 48.dp)
                .semantics { contentDescription = "Diminuir $label" }
        ) {
            Text("−")
        }
        Text(
            text = valueText,
            style = MaterialTheme.typography.titleMedium.copy(
                fontFamily = FontFamily.Monospace
            ),
            fontWeight = FontWeight.Bold,
            modifier = Modifier.padding(horizontal = 10.dp)
        )
        OutlinedButton(
            onClick = onPlus,
            modifier = Modifier
                .heightIn(min = 48.dp)
                .semantics { contentDescription = "Aumentar $label" }
        ) {
            Text("+")
        }
    }
}

@Composable
private fun TimeFieldRow(
    label: String,
    value: String,
    onValueChange: (String) -> Unit
) {
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        label = { Text(label) },
        singleLine = true,
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 56.dp)
            .padding(vertical = 4.dp)
            .semantics { contentDescription = label }
    )
}

private fun Set<String>.toggleGroup(group: String): Set<String> =
    if (group in this) this - group else this + group
