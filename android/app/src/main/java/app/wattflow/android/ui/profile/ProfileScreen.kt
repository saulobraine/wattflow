package app.wattflow.android.ui.profile

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.compose.foundation.Image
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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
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
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.wattflow.android.core.push.PushDisplayStatus
import app.wattflow.android.core.push.PushRegisterError
import app.wattflow.android.data.remote.dto.SessionItemDto
import app.wattflow.android.data.repository.SessionState
import app.wattflow.android.ui.push.PushViewModel
import app.wattflow.android.ui.statistics.PtBrFormatters

/**
 * Perfil e seguranca (M6): dados com email exigindo senha, troca de senha
 * com checklist factual e encerramento apos sucesso, 2FA com QR (fallback
 * de texto copiavel), sessoes legiveis com estados nomeados 400/404/501 e
 * logout global com confirmacao nomeada. Passkey nao existe no servidor —
 * nada e prometido aqui.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ProfileScreen(
    onBack: () -> Unit,
    onSessionExpired: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: ProfileViewModel = hiltViewModel(),
    pushViewModel: PushViewModel = hiltViewModel()
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val sessionState by viewModel.sessionState.collectAsStateWithLifecycle()

    LaunchedEffect(sessionState) {
        if (sessionState is SessionState.Unauthenticated) {
            onSessionExpired()
        }
    }

    // Ao (re)entrar: recarrega as sessoes (a trava impede sobreposicao com
    // a carga do init).
    LaunchedEffect(Unit) {
        viewModel.loadSessions()
    }

    Scaffold(
        modifier = modifier,
        topBar = {
            TopAppBar(
                title = { Text("Perfil e segurança") },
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
                ProfileUiState.Loading -> Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(
                        text = "Carregando perfil…",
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
                is ProfileUiState.LoadError -> Card(modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(16.dp)) {
                        Text(
                            text = "Não foi possível carregar o perfil",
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
                is ProfileUiState.Loaded -> ProfileLoaded(state, viewModel, pushViewModel)
            }
        }
    }
}

@Composable
private fun ProfileLoaded(
    state: ProfileUiState.Loaded,
    viewModel: ProfileViewModel,
    pushViewModel: PushViewModel
) {
    DataSection(state, viewModel)
    PasswordSection(state, viewModel)
    TwoFactorSection(state, viewModel)
    NotificationsSection(pushViewModel)
    SessionsSection(state, viewModel)
    LogoutAllSection(state, viewModel)
    Dialogs(state, viewModel)
}

@Composable
private fun SectionCard(title: String, content: @Composable () -> Unit) {
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                text = title,
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold
            )
            Spacer(modifier = Modifier.height(4.dp))
            content()
        }
    }
}

@Composable
private fun DataSection(state: ProfileUiState.Loaded, viewModel: ProfileViewModel) {
    SectionCard("Dados da conta") {
        Text(
            text = "Membro desde ${PtBrFormatters.isoDatePtBr(state.createdAt)}",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        ProfileField(
            label = "Nome completo",
            value = state.nameInput,
            onValueChange = viewModel::onNameChange,
            semanticsLabel = "Nome completo"
        )
        ProfileField(
            label = "Email",
            value = state.emailInput,
            onValueChange = viewModel::onEmailChange,
            semanticsLabel = "Email da conta"
        )
        if (state.emailChanged) {
            Text(
                text = "Trocar o email exige a sua senha atual.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 6.dp)
            )
            ProfileField(
                label = "Senha atual (obrigatória para trocar o email)",
                value = state.emailPasswordInput,
                onValueChange = viewModel::onEmailPasswordChange,
                isPassword = true,
                semanticsLabel = "Senha atual para confirmar o novo email"
            )
        }
        Spacer(modifier = Modifier.height(8.dp))
        Button(
            onClick = viewModel::saveProfile,
            enabled = state.profileSaveState !is ProfileSaveState.Saving &&
                (state.nameChanged || state.emailChanged),
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
                .semantics { contentDescription = "Salvar dados da conta" }
        ) {
            Text(
                if (state.profileSaveState is ProfileSaveState.Saving) "Salvando…" else "Salvar dados"
            )
        }
        when (val save = state.profileSaveState) {
            ProfileSaveState.Saved -> InlineMessage("Dados salvos.", viewModel::dismissProfileResult)
            is ProfileSaveState.EmailNeedsPassword -> InlineMessage(
                save.message, viewModel::dismissProfileResult, isError = true
            )
            is ProfileSaveState.WrongPassword -> InlineMessage(
                // Sem prefixo duplicado quando o corpo ja diz o mesmo (S2b/F8J).
                if (save.message.startsWith("Senha atual incorreta")) {
                    save.message
                } else {
                    "Senha atual incorreta: ${save.message}"
                },
                viewModel::dismissProfileResult,
                isError = true
            )
            is ProfileSaveState.EmailInUse -> InlineMessage(
                save.message, viewModel::dismissProfileResult, isError = true
            )
            is ProfileSaveState.Failed -> InlineMessage(
                save.message, viewModel::dismissProfileResult, isError = true
            )
            else -> Unit
        }
    }
}

@Composable
private fun PasswordSection(state: ProfileUiState.Loaded, viewModel: ProfileViewModel) {
    SectionCard("Trocar senha") {
        ProfileField(
            label = "Senha atual",
            value = state.currentPasswordInput,
            onValueChange = viewModel::onCurrentPasswordChange,
            isPassword = true,
            semanticsLabel = "Senha atual"
        )
        ProfileField(
            label = "Nova senha",
            value = state.newPasswordInput,
            onValueChange = viewModel::onNewPasswordChange,
            isPassword = true,
            semanticsLabel = "Nova senha"
        )
        val length = state.newPasswordInput.length
        Text(
            text = if (length in 12..128) {
                "Comprimento: ${length} caracteres (dentro da política do servidor)."
            } else {
                "A nova senha precisa de 12 a 128 caracteres (atual: $length)."
            },
            style = MaterialTheme.typography.bodySmall,
            color = if (length in 12..128) {
                MaterialTheme.colorScheme.onSurfaceVariant
            } else {
                MaterialTheme.colorScheme.error
            },
            modifier = Modifier.padding(top = 4.dp)
        )
        Spacer(modifier = Modifier.height(8.dp))
        Button(
            onClick = viewModel::changePassword,
            enabled = state.passwordChangeState !is PasswordChangeState.Saving,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
                .semantics { contentDescription = "Trocar a senha" }
        ) {
            Text(
                if (state.passwordChangeState is PasswordChangeState.Saving) {
                    "Alterando…"
                } else {
                    "Alterar senha"
                }
            )
        }
        when (val pw = state.passwordChangeState) {
            is PasswordChangeState.WrongCurrent -> InlineMessage(
                pw.message, viewModel::dismissPasswordResult, isError = true
            )
            is PasswordChangeState.PolicyRejected -> InlineMessage(
                pw.message, viewModel::dismissPasswordResult, isError = true
            )
            is PasswordChangeState.Failed -> InlineMessage(
                pw.message, viewModel::dismissPasswordResult, isError = true
            )
            else -> Unit
        }
    }
}

@Composable
private fun TwoFactorSection(state: ProfileUiState.Loaded, viewModel: ProfileViewModel) {
    SectionCard("Autenticação em duas etapas (2FA)") {
        Text(
            text = if (state.twoFactorEnabled) {
                "Status: ativa para esta conta."
            } else {
                "Status: desativada. Ativar exige escanear o código com um " +
                    "aplicativo autenticador e confirmar com um código."
            },
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = 4.dp)
        )
        when (val twoFactor = state.twoFactor) {
            TwoFactorUiState.Idle -> {
                if (!state.twoFactorEnabled) {
                    Spacer(modifier = Modifier.height(8.dp))
                    Button(
                        onClick = viewModel::startTwoFactorSetup,
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 48.dp)
                            .semantics { contentDescription = "Ativar 2FA: gerar segredo e código" }
                    ) {
                        Text("Ativar 2FA")
                    }
                }
            }
            TwoFactorUiState.Working -> Text(
                text = "Processando…",
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.padding(top = 8.dp)
            )
            is TwoFactorUiState.SetupReady -> SetupReadyContent(twoFactor, state, viewModel)
            TwoFactorUiState.Enabled -> {
                Spacer(modifier = Modifier.height(8.dp))
                OutlinedButton(
                    onClick = viewModel::requestDisableTwoFactor,
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 48.dp)
                        .semantics { contentDescription = "Desativar 2FA" }
                ) {
                    Text("Desativar 2FA")
                }
            }
            is TwoFactorUiState.AlreadyEnabled -> InlineMessage(
                twoFactor.message,
                viewModel::cancelTwoFactorSetup,
                isError = true
            )
            is TwoFactorUiState.Failed -> InlineMessage(
                twoFactor.message,
                viewModel::cancelTwoFactorSetup,
                isError = true
            )
        }
    }
}

@Composable
private fun SetupReadyContent(
    setup: TwoFactorUiState.SetupReady,
    state: ProfileUiState.Loaded,
    viewModel: ProfileViewModel
) {
    val clipboard = LocalClipboardManager.current
    val qrBitmap = rememberQrBitmap(setup.qrCodeDataUrl)
    Spacer(modifier = Modifier.height(8.dp))
    if (setup.qrAvailable && qrBitmap != null) {
        Image(
            bitmap = qrBitmap,
            contentDescription = "Código QR para configurar o 2FA no aplicativo autenticador",
            modifier = Modifier.size(220.dp)
        )
    } else {
        Text(
            text = "Não foi possível exibir o código QR. Use a chave manual abaixo:",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.error,
            modifier = Modifier.padding(top = 4.dp)
        )
    }
    Text(
        text = "Chave secreta: ${setup.secret}",
        style = MaterialTheme.typography.bodyMedium,
        fontWeight = FontWeight.SemiBold,
        modifier = Modifier.padding(top = 8.dp)
    )
    setup.otpauthUrl?.let { url ->
        Text(
            text = url,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = 4.dp)
        )
    }
    TextButton(
        onClick = { clipboard.setText(AnnotatedString(setup.secret)) },
        modifier = Modifier
            .heightIn(min = 48.dp)
            .semantics { contentDescription = "Copiar chave secreta do 2FA" }
    ) {
        Text("Copiar chave secreta")
    }
    setup.errorMessage?.let { errorText ->
        Text(
            text = errorText,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.error,
            modifier = Modifier.padding(top = 8.dp)
        )
    }
    ProfileField(
        label = "Código de 6 dígitos do aplicativo",
        value = state.twoFactorTokenInput,
        onValueChange = viewModel::onTwoFactorTokenChange,
        semanticsLabel = "Código TOTP de seis dígitos"
    )
    ProfileField(
        label = "Sua senha (para confirmar)",
        value = state.twoFactorPasswordInput,
        onValueChange = viewModel::onTwoFactorPasswordChange,
        isPassword = true,
        semanticsLabel = "Senha para confirmar a ativação do 2FA"
    )
    Spacer(modifier = Modifier.height(8.dp))
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedButton(
            onClick = viewModel::cancelTwoFactorSetup,
            modifier = Modifier
                .weight(1f)
                .heightIn(min = 48.dp)
                .semantics { contentDescription = "Cancelar ativação do 2FA" }
        ) {
            Text("Cancelar ativação")
        }
        Button(
            onClick = viewModel::verifyTwoFactor,
            modifier = Modifier
                .weight(1f)
                .heightIn(min = 48.dp)
                .semantics { contentDescription = "Confirmar e ativar o 2FA" }
        ) {
            Text("Ativar")
        }
    }
}

@Composable
private fun rememberQrBitmap(dataUrl: String?) =
    remember(dataUrl) {
        try {
            val base64 = dataUrl?.substringAfter(",", missingDelimiterValue = "") ?: ""
            if (base64.isEmpty()) {
                null
            } else {
                val bytes = Base64.decode(base64, Base64.DEFAULT)
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
            }
        } catch (error: Exception) {
            null
        }
    }

/**
 * Perfil › Notificacoes (M7): status honesto sem prometer entrega ponta a
 * ponta. Re-pedir a permissao so pelo botao explicito; negacao permanente
 * (“nao perguntar de novo”) cai para os Ajustes do sistema.
 */
