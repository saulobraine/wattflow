package app.wattflow.android.ui.register

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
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
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle

/**
 * Criar conta (M7, freeze F9A §5): nome opcional, e-mail e senha com
 * checklist factual 12-128 visivel. 403/409/400/429 nomeados; sucesso sem
 * par mobile volta ao Login com o e-mail pre-preenchido; com par, a sessao
 * e estabelecida e o usuario entra no Dashboard.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RegisterScreen(
    onBack: () -> Unit,
    onRegisteredToLogin: (String) -> Unit,
    onSessionEstablished: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: RegisterViewModel = hiltViewModel()
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()

    LaunchedEffect(uiState.navigation) {
        when (val navigation = uiState.navigation) {
            is RegisterNavigation.OpenLogin -> {
                viewModel.consumeNavigation()
                onRegisteredToLogin(navigation.prefillEmail)
            }
            RegisterNavigation.OpenDashboard -> {
                viewModel.consumeNavigation()
                onSessionEstablished()
            }
            null -> Unit
        }
    }

    Scaffold(
        modifier = modifier,
        topBar = {
            TopAppBar(
                title = { Text("Criar conta") },
                navigationIcon = {
                    IconButton(
                        onClick = onBack,
                        modifier = Modifier.semantics {
                            contentDescription = "Voltar ao entrar"
                        }
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                            contentDescription = "Voltar ao entrar"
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
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp)) {
                    RegisterField(
                        label = "Nome completo (opcional)",
                        value = uiState.fullName,
                        onValueChange = viewModel::onFullNameChange,
                        semanticsLabel = "Nome completo opcional"
                    )
                    RegisterField(
                        label = "Email",
                        value = uiState.email,
                        onValueChange = viewModel::onEmailChange,
                        semanticsLabel = "Email para a nova conta"
                    )
                    RegisterField(
                        label = "Senha",
                        value = uiState.password,
                        onValueChange = viewModel::onPasswordChange,
                        isPassword = true,
                        semanticsLabel = "Senha da nova conta"
                    )
                    val length = uiState.password.length
                    Text(
                        text = if (length in 12..128) {
                            "Comprimento: $length caracteres (dentro da política do servidor)."
                        } else {
                            "A senha precisa de 12 a 128 caracteres (atual: $length)."
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = if (length in 12..128) {
                            MaterialTheme.colorScheme.onSurfaceVariant
                        } else {
                            MaterialTheme.colorScheme.error
                        },
                        modifier = Modifier.padding(top = 6.dp)
                    )
                    Spacer(modifier = Modifier.height(12.dp))
                    Button(
                        onClick = viewModel::submit,
                        enabled = uiState.canSubmit,
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 48.dp)
                            .semantics { contentDescription = "Criar a conta" }
                    ) {
                        Text(if (uiState.isSubmitting) "Criando…" else "Criar conta")
                    }
                    ErrorText(uiState.error)
                }
            }
            Text(
                text = "Ao criar a conta, voce entra com email e senha na proxima tela.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun ErrorText(error: RegisterErrorState?) {
    val message = when (error) {
        RegisterErrorState.RegistrationDisabled ->
            "O cadastro público de novas contas está desativado no momento."
        RegisterErrorState.EmailInUse ->
            "Este email já está em uso. Entre com a sua senha."
        is RegisterErrorState.PolicyRejected -> error.message
        is RegisterErrorState.RateLimited ->
            "Muitas tentativas. Aguarde antes de tentar novamente."
        is RegisterErrorState.Failed -> error.message
        null -> return
    }
    Text(
        text = message,
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.error,
        modifier = Modifier.padding(top = 12.dp)
    )
}

@Composable
private fun RegisterField(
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
