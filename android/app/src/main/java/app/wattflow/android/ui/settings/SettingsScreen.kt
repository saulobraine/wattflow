package app.wattflow.android.ui.settings

import androidx.activity.compose.BackHandler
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
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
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
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.wattflow.android.data.remote.dto.DiscoverDeviceDto
import app.wattflow.android.data.repository.SessionState
import app.wattflow.android.ui.push.AlertDetailCard
import app.wattflow.android.ui.push.PushViewModel
import app.wattflow.android.ui.statistics.PtBrFormatters
import kotlinx.coroutines.delay

/**
 * Ajustes M5: wizard BYOK em 3 passos quando nao configurado (cancelar nao
 * persiste nada) e secoes que salvam separado quando configurado —
 * credenciais (secretos mascarados: "salvo ••••" ate digitar um novo),
 * notificacoes com Teste por canal pelo corpo da resposta, economia/CAPEX,
 * dispositivos/BMS em leitura. Dirty guard ao sair/recarregar; offline
 * bloqueia salvar/testar sem enfileirar; 409/versao com escolhas explicitas.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(
    onBack: () -> Unit,
    onSessionExpired: () -> Unit,
    modifier: Modifier = Modifier,
    onOpenAppliances: () -> Unit = {},
    viewModel: SettingsViewModel = hiltViewModel(),
    pushViewModel: PushViewModel = hiltViewModel()
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val sessionState by viewModel.sessionState.collectAsStateWithLifecycle()

    var showExitDiscard by remember { mutableStateOf(false) }

    LaunchedEffect(sessionState) {
        if (sessionState is SessionState.Unauthenticated) {
            onSessionExpired()
        }
    }

    // F7J: health em erro/nao-configurada recarrega ao (re)entrar na tela.
    LaunchedEffect(Unit) {
        viewModel.onScreenEntered()
    }

    BackHandler {
        if (viewModel.hasUnsavedEdits()) {
            showExitDiscard = true
        } else {
            onBack()
        }
    }

    if (showExitDiscard) {
        AlertDialog(
            onDismissRequest = { showExitDiscard = false },
            title = { Text("Descartar alterações?") },
            text = {
                Text("Você tem alterações não salvas. Sair sem salvar as descarta.")
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        showExitDiscard = false
                        onBack()
                    },
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Descartar e sair")
                }
            },
            dismissButton = {
                TextButton(
                    onClick = { showExitDiscard = false },
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Continuar editando")
                }
            }
        )
    }

    Scaffold(
        modifier = modifier,
        topBar = {
            TopAppBar(
                title = { Text("Ajustes") },
                navigationIcon = {
                    IconButton(
                        onClick = {
                            if (viewModel.hasUnsavedEdits()) {
                                showExitDiscard = true
                            } else {
                                onBack()
                            }
                        },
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
                    if (uiState is SettingsUiState.Loaded) {
                        TextButton(
                            onClick = viewModel::reload,
                            modifier = Modifier
                                .heightIn(min = 48.dp)
                                .semantics { contentDescription = "Recarregar ajustes do servidor" }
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
            AlertDetailCard(viewModel = pushViewModel)
            when (val state = uiState) {
                SettingsUiState.Loading -> SettingsSkeleton()
                is SettingsUiState.LoadError -> LoadErrorCard(
                    message = state.message,
                    rateLimitedUntilMs = state.rateLimitedUntilMs,
                    onRetry = viewModel::retryLoad
                )
                is SettingsUiState.Unconfigured -> WizardContent(
                    state = state,
                    viewModel = viewModel,
                    onCancel = onBack
                )
                is SettingsUiState.Loaded -> LoadedContent(
                    state = state,
                    viewModel = viewModel,
                    onOpenAppliances = onOpenAppliances
                )
            }
        }
    }
}

@Composable
private fun SettingsSkeleton() {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(
            text = "Carregando ajustes…",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        repeat(3) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(110.dp)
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
private fun LoadErrorCard(message: String, rateLimitedUntilMs: Long?, onRetry: () -> Unit) {
    val nowMs = rememberNowTicking(rateLimitedUntilMs)
    val remainingSeconds = rateLimitedUntilMs?.let { ((it - nowMs) / 1000).coerceAtLeast(0) }
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                text = "Não foi possível carregar os ajustes",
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
                    .semantics { contentDescription = "Tentar carregar os ajustes de novo" }
            ) {
                Text("Tentar de novo")
            }
        }
    }
}

// ---------- Wizard BYOK (3 passos; cancelar nao persiste nada) ----------

@Composable
private fun WizardContent(
    state: SettingsUiState.Unconfigured,
    viewModel: SettingsViewModel,
    onCancel: () -> Unit
) {
    Text(
        text = "Configuração inicial — passo ${state.step} de 3",
        style = MaterialTheme.typography.titleSmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant
    )
    when (state.step) {
        1 -> WizardStep1(onNext = viewModel::wizardNext, onCancel = onCancel)
        2 -> WizardStep2(
            credentials = state.credentials,
            onCredentialsChange = viewModel::onCredentialsChange,
            onBack = viewModel::wizardBack,
            onNext = viewModel::wizardNext
        )
        else -> WizardStep3(
            state = state,
            viewModel = viewModel,
            onBack = viewModel::wizardBack
        )
    }
    SaveFeedback(
        saveState = state.saveState,
        onRetry = viewModel::retrySave,
        onReload = null,
        onSaveOver = null,
        onDismiss = viewModel::dismissSaveResult
    )
}

@Composable
private fun WizardStep1(onNext: () -> Unit, onCancel: () -> Unit) {
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                text = "Onde pegar a chave",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold
            )
            Text(
                text = "No aplicativo EcoFlow, abra sua conta e localize a Access Key " +
                    "e a Secret Key nas configurações de integração. Você vai colar " +
                    "os dois valores no próximo passo — eles ficam salvos só na sua " +
                    "conta e nunca aparecem em texto aqui na tela.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 8.dp)
            )
            Text(
                text = "Tudo o que você digitar agora pode ser cancelado: nada é " +
                    "salvo até a confirmação final do passo 3.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 8.dp)
            )
            Spacer(modifier = Modifier.height(12.dp))
            Button(
                onClick = onNext,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .semantics { contentDescription = "Continuar para colar as credenciais" }
            ) {
                Text("Continuar")
            }
            TextButton(
                onClick = onCancel,
                modifier = Modifier
                    .heightIn(min = 48.dp)
                    .semantics { contentDescription = "Cancelar a configuração inicial" }
            ) {
                Text("Cancelar")
            }
        }
    }
}

@Composable
private fun WizardStep2(
    credentials: CredentialsForm,
    onCredentialsChange: ((CredentialsForm) -> CredentialsForm) -> Unit,
    onBack: () -> Unit,
    onNext: () -> Unit
) {
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                text = "Cole suas credenciais",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold
            )
            Spacer(modifier = Modifier.height(8.dp))
            SettingField(
                label = "Access Key",
                value = credentials.accessKey,
                onValueChange = { v -> onCredentialsChange { it.copy(accessKey = v) } },
                semanticsLabel = "Access Key da EcoFlow"
            )
            SettingField(
                label = "Secret Key",
                value = credentials.secretInput,
                onValueChange = { v -> onCredentialsChange { it.copy(secretInput = v) } },
                isPassword = true,
                semanticsLabel = "Secret Key da EcoFlow"
            )
            SettingField(
                label = "Região do endpoint",
                value = credentials.endpointRegion,
                onValueChange = { v -> onCredentialsChange { it.copy(endpointRegion = v) } },
                semanticsLabel = "Região do endpoint"
            )
            SettingField(
                label = "Serial Number (opcional agora)",
                value = credentials.serialNumber,
                onValueChange = { v -> onCredentialsChange { it.copy(serialNumber = v) } },
                semanticsLabel = "Serial Number, opcional nesta etapa"
            )
            Spacer(modifier = Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(
                    onClick = onBack,
                    modifier = Modifier
                        .weight(1f)
                        .heightIn(min = 48.dp)
                        .semantics { contentDescription = "Voltar ao passo anterior" }
                ) {
                    Text("Voltar")
                }
                Button(
                    onClick = onNext,
                    modifier = Modifier
                        .weight(1f)
                        .heightIn(min = 48.dp)
                        .semantics { contentDescription = "Continuar para descobrir a estação" }
                ) {
                    Text("Continuar")
                }
            }
        }
    }
}

@Composable
private fun WizardStep3(
    state: SettingsUiState.Unconfigured,
    viewModel: SettingsViewModel,
    onBack: () -> Unit
) {
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                text = "Descobrir e escolher sua estação",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold
            )
            Text(
                text = "A busca apenas lista os dispositivos da conta — nada é " +
                    "selecionado sozinho. Escolha a sua estação e confirme o " +
                    "salvamento no botão abaixo.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 6.dp)
            )
            DiscoverBlock(
                discover = state.discover,
                onDiscover = viewModel::discover,
                onChoose = viewModel::chooseDevice,
                onDismiss = viewModel::dismissDiscover
            )
            SettingField(
                label = "Serial Number escolhido",
                value = state.credentials.serialNumber,
                onValueChange = { v ->
                    viewModel.onCredentialsChange { it.copy(serialNumber = v) }
                },
                semanticsLabel = "Serial Number escolhido"
            )
            Spacer(modifier = Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(
                    onClick = onBack,
                    modifier = Modifier
                        .weight(1f)
                        .heightIn(min = 48.dp)
                        .semantics { contentDescription = "Voltar ao passo de credenciais" }
                ) {
                    Text("Voltar")
                }
                Button(
                    onClick = viewModel::requestWizardSaveConfirmation,
                    enabled = state.saveState !is SettingsSaveState.Saving,
                    modifier = Modifier
                        .weight(1f)
                        .heightIn(min = 48.dp)
                        .semantics { contentDescription = "Revisar e salvar a estação" }
                ) {
                    Text(
                        if (state.saveState is SettingsSaveState.Saving) "Salvando…" else "Salvar estação"
                    )
                }
            }
        }
    }

    if (state.confirmingWizardSave) {
        val device = state.chosenDevice
        val serial = state.credentials.serialNumber.trim()
        AlertDialog(
            onDismissRequest = viewModel::cancelWizardSave,
            title = { Text("Confirmar estação") },
            text = {
                Text(
                    namedDeviceLabel(device, serial) +
                        "\n\nSalvar esta configuração na sua conta?"
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        viewModel.cancelWizardSave()
                        viewModel.saveWizard()
                    },
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Salvar")
                }
            },
            dismissButton = {
                TextButton(
                    onClick = viewModel::cancelWizardSave,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Cancelar")
                }
            }
        )
    }
}

internal fun namedDeviceLabel(device: DiscoverDeviceDto?, serial: String): String {
    val name = device?.deviceName?.takeIf { it.isNotBlank() }
        ?: device?.productName?.takeIf { it.isNotBlank() }
        ?: "Estação"
    val sn = device?.sn?.takeIf { it.isNotBlank() } ?: serial
    val last4 = sn.takeLast(4)
    return "controlar $name · SN ••••$last4"
}

// ---------- Conteudo configurado (secoes que salvam separadas) ----------

@Composable
private fun LoadedContent(
    state: SettingsUiState.Loaded,
    viewModel: SettingsViewModel,
    onOpenAppliances: () -> Unit
) {
    SaveFeedback(
        saveState = state.saveState,
        onRetry = viewModel::retrySave,
        onReload = viewModel::reloadFromConflict,
        onSaveOver = viewModel::saveOverServerVersion,
        onDismiss = viewModel::dismissSaveResult
    )

    CredentialsSection(state, viewModel)
    NotificationsSection(state, viewModel)
    EconomySection(state, viewModel)
    DevicesSection(state, viewModel)

    OutlinedButton(
        onClick = onOpenAppliances,
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .semantics { contentDescription = "Abrir cargas e simulador" }
    ) {
        Text("Cargas e simulador")
    }

    if (state.confirmingDiscard) {
        AlertDialog(
            onDismissRequest = viewModel::cancelReloadDiscard,
            title = { Text("Descartar alterações?") },
            text = {
                Text("Recarregar do servidor descarta as suas edições não salvas.")
            },
            confirmButton = {
                TextButton(
                    onClick = viewModel::confirmReloadDiscard,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Descartar e recarregar")
                }
            },
            dismissButton = {
                TextButton(
                    onClick = viewModel::cancelReloadDiscard,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Manter edições")
                }
            }
        )
    }

    if (state.confirmingSerialChange) {
        val serial = state.credentials.serialNumber.trim()
        AlertDialog(
            onDismissRequest = viewModel::cancelSerialChange,
            title = { Text("Trocar de estação?") },
            text = {
                Text(
                    "Você está prestes a " +
                        namedDeviceLabel(state.chosenDevice, serial) +
                        ". Salvar as credenciais passa a controlar este equipamento."
                )
            },
            confirmButton = {
                TextButton(
                    onClick = viewModel::confirmSerialChangeSave,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Salvar e controlar")
                }
            },
            dismissButton = {
                TextButton(
                    onClick = viewModel::cancelSerialChange,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Cancelar")
                }
            }
        )
    }
}

@Composable
private fun CredentialsSection(state: SettingsUiState.Loaded, viewModel: SettingsViewModel) {
    val saving = state.saveState is SettingsSaveState.Saving &&
        state.savingSection == SettingsSection.CREDENTIALS
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                text = "Credenciais EcoFlow",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold
            )
            Spacer(modifier = Modifier.height(8.dp))
            SettingField(
                label = "Região do endpoint",
                value = state.credentials.endpointRegion,
                onValueChange = { v -> viewModel.onCredentialsChange { it.copy(endpointRegion = v) } },
                semanticsLabel = "Região do endpoint da EcoFlow"
            )
            SettingField(
                label = "Access Key",
                value = state.credentials.accessKey,
                onValueChange = { v -> viewModel.onCredentialsChange { it.copy(accessKey = v) } },
                semanticsLabel = "Access Key da EcoFlow"
            )
            SecretField(
                label = "Secret Key",
                value = state.credentials.secretInput,
                onValueChange = { v -> viewModel.onCredentialsChange { it.copy(secretInput = v) } },
                savedHint = if (state.savedSecrets.hasEcoflowAccessSecret) {
                    "salvo •••• (toque para substituir)"
                } else {
                    null
                },
                semanticsLabel = "Secret Key da EcoFlow"
            )
            SettingField(
                label = "Serial Number da estação",
                value = state.credentials.serialNumber,
                onValueChange = { v -> viewModel.onCredentialsChange { it.copy(serialNumber = v) } },
                semanticsLabel = "Serial Number da estação"
            )
            DiscoverBlock(
                discover = state.discover,
                onDiscover = viewModel::discover,
                onChoose = viewModel::chooseDevice,
                onDismiss = viewModel::dismissDiscover
            )
            Text(
                text = "Tuya (opcional)",
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.padding(top = 8.dp)
            )
            SettingField(
                label = "Tuya Access ID",
                value = state.credentials.tuyaAccessId,
                onValueChange = { v -> viewModel.onCredentialsChange { it.copy(tuyaAccessId = v) } },
                semanticsLabel = "Tuya Access ID"
            )
            SecretField(
                label = "Tuya Secret",
                value = state.credentials.tuyaSecretInput,
                onValueChange = { v -> viewModel.onCredentialsChange { it.copy(tuyaSecretInput = v) } },
                savedHint = if (state.savedSecrets.hasTuyaAccessSecret) {
                    "salvo •••• (toque para substituir)"
                } else {
                    null
                },
                semanticsLabel = "Tuya Secret"
            )
            SettingField(
                label = "Tuya Device ID",
                value = state.credentials.tuyaDeviceId,
                onValueChange = { v -> viewModel.onCredentialsChange { it.copy(tuyaDeviceId = v) } },
                semanticsLabel = "Tuya Device ID"
            )
            SettingField(
                label = "Tuya Endpoint",
                value = state.credentials.tuyaEndpointRegion,
                onValueChange = { v -> viewModel.onCredentialsChange { it.copy(tuyaEndpointRegion = v) } },
                semanticsLabel = "Tuya Endpoint"
            )
            Spacer(modifier = Modifier.height(8.dp))
            Button(
                onClick = viewModel::saveCredentials,
                enabled = !saving,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .semantics { contentDescription = "Salvar credenciais" }
            ) {
                Text(if (saving) "Salvando…" else "Salvar credenciais")
            }
            if (state.dirtyCredentials) {
                Text(
                    text = "Alterações não salvas nas credenciais.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 4.dp)
                )
            }
        }
    }
}

@Composable
private fun NotificationsSection(state: SettingsUiState.Loaded, viewModel: SettingsViewModel) {
    val saving = state.saveState is SettingsSaveState.Saving &&
        state.savingSection == SettingsSection.NOTIFICATIONS
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                text = "Notificações",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold
            )
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = "Alertas ativos",
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.padding(top = 12.dp)
                )
                Switch(
                    checked = state.notifications.isNotificationActive,
                    onCheckedChange = { v ->
                        viewModel.onNotificationsChange { it.copy(isNotificationActive = v) }
                    },
                    modifier = Modifier.semantics {
                        contentDescription = "Ativar alertas de notificação"
                    }
                )
            }
            SecretField(
                label = "Token do bot do Telegram",
                value = state.notifications.botTokenInput,
                onValueChange = { v -> viewModel.onNotificationsChange { it.copy(botTokenInput = v) } },
                savedHint = if (state.savedSecrets.hasTelegramBotToken) {
                    "salvo •••• (toque para substituir)"
                } else {
                    null
                },
                semanticsLabel = "Token do bot do Telegram"
            )
            SettingField(
                label = "Chat ID do Telegram",
                value = state.notifications.telegramChatId,
                onValueChange = { v -> viewModel.onNotificationsChange { it.copy(telegramChatId = v) } },
                semanticsLabel = "Chat ID do Telegram"
            )
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = if (state.notifications.isTelegramActive) "Telegram habilitado" else "Telegram desabilitado",
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.padding(top = 12.dp)
                )
                Switch(
                    checked = state.notifications.isTelegramActive,
                    onCheckedChange = { v ->
                        viewModel.onNotificationsChange { it.copy(isTelegramActive = v) }
                    },
                    modifier = Modifier.semantics {
                        contentDescription = "Habilitar canal Telegram"
                    }
                )
            }
            ChannelTestRow(
                channelLabel = "Telegram",
                testState = state.telegramTest,
                onTest = { viewModel.testChannel("TELEGRAM") }
            )
            SettingField(
                label = "WhatsApp (telefone com DDI/DDD)",
                value = state.notifications.whatsappPhoneNumber,
                onValueChange = { v ->
                    viewModel.onNotificationsChange { it.copy(whatsappPhoneNumber = v) }
                },
                keyboardType = KeyboardType.Phone,
                semanticsLabel = "Número de WhatsApp"
            )
            SecretField(
                label = "API Key do WhatsApp",
                value = state.notifications.whatsappApiKeyInput,
                onValueChange = { v ->
                    viewModel.onNotificationsChange { it.copy(whatsappApiKeyInput = v) }
                },
                savedHint = if (state.savedSecrets.hasWhatsappApiKey) {
                    "salvo •••• (toque para substituir)"
                } else {
                    null
                },
                semanticsLabel = "API Key do WhatsApp"
            )
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = if (state.notifications.isWhatsAppActive) "WhatsApp habilitado" else "WhatsApp desabilitado",
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.padding(top = 12.dp)
                )
                Switch(
                    checked = state.notifications.isWhatsAppActive,
                    onCheckedChange = { v ->
                        viewModel.onNotificationsChange { it.copy(isWhatsAppActive = v) }
                    },
                    modifier = Modifier.semantics {
                        contentDescription = "Habilitar canal WhatsApp"
                    }
                )
            }
            ChannelTestRow(
                channelLabel = "WhatsApp",
                testState = state.whatsappTest,
                onTest = { viewModel.testChannel("WHATSAPP") }
            )
            Spacer(modifier = Modifier.height(8.dp))
            Button(
                onClick = viewModel::saveNotifications,
                enabled = !saving,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .semantics { contentDescription = "Salvar notificações" }
            ) {
                Text(if (saving) "Salvando…" else "Salvar notificações")
            }
            if (state.dirtyNotifications) {
                Text(
                    text = "Alterações não salvas nas notificações.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 4.dp)
                )
            }
        }
    }
}

@Composable
private fun ChannelTestRow(
    channelLabel: String,
    testState: TestChannelUiState,
    onTest: () -> Unit
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(
            text = "Teste $channelLabel",
            style = MaterialTheme.typography.bodyMedium,
            modifier = Modifier.padding(top = 14.dp)
        )
        TextButton(
            onClick = onTest,
            enabled = testState !is TestChannelUiState.Sending,
            modifier = Modifier
                .heightIn(min = 48.dp)
                .semantics { contentDescription = "Testar canal $channelLabel" }
        ) {
            Text(if (testState is TestChannelUiState.Sending) "Testando…" else "Testar")
        }
    }
    when (testState) {
        is TestChannelUiState.Ok -> Text(
            text = "Teste $channelLabel: ${testState.message}",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        is TestChannelUiState.Failed -> Text(
            text = "Teste $channelLabel falhou: ${testState.message}",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.error
        )
        else -> Unit
    }
}

@Composable
private fun EconomySection(state: SettingsUiState.Loaded, viewModel: SettingsViewModel) {
    val saving = state.saveState is SettingsSaveState.Saving &&
        state.savingSection == SettingsSection.ECONOMY
    val economy = state.economy
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                text = "Economia e investimento (CAPEX)",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold
            )
            Spacer(modifier = Modifier.height(8.dp))
            SettingField(
                label = "Tarifa de energia (R$/kWh)",
                value = economy.energyCostPerKwh,
                onValueChange = { v -> viewModel.onEconomyChange { it.copy(energyCostPerKwh = v) } },
                keyboardType = KeyboardType.Decimal,
                semanticsLabel = "Tarifa de energia por kWh"
            )
            SettingField(
                label = "Símbolo da moeda",
                value = economy.currencySymbol,
                onValueChange = { v -> viewModel.onEconomyChange { it.copy(currencySymbol = v) } },
                semanticsLabel = "Símbolo da moeda"
            )
            SettingField(
                label = "Capacidade da bateria (Wh)",
                value = economy.batteryCapacityWh,
                onValueChange = { v -> viewModel.onEconomyChange { it.copy(batteryCapacityWh = v) } },
                keyboardType = KeyboardType.Number,
                semanticsLabel = "Capacidade da bateria em Wh"
            )
            SettingField(
                label = "Investimento total CAPEX (R$)",
                value = economy.totalCapexBrl,
                onValueChange = { v -> viewModel.onEconomyChange { it.copy(totalCapexBrl = v) } },
                keyboardType = KeyboardType.Decimal,
                semanticsLabel = "Investimento total em reais"
            )
            SettingField(
                label = "Data de instalação (AAAA-MM-DD)",
                value = economy.installationDate,
                onValueChange = { v -> viewModel.onEconomyChange { it.copy(installationDate = v) } },
                semanticsLabel = "Data de instalação"
            )
            SettingField(
                label = "Inflação energética (% a.a.)",
                value = economy.annualEnergyInflationRate,
                onValueChange = { v ->
                    viewModel.onEconomyChange { it.copy(annualEnergyInflationRate = v) }
                },
                keyboardType = KeyboardType.Decimal,
                semanticsLabel = "Inflação energética anual"
            )
            SettingField(
                label = "Meta de payback (anos)",
                value = economy.targetPaybackYears,
                onValueChange = { v -> viewModel.onEconomyChange { it.copy(targetPaybackYears = v) } },
                keyboardType = KeyboardType.Decimal,
                semanticsLabel = "Meta de payback em anos"
            )
            SettingField(
                label = "Anotações do CAPEX",
                value = economy.capexNotes,
                onValueChange = { v -> viewModel.onEconomyChange { it.copy(capexNotes = v) } },
                semanticsLabel = "Anotações do investimento"
            )
            SettingField(
                label = "Latitude",
                value = economy.latitude,
                onValueChange = { v -> viewModel.onEconomyChange { it.copy(latitude = v) } },
                keyboardType = KeyboardType.Decimal,
                semanticsLabel = "Latitude da instalação"
            )
            SettingField(
                label = "Longitude",
                value = economy.longitude,
                onValueChange = { v -> viewModel.onEconomyChange { it.copy(longitude = v) } },
                keyboardType = KeyboardType.Decimal,
                semanticsLabel = "Longitude da instalação"
            )
            Spacer(modifier = Modifier.height(8.dp))
            Button(
                onClick = viewModel::saveEconomy,
                enabled = !saving,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .semantics { contentDescription = "Salvar economia e CAPEX" }
            ) {
                Text(if (saving) "Salvando…" else "Salvar economia")
            }
            if (state.dirtyEconomy) {
                Text(
                    text = "Alterações não salvas na economia.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 4.dp)
                )
            }
        }
    }
}

@Composable
private fun DevicesSection(state: SettingsUiState.Loaded, viewModel: SettingsViewModel) {
    val data = state.serverData
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = "Dispositivos (leitura)",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold
                )
                TextButton(
                    onClick = viewModel::refreshHealth,
                    modifier = Modifier
                        .heightIn(min = 48.dp)
                        .semantics { contentDescription = "Recarregar saúde da bateria" }
                ) {
                    Text("Recarregar")
                }
            }
            when (val health = state.health) {
                HealthUiState.Loading -> Text(
                    text = "Carregando saúde da bateria…",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 6.dp)
                )
                HealthUiState.NotConfigured -> Text(
                    text = "BMS indisponível: nenhuma configuração encontrada no servidor.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 6.dp)
                )
                is HealthUiState.Failed -> Text(
                    text = "Saúde da bateria indisponível: ${health.message}",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.error,
                    modifier = Modifier.padding(top = 6.dp)
                )
                is HealthUiState.Ready -> {
                    val metrics = health.data
                    HealthRow("Temperatura atual", PtBrFormatters.celsius(metrics.currentTempCelsius))
                    HealthRow("Temperatura máxima", PtBrFormatters.celsius(metrics.maxRecordedTempCelsius))
                    HealthRow("Risco térmico", metrics.thermalRiskLevel ?: "—")
                    HealthRow("SOH do BMS", PtBrFormatters.percent(metrics.bmsSohPercentage, 0))
                    HealthRow("Ciclos do BMS", PtBrFormatters.integer(metrics.bmsCycleCount))
                    HealthRow("Vida útil nominal", PtBrFormatters.integer(metrics.nominalLifespanCycles))
                    HealthRow("Ciclos restantes (est.)", PtBrFormatters.integer(metrics.remainingCyclesEstimate))
                    HealthRow("Saúde estimada", PtBrFormatters.percent(metrics.estimatedHealthPercentage, 0))
                    HealthRow("Tensão", PtBrFormatters.volts(metrics.voltageVolts))
                    HealthRow("Corrente", PtBrFormatters.amps(metrics.amperageAmps))
                    HealthRow("Potência", PtBrFormatters.watts(metrics.powerWatts))
                }
            }
            Spacer(modifier = Modifier.height(8.dp))
            HealthRow(
                "Handshake EcoFlow",
                if (data.ecoFlowStatus == null) "sem handshake registrado" else "registrado"
            )
            HealthRow("Ciclos atuais da ATS", PtBrFormatters.integer(data.atsCurrentCycles))
            HealthRow("Vida útil da ATS", PtBrFormatters.integer(data.atsLifespanCycles))
            HealthRow(
                "Última troca ATS",
                PtBrFormatters.isoDatePtBr(data.atsLastSwitchedAt)
            )
            Text(
                text = "Parâmetros de hardware (limiares térmicos, ciclos alvo) são " +
                    "ajustados em fatia própria — aqui eles são apenas exibidos.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 6.dp)
            )
        }
    }
}

@Composable
private fun HealthRow(label: String, value: String) {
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

// ---------- Blocos compartilhados ----------

@Composable
private fun DiscoverBlock(
    discover: DiscoverUiState,
    onDiscover: () -> Unit,
    onChoose: (DiscoverDeviceDto) -> Unit,
    onDismiss: () -> Unit
) {
    Column(modifier = Modifier.padding(top = 8.dp)) {
        OutlinedButton(
            onClick = onDiscover,
            enabled = discover !is DiscoverUiState.Loading,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
                .semantics { contentDescription = "Descobrir dispositivos da conta" }
        ) {
            Text(
                if (discover is DiscoverUiState.Loading) "Descobrindo…" else "Descobrir dispositivos"
            )
        }
        when (val state = discover) {
            is DiscoverUiState.Listed -> {
                if (state.devices.isEmpty()) {
                    Text(
                        text = "Nenhum dispositivo encontrado nesta conta.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(top = 8.dp)
                    )
                } else {
                    state.devices.forEach { device ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(
                                text = "${device.deviceName ?: device.productName ?: "Estação"} " +
                                    "· SN ••••${device.sn?.takeLast(4) ?: ""}" +
                                    if (device.online == 1) " · online" else "",
                                style = MaterialTheme.typography.bodyMedium,
                                modifier = Modifier.padding(top = 12.dp)
                            )
                            TextButton(
                                onClick = { onChoose(device) },
                                modifier = Modifier
                                    .heightIn(min = 48.dp)
                                    .semantics {
                                        contentDescription =
                                            "Escolher estação ${device.deviceName ?: device.sn ?: ""}"
                                    }
                            ) {
                                Text("Escolher")
                            }
                        }
                    }
                }
                TextButton(
                    onClick = onDismiss,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Fechar busca")
                }
            }
            is DiscoverUiState.Failed -> Text(
                text = "Falha na busca: ${state.message}",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error,
                modifier = Modifier.padding(top = 6.dp)
            )
            else -> Unit
        }
    }
}

@Composable
private fun SettingField(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
    isPassword: Boolean = false,
    keyboardType: KeyboardType = KeyboardType.Text,
    semanticsLabel: String = label
) {
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        label = { Text(label) },
        singleLine = true,
        visualTransformation = if (isPassword) PasswordVisualTransformation() else
            androidx.compose.ui.text.input.VisualTransformation.None,
        keyboardOptions = KeyboardOptions(keyboardType = keyboardType),
        modifier = Modifier
            .fillMaxWidth()
            .padding(top = 8.dp)
            .semantics { contentDescription = semanticsLabel }
    )
}

@Composable
private fun SecretField(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
    savedHint: String?,
    semanticsLabel: String
) {
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        label = { Text(label) },
        supportingText = {
            if (value.isEmpty() && savedHint != null) {
                Text(savedHint)
            }
        },
        singleLine = true,
        visualTransformation = PasswordVisualTransformation(),
        modifier = Modifier
            .fillMaxWidth()
            .padding(top = 8.dp)
            .semantics { contentDescription = semanticsLabel }
    )
}

@Composable
private fun SaveFeedback(
    saveState: SettingsSaveState,
    onRetry: () -> Unit,
    onReload: (() -> Unit)?,
    onSaveOver: (() -> Unit)?,
    onDismiss: () -> Unit
) {
    when (saveState) {
        SettingsSaveState.Idle, SettingsSaveState.Saving -> Unit
        SettingsSaveState.Saved -> Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp)) {
                Text(
                    text = "Salvo no servidor.",
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.SemiBold
                )
                TextButton(
                    onClick = onDismiss,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Dispensar")
                }
            }
        }
        is SettingsSaveState.BusinessError -> FeedbackCard(
            title = "O servidor recusou o salvamento",
            message = saveState.message,
            onDismiss = onDismiss
        )
        is SettingsSaveState.ValidationError -> FeedbackCard(
            title = "Confira os campos",
            message = saveState.message,
            onDismiss = onDismiss
        )
        is SettingsSaveState.RateLimited -> FeedbackCard(
            title = "Muitas tentativas",
            message = "Aguarde a janela do servidor antes de tentar de novo.",
            onDismiss = onDismiss
        )
        SettingsSaveState.OfflineAmbiguous -> Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp)) {
                Text(
                    text = "Sem conexão — nada foi enfileirado",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    text = "O salvamento pode ou não ter chegado ao servidor. " +
                        "Reconecte e toque em tentar de novo: a mesma intenção " +
                        "reusa a mesma chave.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 6.dp)
                )
                TextButton(
                    onClick = onRetry,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Tentar de novo")
                }
                TextButton(onClick = onDismiss, modifier = Modifier.heightIn(min = 48.dp)) {
                    Text("Dispensar")
                }
            }
        }
        is SettingsSaveState.Conflict -> Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp)) {
                Text(
                    text = "A configuração mudou no servidor",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    text = saveState.message,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 6.dp)
                )
                if (saveState.serverVersion != null) {
                    Text(
                        text = "Versão atual do servidor: ${saveState.serverVersion}. " +
                            "Suas alterações não foram salvas.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(top = 4.dp, bottom = 8.dp)
                    )
                    if (onSaveOver != null) {
                        Button(
                            onClick = onSaveOver,
                            modifier = Modifier
                                .fillMaxWidth()
                                .heightIn(min = 48.dp)
                                .semantics {
                                    contentDescription =
                                        "Manter minhas alterações e salvar sobre a versão atual"
                                }
                        ) {
                            Text("Manter minhas alterações e salvar")
                        }
                        Spacer(modifier = Modifier.height(8.dp))
                    }
                } else {
                    Text(
                        text = "O servidor não informou a versão atual. " +
                            "Recarregue para começar do estado atual.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(top = 4.dp, bottom = 8.dp)
                    )
                }
                if (onReload != null) {
                    OutlinedButton(
                        onClick = onReload,
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 48.dp)
                            .semantics {
                                contentDescription = "Recarregar do servidor, descartando alterações"
                            }
                    ) {
                        Text("Recarregar do servidor")
                    }
                }
            }
        }
        is SettingsSaveState.VersionRequired -> Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp)) {
                Text(
                    text = "Versão obrigatória",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    text = saveState.message,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 6.dp)
                )
                if (onReload != null) {
                    TextButton(
                        onClick = onReload,
                        modifier = Modifier.heightIn(min = 48.dp)
                    ) {
                        Text("Recarregar do servidor")
                    }
                }
                TextButton(onClick = onDismiss, modifier = Modifier.heightIn(min = 48.dp)) {
                    Text("Dispensar")
                }
            }
        }
        is SettingsSaveState.Failed -> Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp)) {
                Text(
                    text = saveState.message,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.error
                )
                if (saveState.retryable) {
                    TextButton(
                        onClick = onRetry,
                        modifier = Modifier.heightIn(min = 48.dp)
                    ) {
                        Text("Tentar de novo")
                    }
                }
                TextButton(onClick = onDismiss, modifier = Modifier.heightIn(min = 48.dp)) {
                    Text("Dispensar")
                }
            }
        }
    }
}

@Composable
private fun FeedbackCard(title: String, message: String, onDismiss: () -> Unit) {
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                text = title,
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold
            )
            Text(
                text = message,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 6.dp)
            )
            TextButton(onClick = onDismiss, modifier = Modifier.heightIn(min = 48.dp)) {
                Text("Dispensar")
            }
        }
    }
}