@Composable
private fun NotificationsSection(pushViewModel: PushViewModel) {
    val pushState by pushViewModel.uiState.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val activity = context as? Activity
    val systemGranted = Build.VERSION.SDK_INT < 33 ||
        ContextCompat.checkSelfPermission(
            context, Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED

    LaunchedEffect(systemGranted) {
        if (systemGranted && pushState.permissionGranted != true) {
            pushViewModel.onPermissionResult(true)
        }
    }

    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        pushViewModel.markPrimingShown()
        pushViewModel.onPermissionResult(granted)
    }

    val status = pushState.displayStatus(Build.VERSION.SDK_INT)
    SectionCard("Notificações") {
        val statusText = when (status) {
            PushDisplayStatus.Unavailable ->
                "Indisponíveis neste aparelho (configuração FCM ausente)."
            PushDisplayStatus.PermissionDenied ->
                "Desativadas (permissão do sistema negada)."
            PushDisplayStatus.Active ->
                "Ativas: este aparelho está registrado para alertas do WattFlow."
            PushDisplayStatus.NotDetermined ->
                "Não ativadas neste aparelho ainda."
            PushDisplayStatus.RegisterError -> when (val error = pushState.registerError) {
                PushRegisterError.DeviceLimit ->
                    "Limite de aparelhos atingido (10). Remova o registro de outro aparelho e tente de novo."
                is PushRegisterError.RateLimited ->
                    "Muitas tentativas de registro. Tente novamente em instantes."
                is PushRegisterError.Failed -> error.message
                null -> "Erro no registro de notificações."
            }
        }
        Text(
            text = statusText,
            style = MaterialTheme.typography.bodyMedium,
            color = if (status == PushDisplayStatus.RegisterError ||
                status == PushDisplayStatus.PermissionDenied
            ) {
                MaterialTheme.colorScheme.error
            } else {
                MaterialTheme.colorScheme.onSurfaceVariant
            },
            modifier = Modifier.padding(top = 4.dp)
        )
        when (status) {
            PushDisplayStatus.PermissionDenied, PushDisplayStatus.NotDetermined -> {
                Spacer(modifier = Modifier.height(8.dp))
                Button(
                    onClick = {
                        if (systemGranted) {
                            pushViewModel.onPermissionResult(true)
                        } else if (Build.VERSION.SDK_INT >= 33) {
                            val permanentlyDenied =
                                pushState.permissionGranted == false &&
                                    !(activity?.shouldShowRequestPermissionRationale(
                                        Manifest.permission.POST_NOTIFICATIONS
                                    ) ?: true)
                            if (permanentlyDenied) {
                                context.startActivity(
                                    Intent(
                                        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                        Uri.fromParts("package", context.packageName, null)
                                    )
                                )
                            } else {
                                permissionLauncher.launch(
                                    Manifest.permission.POST_NOTIFICATIONS
                                )
                            }
                        }
                    },
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 48.dp)
                        .semantics { contentDescription = "Ativar notificações" }
                ) {
                    Text("Ativar notificações")
                }
            }
            PushDisplayStatus.RegisterError -> {
                Spacer(modifier = Modifier.height(8.dp))
                OutlinedButton(
                    onClick = pushViewModel::retryRegistration,
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 48.dp)
                        .semantics { contentDescription = "Tentar registrar de novo as notificações" }
                ) {
                    Text("Tentar registrar de novo")
                }
            }
            else -> Unit
        }
    }
}

