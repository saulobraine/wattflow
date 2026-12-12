package app.wattflow.android.ui.login

import android.app.Activity
import android.view.WindowManager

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
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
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
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.wattflow.android.data.repository.SessionState

/**
 * Login + TOTP do M1 (somente leitura alem de auth). Estados: credenciais,
 * verificacao em duas etapas, erro inline persistente, 429 com cooldown
 * visivel e contagem, loading no botao. Sem "esqueci a senha" e sem passkey:
 * controles que so negam ajuda saem do MVP (inventario UX SS3.1).
 */
@Composable
fun LoginScreen(
    onAuthenticated: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: LoginViewModel = hiltViewModel(),
    onOpenRegister: () -> Unit = {},
    prefillEmail: String = "",
    registeredNotice: Boolean = false
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    var passwordVisible by remember { mutableStateOf(false) }

    // N7: senha fora de recents/screenshots enquanto o login esta na tela.
    val activity = LocalContext.current as? Activity
    DisposableEffect(Unit) {
        activity?.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        onDispose {
            activity?.window?.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
    }

    LaunchedEffect(Unit) {
        // A navegacao e dirigida pela sessao restaurada/criada, nao pelo clique.
        viewModel.sessionState.collect { session ->
            if (session is SessionState.Authenticated) {
                onAuthenticated()
            }
        }
    }

    // Pos-cadastro M7: volta do registro sem sessao com e-mail + aviso.
    LaunchedEffect(prefillEmail, registeredNotice) {
        if (prefillEmail.isNotBlank()) {
            viewModel.onEmailChange(prefillEmail)
        }
        if (registeredNotice) {
            viewModel.showRegisteredNotice()
        }
    }

    Column(
        modifier = modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        Text(
            text = "WattFlow",
            style = MaterialTheme.typography.headlineLarge,
            color = MaterialTheme.colorScheme.primary
        )
        Text(
            text = "Acesse sua conta para gerenciar seu orquestrador de energia",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = 8.dp, bottom = 24.dp)
        )

        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(20.dp)) {
                if (uiState.registeredNotice) {
                    Text(
                        text = "Conta criada. Entre com a sua senha.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.padding(bottom = 8.dp)
                    )
                    TextButton(
                        onClick = viewModel::dismissRegisteredNotice,
                        modifier = Modifier.heightIn(min = 48.dp)
                    ) {
                        Text("Dispensar")
                    }
                }
                if (uiState.step == LoginStep.Credentials) {
                    OutlinedTextField(
                        value = uiState.email,
                        onValueChange = viewModel::onEmailChange,
                        label = { Text("E-mail") },
                        singleLine = true,
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 56.dp)
                            .semantics { contentDescription = "Endereço de e-mail" },
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.Email,
                            imeAction = ImeAction.Next
                        )
                    )
                    Spacer(modifier = Modifier.height(12.dp))
                    OutlinedTextField(
                        value = uiState.password,
                        onValueChange = viewModel::onPasswordChange,
                        label = { Text("Senha") },
                        singleLine = true,
                        visualTransformation = if (passwordVisible) {
                            VisualTransformation.None
                        } else {
                            PasswordVisualTransformation()
                        },
                        trailingIcon = {
                            // Sem material-icons-extended no scaffold: alternancia
                            // nomeada em texto (alvo >=48dp, leivel pelo TalkBack).
                            TextButton(
                                onClick = { passwordVisible = !passwordVisible },
                                modifier = Modifier.heightIn(min = 48.dp)
                            ) {
                                Text(
                                    text = if (passwordVisible) "Ocultar" else "Mostrar",
                                    modifier = Modifier.semantics {
                                        contentDescription = if (passwordVisible) {
                                            "Ocultar senha"
                                        } else {
                                            "Mostrar senha"
                                        }
                                    }
                                )
                            }
                        },
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 56.dp)
                            .semantics { contentDescription = "Senha" },
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.Password,
                            imeAction = ImeAction.Done
                        ),
                        keyboardActions = KeyboardActions(
                            onDone = { viewModel.submitLogin() }
                        )
                    )
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.padding(top = 4.dp)
                    ) {
                        Checkbox(
                            checked = uiState.rememberMe,
                            onCheckedChange = viewModel::onRememberMeChange,
                            modifier = Modifier.semantics {
                                contentDescription = "Manter conectado"
                            }
                        )
                        Text(
                            text = if (uiState.rememberMe) {
                                "Manter conectado por 30 dias"
                            } else {
                                "Manter conectado por 1 dia"
                            },
                            style = MaterialTheme.typography.bodyMedium
                        )
                    }
                } else {
                    Text(
                        text = "Verificação em duas etapas (2FA)",
                        style = MaterialTheme.typography.titleMedium
                    )
                    Text(
                        text = "Informe o código de 6 dígitos do seu autenticador.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(top = 6.dp, bottom = 14.dp)
                    )
                    OutlinedTextField(
                        value = uiState.totpCode,
                        onValueChange = viewModel::onTotpCodeChange,
                        label = { Text("Código de 6 dígitos") },
                        singleLine = true,
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 56.dp)
                            .semantics { contentDescription = "Código de verificação de 6 dígitos" },
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.NumberPassword,
                            imeAction = ImeAction.Done
                        ),
                        keyboardActions = KeyboardActions(
                            onDone = { viewModel.submitTotp() }
                        )
                    )
                    TextButton(
                        onClick = viewModel::backToCredentials,
                        enabled = !uiState.isSubmitting
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                            contentDescription = null,
                            modifier = Modifier.size(18.dp)
                        )
                        Text("Voltar ao login", modifier = Modifier.padding(start = 6.dp))
                    }
                }

                uiState.errorMessage?.let { message ->
                    Spacer(modifier = Modifier.height(12.dp))
                    Text(
                        text = message,
                        color = MaterialTheme.colorScheme.error,
                        style = MaterialTheme.typography.bodyMedium,
                        modifier = Modifier.semantics {
                            contentDescription = "Erro: $message"
                        }
                    )
                }
                if (uiState.cooldownSeconds > 0) {
                    Spacer(modifier = Modifier.height(8.dp))
                    Text(
                        text = "Aguarde ${uiState.cooldownSeconds}s para tentar novamente.",
                        color = MaterialTheme.colorScheme.error,
                        style = MaterialTheme.typography.bodyMedium
                    )
                }

                Spacer(modifier = Modifier.height(20.dp))
                if (uiState.step == LoginStep.Credentials) {
                    Button(
                        onClick = viewModel::submitLogin,
                        enabled = uiState.canSubmitCredentials,
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 48.dp)
                            .semantics { contentDescription = "Entrar no WattFlow" }
                    ) {
                        if (uiState.isSubmitting) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(18.dp),
                                color = MaterialTheme.colorScheme.onPrimary
                            )
                            Text(
                                "Entrando...",
                                modifier = Modifier.padding(start = 8.dp)
                            )
                        } else {
                            Text("Entrar")
                        }
                    }
                    TextButton(
                        onClick = onOpenRegister,
                        enabled = !uiState.isSubmitting,
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 48.dp)
                            .semantics { contentDescription = "Criar uma nova conta" }
                    ) {
                        Text("Criar conta")
                    }
                } else {
                    Button(
                        onClick = viewModel::submitTotp,
                        enabled = uiState.canSubmitTotp,
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 48.dp)
                            .semantics {
                                contentDescription = "Verificar código e entrar"
                            }
                    ) {
                        if (uiState.isSubmitting) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(18.dp),
                                color = MaterialTheme.colorScheme.onPrimary
                            )
                            Text(
                                "Verificando...",
                                modifier = Modifier.padding(start = 8.dp)
                            )
                        } else {
                            Text("Verificar e entrar")
                        }
                    }
                }
            }
        }
    }
}
