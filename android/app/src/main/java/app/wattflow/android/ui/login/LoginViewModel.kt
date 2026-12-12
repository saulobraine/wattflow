package app.wattflow.android.ui.login

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.wattflow.android.core.network.AppError
import app.wattflow.android.core.time.WattFlowClock
import app.wattflow.android.data.repository.LoginOutcome
import app.wattflow.android.data.repository.SessionRepository
import app.wattflow.android.data.repository.SessionState
import dagger.hilt.android.lifecycle.HiltViewModel
import java.util.concurrent.atomic.AtomicBoolean
import javax.inject.Inject
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class LoginStep {
    Credentials,
    Totp
}

data class LoginUiState(
    val email: String = "",
    val password: String = "",
    val rememberMe: Boolean = true,
    val step: LoginStep = LoginStep.Credentials,
    val totpCode: String = "",
    val isSubmitting: Boolean = false,
    val errorMessage: String? = null,
    val rateLimitedUntilMs: Long? = null,
    val nowMs: Long = 0,
    /** Aviso pos-cadastro M7: "conta criada" volta do registro sem sessao. */
    val registeredNotice: Boolean = false
) {
    val cooldownSeconds: Int
        get() {
            val until = rateLimitedUntilMs ?: return 0
            val remainingMs = until - nowMs
            return if (remainingMs <= 0) 0 else ((remainingMs + 999) / 1000).toInt()
        }

    val canSubmitCredentials: Boolean
        get() = !isSubmitting && cooldownSeconds == 0 &&
            email.isNotBlank() && password.isNotEmpty()

    val canSubmitTotp: Boolean
        get() = !isSubmitting && cooldownSeconds == 0 && totpCode.length == 6
}

/**
 * Login em duas etapas com trava de voo real (plano SS4): o segundo toque/Enter
 * durante um voo retorna imediatamente pela guarda atomica - o `disabled` do
 * botao e so consequencia visual. 429 entra em cooldown visivel respeitando
 * `Retry-After` (padrao de 30s quando ausente), sem retry automatico.
 * O `challengeToken` vive so neste ViewModel, nunca em rota/log/persistencia.
 */
@HiltViewModel
class LoginViewModel @Inject constructor(
    private val sessionRepository: SessionRepository,
    private val clock: WattFlowClock
) : ViewModel() {

    private val _uiState = MutableStateFlow(LoginUiState(nowMs = clock.nowMs()))
    val uiState: StateFlow<LoginUiState> = _uiState.asStateFlow()

    /** A tela navega quando a sessao vira [SessionState.Authenticated]. */
    val sessionState: StateFlow<SessionState> = sessionRepository.state

    private val inFlight = AtomicBoolean(false)

    @Volatile
    private var challengeToken: String? = null

    private var cooldownJob: kotlinx.coroutines.Job? = null

    /**
     * Contagem do cooldown apenas enquanto ele existe: ticker finito que morre
     * ao expirar (nunca um loop infinito de viewModelScope).
     */
    private fun startCooldownTicker(untilMs: Long) {
        cooldownJob?.cancel()
        cooldownJob = viewModelScope.launch {
            while (clock.nowMs() < untilMs) {
                delay(500)
                _uiState.update { it.copy(nowMs = clock.nowMs()) }
            }
            _uiState.update { it.copy(nowMs = clock.nowMs()) }
        }
    }

    /** Pos-cadastro (M7): a tela semeia aviso + e-mail vindo da rota. */
    fun showRegisteredNotice() {
        _uiState.update { it.copy(registeredNotice = true) }
    }

    fun dismissRegisteredNotice() {
        _uiState.update { it.copy(registeredNotice = false) }
    }

    fun onEmailChange(value: String) {
        _uiState.update { it.copy(email = value, errorMessage = null) }
    }

    fun onPasswordChange(value: String) {
        _uiState.update { it.copy(password = value, errorMessage = null) }
    }

    fun onRememberMeChange(value: Boolean) {
        _uiState.update { it.copy(rememberMe = value) }
    }

    fun onTotpCodeChange(value: String) {
        val digits = value.filter { it.isDigit() }.take(6)
        _uiState.update { it.copy(totpCode = digits, errorMessage = null) }
    }

    fun submitLogin() {
        val current = _uiState.value
        if (current.cooldownSeconds > 0) return
        if (!inFlight.compareAndSet(false, true)) return
        _uiState.update { it.copy(isSubmitting = true, errorMessage = null) }
        viewModelScope.launch {
            try {
                when (val outcome = sessionRepository.login(
                    email = current.email.trim(),
                    password = current.password,
                    rememberMe = current.rememberMe
                )) {
                    is LoginOutcome.Authenticated -> {
                        // Navegacao e dirigida pelo SessionState no NavHost/Splash.
                        challengeToken = null
                    }
                    is LoginOutcome.TotpRequired -> {
                        challengeToken = outcome.challengeToken
                        _uiState.update {
                            it.copy(
                                step = LoginStep.Totp,
                                password = "",
                                totpCode = ""
                            )
                        }
                    }
                    is LoginOutcome.Failure -> applyFailure(outcome.error)
                }
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                applyFailure(AppError.Unknown(error))
            } finally {
                inFlight.set(false)
                _uiState.update { it.copy(isSubmitting = false) }
            }
        }
    }

    fun submitTotp() {
        val challenge = challengeToken ?: return
        val current = _uiState.value
        if (current.totpCode.length != 6) return
        if (current.cooldownSeconds > 0) return
        if (!inFlight.compareAndSet(false, true)) return
        _uiState.update { it.copy(isSubmitting = true, errorMessage = null) }
        viewModelScope.launch {
            try {
                when (val outcome = sessionRepository.loginTwoFactor(
                    challengeToken = challenge,
                    code = current.totpCode,
                    rememberMe = current.rememberMe
                )) {
                    is LoginOutcome.Authenticated -> {
                        challengeToken = null
                    }
                    is LoginOutcome.TotpRequired -> {
                        applyFailure(
                            AppError.BusinessFailure("Código recusado. Tente novamente.")
                        )
                    }
                    is LoginOutcome.Failure -> applyFailure(outcome.error)
                }
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                applyFailure(AppError.Unknown(error))
            } finally {
                inFlight.set(false)
                _uiState.update { it.copy(isSubmitting = false) }
            }
        }
    }

    /** Voltar ao login: limpa desafio, codigo e erro (padrao web). */
    fun backToCredentials() {
        if (inFlight.get()) return
        challengeToken = null
        _uiState.update {
            it.copy(
                step = LoginStep.Credentials,
                totpCode = "",
                errorMessage = null
            )
        }
    }

    private fun applyFailure(error: AppError) {
        val now = clock.nowMs()
        val cooldownUntil = if (error is AppError.RateLimited) {
            val seconds = error.retryAfterSeconds ?: DEFAULT_RATE_LIMIT_SECONDS
            now + seconds.coerceAtLeast(1) * 1000L
        } else {
            null
        }
        _uiState.update { current ->
            current.copy(
                errorMessage = error.message ?: "Erro ao entrar.",
                rateLimitedUntilMs = cooldownUntil ?: current.rateLimitedUntilMs,
                nowMs = now
            )
        }
        if (cooldownUntil != null) {
            startCooldownTicker(cooldownUntil)
        }
    }

    private companion object {
        const val DEFAULT_RATE_LIMIT_SECONDS = 30
    }
}