@Composable
private fun SessionsSection(state: ProfileUiState.Loaded, viewModel: ProfileViewModel) {
    SectionCard("Sessões conectadas") {
        when (val sessions = state.sessions) {
            SessionsUiState.Loading -> Text(
                text = "Carregando sessões…",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 6.dp)
            )
            SessionsUiState.Unavailable -> Text(
                text = "A lista de sessões não está disponível no servidor nesta versão.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 6.dp)
            )
            is SessionsUiState.Failed -> Column {
                Text(
                    text = sessions.message,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.error,
                    modifier = Modifier.padding(top = 6.dp)
                )
                TextButton(
                    onClick = viewModel::retrySessions,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Tentar de novo")
                }
            }
            is SessionsUiState.Ready -> {
                if (sessions.sessions.isEmpty()) {
                    Text(
                        text = "Nenhuma sessão encontrada.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(top = 6.dp)
                    )
                }
                sessions.sessions.forEach { session ->
                    SessionRow(session, state, viewModel)
                }
                Spacer(modifier = Modifier.height(4.dp))
                OutlinedButton(
                    onClick = viewModel::requestRevokeOthers,
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(min = 48.dp)
                        .semantics { contentDescription = "Encerrar todas as outras sessões" }
                ) {
                    Text("Encerrar outras sessões")
                }
            }
        }
        state.sessionsMessage?.let { message ->
            InlineMessage(message, viewModel::dismissSessionsMessage)
        }
    }
}

