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
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.core.content.ContextCompat
import app.wattflow.android.data.repository.ConnectionStatus
import app.wattflow.android.data.repository.SessionState
import app.wattflow.android.ui.components.ConnectionStatusIndicator
import app.wattflow.android.ui.push.AlertDetailCard
import app.wattflow.android.ui.push.PushViewModel
import kotlin.math.abs

/**
 * Painel glance do M1 + controles fisicos do M2: fonte atual, SOC,
 * solar/saida/liquido (todos do mesmo snapshot), idade do dado, selo honesto
 * de conexao e as acoes storm-mode/test-control com confirmacao proporcional,
 * trava de voo e readback (nada finge agir sem resposta do servidor).
 * O banner de nao-configurado e status informativo NAO-navegavel, sem botao
 * (Pulse B1 - o CTA BYOK so nasce com a tela do M5).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DashboardScreen(
    onSessionExpired: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: DashboardViewModel = hiltViewModel(),
    controlViewModel: ControlViewModel = hiltViewModel(),
    pushViewModel: PushViewModel = hiltViewModel(),
    onOpenAutomations: () -> Unit = {},
    onOpenStatistics: () -> Unit = {},
    onOpenSettings: () -> Unit = {},
    onOpenProfile: () -> Unit = {}
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val sessionState by viewModel.sessionState.collectAsStateWithLifecycle()
    val controlState by controlViewModel.uiState.collectAsStateWithLifecycle()

    LaunchedEffect(sessionState) {
        if (sessionState is SessionState.Unauthenticated) {
            onSessionExpired()
        }
    }

    // F7O: ao (re)entrar, um poll imediato — o card BYOK nao fica stale.
    LaunchedEffect(Unit) {
        viewModel.onScreenEntered()
    }

    // Push M7: priming de POST_NOTIFICATIONS uma vez por instalacao, so com
    // sessao valida e FCM configurado — rationale nomeado antes do pedido;
    // recusar vira estado desativado sem repetir o pedido sozinho.
    val pushState by pushViewModel.uiState.collectAsStateWithLifecycle()
    val pushContext = LocalContext.current
    var showPriming by remember { mutableStateOf(false) }
    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        pushViewModel.markPrimingShown()
        pushViewModel.onPermissionResult(granted)
    }
    LaunchedEffect(sessionState, pushState.firebaseConfigured, pushState.primingShown) {
        if (sessionState !is SessionState.Authenticated) return@LaunchedEffect
        if (!pushState.firebaseConfigured || pushState.primingShown) return@LaunchedEffect
        if (Build.VERSION.SDK_INT < 33) {
            pushViewModel.onPermissionResult(true)
            return@LaunchedEffect
        }
        val granted = ContextCompat.checkSelfPermission(
            pushContext, Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
        if (granted) {
            pushViewModel.onPermissionResult(true)
        } else {
            showPriming = true
        }
    }
    if (showPriming) {
        AlertDialog(
            onDismissRequest = {
                showPriming = false
                pushViewModel.markPrimingShown()
            },
            title = { Text("Ativar notificações?") },
            text = {
                Text(
                    "Alertas do WattFlow (tempestade, bateria e saúde do sistema) " +
                        "aparecem como notificações neste aparelho."
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        showPriming = false
                        permissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                    },
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Ativar")
                }
            },
            dismissButton = {
                TextButton(
                    onClick = {
                        showPriming = false
                        pushViewModel.markPrimingShown()
                    },
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Agora não")
                }
            }
        )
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

            AlertDetailCard(viewModel = pushViewModel)

            OutlinedButton(
                onClick = onOpenAutomations,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .semantics { contentDescription = "Abrir tela de Automações" }
            ) {
                Text("Automações")
            }

            OutlinedButton(
                onClick = onOpenStatistics,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .semantics { contentDescription = "Abrir tela de Estatísticas" }
            ) {
                Text("Estatísticas")
            }

            OutlinedButton(
                onClick = onOpenSettings,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .semantics { contentDescription = "Abrir Ajustes" }
            ) {
                Text("Ajustes")
            }

            OutlinedButton(
                onClick = onOpenProfile,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .semantics { contentDescription = "Abrir Perfil e segurança" }
            ) {
                Text("Perfil e segurança")
            }

            OutlinedButton(
                onClick = controlViewModel::syncNow,
                enabled = controlState.sync !is SyncUiState.Running,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .semantics { contentDescription = "Sincronizar agora com o servidor" }
            ) {
                Text(
                    if (controlState.sync is SyncUiState.Running) {
                        "Sincronizando…"
                    } else {
                        "Sincronizar agora"
                    }
                )
            }
            when (val sync = controlState.sync) {
                is SyncUiState.Done -> Text(
                    text = sync.message,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                is SyncUiState.Failed -> Text(
                    text = sync.message,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error
                )
                is SyncUiState.RateLimited -> Text(
                    text = "Sincronização limitada pelo servidor. Tente novamente em instantes.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                else -> Unit
            }

            if (uiState.isConfigured == false) {
                // M5/B1: o banner deixa de ser so informativo e navega para
                // os Ajustes (wizard BYOK) — nao ha mais botao morto aqui.
                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .semantics { contentDescription = "Abrir Ajustes para configurar a estação" },
                    onClick = onOpenSettings
                ) {
                    Text(
                        text = "Sua estação ainda não foi configurada. " +
                            "Toque para configurar em Ajustes.",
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

            if (uiState.isConfigured == true) {
                ControlsSection(
                    controlViewModel = controlViewModel,
                    controlState = controlState,
                    stormActive = controlState.stormActive ?: uiState.isStormModeActive,
                    nowMs = uiState.nowMs
                )
            }

            Text(
                text = "Ações físicas só são concluídas após a resposta do " +
                    "servidor e a leitura de retorno do equipamento.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ControlsSection(
    controlViewModel: ControlViewModel,
    controlState: ControlUiState,
    stormActive: Boolean?,
    nowMs: Long
) {
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                text = "Controles",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold
            )

            Spacer(modifier = Modifier.height(12.dp))
            Text(
                text = when (stormActive) {
                    true -> "Modo Tempestade: ATIVADO"
                    false -> "Modo Tempestade: DESATIVADO"
                    null -> "Modo Tempestade: estado não confirmado ainda"
                },
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Spacer(modifier = Modifier.height(8.dp))
            if (stormActive == true) {
                OutlinedButton(
                    onClick = controlViewModel::stormOff,
                    enabled = !controlState.isBusy,
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 48.dp)
                        .semantics {
                            contentDescription = "Desativar Modo Tempestade"
                        }
                ) {
                    Text("Desativar Modo Tempestade")
                }
            } else {
                Button(
                    onClick = controlViewModel::requestStormOn,
                    enabled = !controlState.isBusy,
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 48.dp)
                        .semantics {
                            contentDescription = "Ativar Modo Tempestade"
                        }
                ) {
                    Text("Ativar Modo Tempestade")
                }
            }
            StormFeedback(
                state = controlState.storm,
                nowMs = nowMs,
                onRetry = controlViewModel::retryStorm,
                onDismiss = controlViewModel::dismissStormResult
            )

            Spacer(modifier = Modifier.height(16.dp))
            Text(
                text = "Teste de comutação da saída AC (ATS)",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Spacer(modifier = Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(
                    onClick = { controlViewModel.openAcConfirmation(AcTarget.ON) },
                    enabled = !controlState.isBusy,
                    modifier = Modifier
                        .weight(1f)
                        .heightIn(min = 48.dp)
                        .semantics {
                            contentDescription = "Ligar saída AC em teste"
                        }
                ) {
                    Text("Ligar AC (teste)")
                }
                OutlinedButton(
                    onClick = { controlViewModel.openAcConfirmation(AcTarget.OFF) },
                    enabled = !controlState.isBusy,
                    modifier = Modifier
                        .weight(1f)
                        .heightIn(min = 48.dp)
                        .semantics {
                            contentDescription = "Desligar saída AC em teste"
                        }
                ) {
                    Text("Desligar AC (teste)")
                }
            }
            AcFeedback(
                state = controlState.ac,
                nowMs = nowMs,
                onRetry = controlViewModel::retryAc,
                onDismiss = controlViewModel::dismissAcResult
            )
        }
    }

    if (controlState.storm is StormControlState.AwaitingOnConfirmation) {
        ModalBottomSheet(onDismissRequest = controlViewModel::cancelStormConfirmation) {
            Column(modifier = Modifier.padding(20.dp)) {
                Text(
                    text = "Ativar Modo Tempestade",
                    style = MaterialTheme.typography.titleLarge
                )
                Text(
                    text = "A bateria ficará reservada e a casa passará a usar a rede " +
                        "até você desativar o Modo Tempestade.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 10.dp, bottom = 20.dp)
                )
                Button(
                    onClick = controlViewModel::confirmStormOn,
                    enabled = !controlState.isBusy,
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 48.dp)
                        .semantics {
                            contentDescription = "Confirmar ativação do Modo Tempestade"
                        }
                ) {
                    Text("Ativar Modo Tempestade")
                }
                Spacer(modifier = Modifier.height(8.dp))
                TextButton(
                    onClick = controlViewModel::cancelStormConfirmation,
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 48.dp)
                        .semantics { contentDescription = "Cancelar ativação do Modo Tempestade" }
                ) {
                    Text("Cancelar")
                }
            }
        }
    }

    val acState = controlState.ac
    val acTarget = (acState as? AcControlState.AwaitingWord)?.target
        ?: (acState as? AcControlState.WordRejected)?.target
    if (acTarget != null) {
        var typedWord by remember(acTarget) { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = controlViewModel::cancelAcConfirmation,
            title = { Text("Confirmar comutação AC") },
            text = {
                Column {
                    Text(
                        text = "Digite ${acTarget.typedWord} para " +
                            (if (acTarget == AcTarget.ON) "ligar" else "desligar") +
                            " a saída AC/ATS. Esta é uma ação física de teste."
                    )
                    Spacer(modifier = Modifier.height(12.dp))
                    OutlinedTextField(
                        value = typedWord,
                        onValueChange = { typedWord = it.uppercase() },
                        label = { Text("Palavra de confirmação") },
                        singleLine = true,
                        modifier = Modifier
                            .fillMaxWidth()
                            .semantics {
                                contentDescription = "Palavra de confirmação da comutação AC"
                            },
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                        keyboardActions = KeyboardActions(
                            onDone = { controlViewModel.confirmAcWord(typedWord) }
                        )
                    )
                    if (acState is AcControlState.WordRejected) {
                        Spacer(modifier = Modifier.height(8.dp))
                        Text(
                            text = "A palavra não confere. Digite exatamente ${acTarget.typedWord}.",
                            color = MaterialTheme.colorScheme.error,
                            style = MaterialTheme.typography.bodyMedium
                        )
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = { controlViewModel.confirmAcWord(typedWord) },
                    enabled = typedWord.trim().uppercase() == acTarget.typedWord &&
                        !controlState.isBusy,
                    modifier = Modifier
                        .heightIn(min = 48.dp)
                        .semantics { contentDescription = "Confirmar comutação AC" }
                ) {
                    Text("Confirmar")
                }
            },
            dismissButton = {
                TextButton(
                    onClick = controlViewModel::cancelAcConfirmation,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Cancelar")
                }
            }
        )
    }
}

@Composable
private fun StormFeedback(
    state: StormControlState,
    nowMs: Long,
    onRetry: () -> Unit,
    onDismiss: () -> Unit
) {
    when (state) {
        StormControlState.Idle,
        StormControlState.AwaitingOnConfirmation -> Unit
        is StormControlState.Sending -> {
            FeedbackRow("Enviando…", progress = true)
        }
        is StormControlState.AwaitingReadback -> {
            FeedbackRow("Aguardando confirmação do equipamento…", progress = true)
        }
        is StormControlState.Confirmed -> {
            FeedbackRow(state.message, success = true)
            DismissButton(onDismiss)
        }
        is StormControlState.BusinessError -> {
            FeedbackRow(state.message, error = true)
            DismissButton(onDismiss)
        }
        is StormControlState.RateLimited -> {
            val remaining = ((state.untilMs - nowMs).coerceAtLeast(0) + 999) / 1000
            FeedbackRow(
                "Aguarde ${remaining}s para tentar de novo.",
                error = true
            )
            RetryButton(enabled = remaining <= 0L, onRetry = onRetry)
            DismissButton(onDismiss)
        }
        is StormControlState.OfflineAmbiguous -> {
            FeedbackRow(
                "Sem conexão. Nada foi enfileirado — tentar de novo com a mesma " +
                    "intenção é seguro.",
                error = true
            )
            RetryButton(enabled = true, onRetry = onRetry)
            DismissButton(onDismiss)
        }
        is StormControlState.InProgress -> {
            FeedbackRow(
                "Já existe uma requisição em andamento para esta intenção. " +
                    "Tente de novo em alguns minutos; se persistir, dispense e " +
                    "confirme uma nova intenção.",
                error = true
            )
            RetryButton(enabled = true, onRetry = onRetry)
            DismissButton(onDismiss)
        }
        is StormControlState.NotConfirmed -> {
            FeedbackRow(state.message, error = true)
            DismissButton(onDismiss)
        }
        is StormControlState.Failed -> {
            FeedbackRow(state.message, error = true)
            if (state.retryable) {
                RetryButton(enabled = true, onRetry = onRetry)
            }
            DismissButton(onDismiss)
        }
    }
}

@Composable
private fun AcFeedback(
    state: AcControlState,
    nowMs: Long,
    onRetry: () -> Unit,
    onDismiss: () -> Unit
) {
    when (state) {
        AcControlState.Idle,
        is AcControlState.AwaitingWord,
        is AcControlState.WordRejected -> Unit
        is AcControlState.Sending -> {
            FeedbackRow("Enviando…", progress = true)
        }
        is AcControlState.AwaitingReadback -> {
            FeedbackRow("Aguardando confirmação do equipamento…", progress = true)
        }
        is AcControlState.Confirmed -> {
            FeedbackRow(state.message, success = true)
            DismissButton(onDismiss)
        }
        is AcControlState.BusinessError -> {
            FeedbackRow(state.message, error = true)
            DismissButton(onDismiss)
        }
        is AcControlState.RateLimited -> {
            val remaining = ((state.untilMs - nowMs).coerceAtLeast(0) + 999) / 1000
            FeedbackRow(
                "Aguarde ${remaining}s para tentar de novo.",
                error = true
            )
            RetryButton(enabled = remaining <= 0L, onRetry = onRetry)
            DismissButton(onDismiss)
        }
        is AcControlState.OfflineAmbiguous -> {
            FeedbackRow(
                "Sem conexão. Nada foi enfileirado — tentar de novo com a mesma " +
                    "intenção é seguro.",
                error = true
            )
            RetryButton(enabled = true, onRetry = onRetry)
            DismissButton(onDismiss)
        }
        is AcControlState.InProgress -> {
            FeedbackRow(
                "Já existe uma requisição em andamento para esta intenção. " +
                    "Tente de novo em alguns minutos; se persistir, dispense e " +
                    "confirme uma nova intenção.",
                error = true
            )
            RetryButton(enabled = true, onRetry = onRetry)
            DismissButton(onDismiss)
        }
        is AcControlState.NotConfirmed -> {
            FeedbackRow(state.message, error = true)
            DismissButton(onDismiss)
        }
        is AcControlState.Failed -> {
            FeedbackRow(state.message, error = true)
            if (state.retryable) {
                RetryButton(enabled = true, onRetry = onRetry)
            }
            DismissButton(onDismiss)
        }
    }
}

@Composable
private fun FeedbackRow(text: String, success: Boolean = false, error: Boolean = false, progress: Boolean = false) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier.padding(top = 10.dp)
    ) {
        if (progress) {
            CircularProgressIndicator(modifier = Modifier.size(18.dp))
            Spacer(modifier = Modifier.size(8.dp))
        }
        Text(
            text = text,
            style = MaterialTheme.typography.bodyMedium,
            color = when {
                error -> MaterialTheme.colorScheme.error
                success -> MaterialTheme.colorScheme.primary
                else -> MaterialTheme.colorScheme.onSurfaceVariant
            },
            modifier = Modifier.semantics {
                contentDescription = text
            }
        )
    }
}

@Composable
private fun RetryButton(enabled: Boolean, onRetry: () -> Unit) {
    TextButton(
        onClick = onRetry,
        enabled = enabled,
        modifier = Modifier.heightIn(min = 48.dp)
    ) {
        Text("Tentar novamente")
    }
}

@Composable
private fun DismissButton(onDismiss: () -> Unit) {
    TextButton(
        onClick = onDismiss,
        modifier = Modifier.heightIn(min = 48.dp)
    ) {
        Text("Dispensar")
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
