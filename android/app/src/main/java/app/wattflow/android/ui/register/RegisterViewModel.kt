package app.wattflow.android.ui.register

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.wattflow.android.core.network.AppError
import app.wattflow.android.core.time.WattFlowClock
import app.wattflow.android.data.repository.RegisterOutcome
import app.wattflow.android.data.repository.SessionRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import java.util.concurrent.atomic.AtomicBoolean
import javax.inject.Inject
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** Erros nomeados do cadastro (freeze F9A §5) — a mensagem do servidor manda. */
sealed interface RegisterErrorState {
    /** 403: flag ALLOW_PUBLIC_REGISTRATION desligada. */
    data object RegistrationDisabled : RegisterErrorState
    /** 409: e-mail duplicado. */
    data object EmailInUse : RegisterErrorState
    /** 400: senha fora da politica ou e-mail invalido (mensagem do VO). */
    data class PolicyRejected(val message: String) : RegisterErrorState
    data class RateLimited(val untilMs: Long) : RegisterErrorState
    data class Failed(val message: String) : RegisterErrorState
}

sealed interface RegisterNavigation {
    /** 201 sem par mobile: volta ao Login com o e-mail pre-preenchido. */
    data class OpenLogin(val prefillEmail: String) : RegisterNavigation
    /** 201 com par mobile: sessao estabelecida como no login normal. */
    data object OpenDashboard : RegisterNavigation
}

data class RegisterUiState(
    val fullName: String = "",
    val email: String = "",
    val password: String = "",
    val isSubmitting: Boolean = false,
    val error: RegisterErrorState? = null,
    val navigation: RegisterNavigation? = null
) {
    val canSubmit: Boolean
        get() = !isSubmitting && email.isNotBlank() && password.isNotEmpty()
}

/**
 * Cadastro M7: trava de voo real (duplo toque = 1 POST), offline nunca
 * enfileira (erro nomeado com retry manual), 429 respeita Retry-After.
 * Senha nunca em log; campo limpo ao concluir qualquer desfecho.
 */
@HiltViewModel
class RegisterViewModel @Inject constructor(
    private val sessionRepository: SessionRepository,
    private val clock: WattFlowClock
) : ViewModel() {

    private val _uiState = MutableStateFlow(RegisterUiState())
    val uiState: StateFlow<RegisterUiState> = _uiState.asStateFlow()

    private val inFlight = AtomicBoolean(false)

    fun onFullNameChange(value: String) {
        _uiState.update { it.copy(fullName = value, error = null) }
    }

    fun onEmailChange(value: String) {
        _uiState.update { it.copy(email = value, error = null) }
    }

    fun onPasswordChange(value: String) {
        _uiState.update { it.copy(password = value, error = null) }
    }

    fun submit() {
        val current = _uiState.value
        if (!current.canSubmit) return
        if (!inFlight.compareAndSet(false, true)) return
        _uiState.update { it.copy(isSubmitting = true, error = null) }
        viewModelScope.launch {
            try {
                when (val outcome = sessionRepository.register(
                    email = current.email.trim(),
                    password = current.password,
                    fullName = current.fullName.trim().ifBlank { null }
                )) {
                    is RegisterOutcome.SessionEstablished -> _uiState.update {
                        it.copy(navigation = RegisterNavigation.OpenDashboard, password = "")
                    }
                    is RegisterOutcome.Created -> _uiState.update {
                        it.copy(
                            navigation = RegisterNavigation.OpenLogin(outcome.email),
                            password = ""
                        )
                    }
                    is RegisterOutcome.Failure -> _uiState.update {
                        it.copy(error = mapFailure(outcome), password = "")
                    }
                }
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                _uiState.update {
                    it.copy(
                        error = RegisterErrorState.Failed("Não foi possível concluir o cadastro."),
                        password = ""
                    )
                }
            } finally {
                inFlight.set(false)
                _uiState.update { it.copy(isSubmitting = false) }
            }
        }
    }

    fun consumeNavigation() {
        _uiState.update { it.copy(navigation = null) }
    }

    private fun mapFailure(outcome: RegisterOutcome.Failure): RegisterErrorState =
        when {
            outcome.httpCode == 403 -> RegisterErrorState.RegistrationDisabled
            outcome.httpCode == 409 || outcome.error is AppError.Conflict409 ->
                RegisterErrorState.EmailInUse
            outcome.error is AppError.RateLimited -> RegisterErrorState.RateLimited(
                clock.nowMs() + (outcome.error.retryAfterSeconds ?: 60) * 1000L
            )
            outcome.error is AppError.Validation -> RegisterErrorState.PolicyRejected(
                outcome.error.message ?: "Dados inválidos."
            )
            else -> RegisterErrorState.Failed(
                outcome.error.message ?: "Não foi possível concluir o cadastro."
            )
        }
}