@Composable
private fun SessionRow(
    session: SessionItemDto,
    state: ProfileUiState.Loaded,
    viewModel: ProfileViewModel
) {
    val busy = state.sessionBusyId == session.id
    Column(modifier = Modifier.padding(top = 10.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = session.userAgent?.takeIf { it.isNotBlank() } ?: "Sessão",
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.SemiBold
                )
                Text(
                    text = buildString {
                        append(session.ip ?: "IP não registrado")
                        append(" · desde ")
                        append(PtBrFormatters.isoDatePtBr(session.createdAt))
                        append(" · visto ")
                        append(PtBrFormatters.isoDatePtBr(session.lastSeenAt))
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                if (session.isCurrent == true) {
                    Text(
                        text = "Esta sessão (atual)",
                        style = MaterialTheme.typography.bodySmall,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.primary
                    )
                }
            }
            if (session.isCurrent != true) {
                TextButton(
                    onClick = { viewModel.requestRevoke(session) },
                    enabled = !busy,
                    modifier = Modifier
                        .heightIn(min = 48.dp)
                        .semantics { contentDescription = "Encerrar sessão" }
                ) {
                    Text(if (busy) "Encerrando…" else "Encerrar")
                }
            }
        }
    }
}

@Composable
private fun LogoutAllSection(state: ProfileUiState.Loaded, viewModel: ProfileViewModel) {
    SectionCard("Sessões") {
        Text(
            text = "Encerra todas as sessões desta conta (este aparelho, navegador " +
                "e demais dispositivos) e volta à tela de entrada.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = 4.dp)
        )
        Spacer(modifier = Modifier.height(8.dp))
        OutlinedButton(
            onClick = viewModel::requestLogoutAll,
            enabled = state.logoutAllState !is ProfileSaveState.Saving,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
                .semantics { contentDescription = "Encerrar todas as sessões e sair" }
        ) {
            Text(
                if (state.logoutAllState is ProfileSaveState.Saving) {
                    "Encerrando…"
                } else {
                    "Encerrar todas as sessões e sair"
                }
            )
        }
        (state.logoutAllState as? ProfileSaveState.Failed)?.let { failed ->
            InlineMessage(failed.message, viewModel::cancelLogoutAll, isError = true)
        }
    }
}

@Composable
private fun Dialogs(state: ProfileUiState.Loaded, viewModel: ProfileViewModel) {
    if (state.passwordChangeState is PasswordChangeState.Changed) {
        AlertDialog(
            onDismissRequest = {},
            title = { Text("Senha alterada") },
            text = {
                Text("Sua senha foi alterada com sucesso. Entre novamente com a nova senha.")
            },
            confirmButton = {
                TextButton(
                    onClick = viewModel::confirmPasswordChangedLogout,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Entrar novamente")
                }
            }
        )
    }

    if (state.confirmingDisable2fa) {
        AlertDialog(
            onDismissRequest = viewModel::cancelDisableTwoFactor,
            title = { Text("Desativar o 2FA?") },
            text = {
                Column {
                    Text("A conta volta a aceitar entrada só com a senha.")
                    ProfileField(
                        label = "Sua senha (para confirmar)",
                        value = state.twoFactorPasswordInput,
                        onValueChange = viewModel::onTwoFactorPasswordChange,
                        isPassword = true,
                        semanticsLabel = "Senha para confirmar a desativação do 2FA"
                    )
                }
            },
            confirmButton = {
                TextButton(
                    onClick = viewModel::confirmDisableTwoFactor,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Desativar")
                }
            },
            dismissButton = {
                TextButton(
                    onClick = viewModel::cancelDisableTwoFactor,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Cancelar")
                }
            }
        )
    }

    val revokeTarget = state.confirmingRevokeId?.let { id ->
        (state.sessions as? SessionsUiState.Ready)?.sessions?.firstOrNull { it.id == id }
    }
    if (revokeTarget != null) {
        AlertDialog(
            onDismissRequest = viewModel::cancelRevoke,
            title = { Text("Encerrar esta sessão?") },
            text = {
                Text(
                    "Encerrar a sessão ${revokeTarget.userAgent ?: ""} " +
                        "(${revokeTarget.ip ?: "IP não registrado"})?"
                )
            },
            confirmButton = {
                TextButton(
                    onClick = viewModel::confirmRevoke,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Encerrar")
                }
            },
            dismissButton = {
                TextButton(
                    onClick = viewModel::cancelRevoke,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Cancelar")
                }
            }
        )
    }

    if (state.confirmingRevokeAll) {
        AlertDialog(
            onDismissRequest = viewModel::cancelRevokeOthers,
            title = { Text("Encerrar outras sessões?") },
            text = {
                Text("Todas as sessões exceto esta serão encerradas. Você continuará conectado aqui.")
            },
            confirmButton = {
                TextButton(
                    onClick = viewModel::confirmRevokeOthers,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Encerrar outras")
                }
            },
            dismissButton = {
                TextButton(
                    onClick = viewModel::cancelRevokeOthers,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Cancelar")
                }
            }
        )
    }

    if (state.confirmingLogoutAll) {
        AlertDialog(
            onDismissRequest = viewModel::cancelLogoutAll,
            title = { Text("Encerrar todas as sessões?") },
            text = {
                Text(
                    "Este aparelho, o navegador e todos os demais dispositivos " +
                        "serão desconectados desta conta."
                )
            },
            confirmButton = {
                TextButton(
                    onClick = viewModel::confirmLogoutAll,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Encerrar tudo e sair")
                }
            },
            dismissButton = {
                TextButton(
                    onClick = viewModel::cancelLogoutAll,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) {
                    Text("Cancelar")
                }
            }
        )
    }
}

@Composable
private fun ProfileField(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
    isPassword: Boolean = false,
    semanticsLabel: String = label
) {
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        label = { Text(label) },
        singleLine = true,
        visualTransformation = if (isPassword) PasswordVisualTransformation() else
            androidx.compose.ui.text.input.VisualTransformation.None,
        modifier = Modifier
            .fillMaxWidth()
            .padding(top = 8.dp)
            .semantics { contentDescription = semanticsLabel }
    )
}

@Composable
private fun InlineMessage(message: String, onDismiss: () -> Unit, isError: Boolean = false) {
    Column(modifier = Modifier.padding(top = 8.dp)) {
        Text(
            text = message,
            style = MaterialTheme.typography.bodyMedium,
            color = if (isError) {
                MaterialTheme.colorScheme.error
            } else {
                MaterialTheme.colorScheme.onSurfaceVariant
            }
        )
        TextButton(
            onClick = onDismiss,
            modifier = Modifier.heightIn(min = 48.dp)
        ) {
            Text("Dispensar")
        }
    }
}
