package app.wattflow.android.ui.profile

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.wattflow.android.core.network.AppError
import app.wattflow.android.core.push.PushRepository
import app.wattflow.android.core.network.toAppError
import app.wattflow.android.data.remote.api.AuthApi
import app.wattflow.android.data.remote.api.ProfileApi
import app.wattflow.android.data.remote.dto.ProfileDataDto
import app.wattflow.android.data.remote.dto.SessionItemDto
import app.wattflow.android.data.remote.dto.TwoFactorRequestDto
import app.wattflow.android.data.repository.SessionRepository
import app.wattflow.android.data.repository.SessionState
import dagger.hilt.android.lifecycle.HiltViewModel
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import javax.inject.Inject
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import retrofit2.HttpException

/** Erros nomeados das secoes — o servidor e a verdade (status + corpo). */
sealed interface ProfileSaveState {
    data object Idle : ProfileSaveState
    data object Saving : ProfileSaveState
    data object Saved : ProfileSaveState

    /** Email mudou sem a senha atual (o servidor responde 400; pre-checagem local espelha). */
    data class EmailNeedsPassword(val message: String) : ProfileSaveState

    /** Senha atual errada (401). */
    data class WrongPassword(val message: String) : ProfileSaveState

    /** Email ja em uso (409). */
    data class EmailInUse(val message: String) : ProfileSaveState
    data class Failed(val message: String) : ProfileSaveState
}

sealed interface PasswordChangeState {
    data object Idle : PasswordChangeState
    data object Saving : PasswordChangeState

    /** Sucesso: mostra o aviso e so entao encerra a sessao local (epoca existente). */
    data object Changed : PasswordChangeState

    /** Senha atual incorreta (400 do servidor): erro inline, sessao intacta. */
    data class WrongCurrent(val message: String) : PasswordChangeState

    /** Checklist factual violada (comprimento 12-128 do servidor). */
    data class PolicyRejected(val message: String) : PasswordChangeState
    data class Failed(val message: String) : PasswordChangeState
}

sealed interface TwoFactorUiState {
    data object Idle : TwoFactorUiState
    data object Working : TwoFactorUiState

    /**
     * SETUP concluido: segredo + url + QR. Falha de VERIFY preserva este
     * estado (F8J) com o erro nomeado em [errorMessage] para retry sem
     * novo SETUP; sai so em sucesso, cancelamento explicito ou SETUP novo.
     */
    data class SetupReady(
        val secret: String,
        val otpauthUrl: String?,
        val qrCodeDataUrl: String?,
        val qrAvailable: Boolean,
        val errorMessage: String? = null
    ) : TwoFactorUiState

    data object Enabled : TwoFactorUiState
    data class AlreadyEnabled(val message: String) : TwoFactorUiState
    data class Failed(val message: String) : TwoFactorUiState
}

sealed interface SessionsUiState {
    data object Loading : SessionsUiState
    data class Ready(val sessions: List<SessionItemDto>) : SessionsUiState

    /** 501 do servidor: recurso nomeado, nao erro generico. */
    data object Unavailable : SessionsUiState
    data class Failed(val message: String) : SessionsUiState
}

sealed interface ProfileUiState {
    data object Loading : ProfileUiState
    data class LoadError(val message: String) : ProfileUiState

    data class Loaded(
        val email: String,
        val fullName: String,
        val twoFactorEnabled: Boolean,
        val createdAt: String?,
        val nameInput: String,
        val emailInput: String,
        val emailPasswordInput: String = "",
        val profileSaveState: ProfileSaveState = ProfileSaveState.Idle,
        val currentPasswordInput: String = "",
        val newPasswordInput: String = "",
        val passwordChangeState: PasswordChangeState = PasswordChangeState.Idle,
        val twoFactor: TwoFactorUiState = TwoFactorUiState.Idle,
        val twoFactorTokenInput: String = "",
        val twoFactorPasswordInput: String = "",
        val confirmingDisable2fa: Boolean = false,
        val sessions: SessionsUiState = SessionsUiState.Loading,
        val sessionBusyId: String? = null,
        val confirmingRevokeAll: Boolean = false,
        val confirmingRevokeId: String? = null,
        val sessionsMessage: String? = null,
        val logoutAllState: ProfileSaveState = ProfileSaveState.Idle,
        val confirmingLogoutAll: Boolean = false
    ) : ProfileUiState {
        val emailChanged: Boolean get() = emailInput.trim() != email
        val nameChanged: Boolean get() = nameInput.trim() != fullName
    }
}

/**
 * Perfil M6 sobre o freeze: email so muda com a senha atual (400/401/409
 * nomeados); trocar a senha encerra a sessao local apos o aviso (caminho
 * epoch-guarded existente); 2FA SETUP gera segredo+QR com fallback de
 * texto copiavel, VERIFY habilita SEM logout, DISABLE exige confirmacao
 * nomeada; sessoes legiveis com 400/404/501 nomeados, epoch na lista e
 * trava por acao; logout global so com confirmacao nomeada. Senhas nunca
 * em log; campos de senha somem do estado ao concluir cada fluxo.
 */
@HiltViewModel
class ProfileViewModel @Inject constructor(
    private val profileApi: ProfileApi,
    private val authApi: AuthApi,
    private val sessionRepository: SessionRepository,
    // Push M7: opcional nos harnesses JVM herdados (sem registro nos CTs antigos).
    private val pushRepository: PushRepository? = null
) : ViewModel() {

    val sessionState: StateFlow<SessionState> = sessionRepository.state

    private val _uiState = MutableStateFlow<ProfileUiState>(ProfileUiState.Loading)
    val uiState: StateFlow<ProfileUiState> = _uiState.asStateFlow()

    private val profileInFlight = AtomicBoolean(false)
    private val passwordInFlight = AtomicBoolean(false)
    private val twoFactorInFlight = AtomicBoolean(false)
    private val sessionsInFlight = AtomicBoolean(false)
    private val sessionsEpoch = AtomicLong(0)

    /**
     * Estado das sessoes fora do Loaded: a lista pode resolver ANTES do
     * perfil e o `copy` em Loading descartaria o Ready (mesmo defeito do
     * loading de saude no M5/F7J). Campo do VM e a fonte; o Loaded espelha.
     */
    @Volatile
    private var sessionsStateField: SessionsUiState = SessionsUiState.Loading

    /**
     * Segredo do SETUP fora do estado: o Working do retry nao pode apagar
     * o SetupReady (F8J). Limpo em sucesso/cancelar/409; trocado a cada
     * SETUP novo bem-sucedido.
     */
    @Volatile
    private var pendingSetup: TwoFactorUiState.SetupReady? = null

    init {
        loadProfile()
        loadSessions()
    }

    // ---------- Perfil ----------

    private fun loadProfile() {
        viewModelScope.launch {
            try {
                val response = profileApi.getProfile()
                val data = response.data
                if (!response.success || data == null) {
                    _uiState.value = ProfileUiState.LoadError(
                        response.message ?: "Não foi possível carregar o perfil."
                    )
                    return@launch
                }
                applyProfile(data)
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                val appError = error.toAppError()
                if (appError is AppError.Unauthorized) sessionRepository.clearSession()
                _uiState.value = ProfileUiState.LoadError(
                    appError.message ?: "Não foi possível carregar o perfil."
                )
            }
        }
    }

    fun retryLoad() = loadProfile()

    private fun applyProfile(data: ProfileDataDto) {
        val previous = _uiState.value as? ProfileUiState.Loaded
        _uiState.value = ProfileUiState.Loaded(
            email = data.email ?: "",
            fullName = data.fullName ?: "",
            twoFactorEnabled = data.twoFactorEnabled ?: false,
            createdAt = data.createdAt,
            nameInput = data.fullName ?: "",
            emailInput = data.email ?: "",
            // Preserva o feedback do salvamento: applyProfile roda logo
            // apos o PATCH e nao pode apagar o Saved recem-setado.
            profileSaveState = previous?.profileSaveState ?: ProfileSaveState.Idle,
            twoFactor = if (data.twoFactorEnabled == true) {
                TwoFactorUiState.Enabled
            } else {
                previous?.twoFactor ?: TwoFactorUiState.Idle
            },
            sessions = sessionsStateField
        )
    }

    fun onNameChange(value: String) {
        _uiState.update {
            (it as? ProfileUiState.Loaded)?.copy(nameInput = value) ?: it
        }
    }

    fun onEmailChange(value: String) {
        _uiState.update {
            (it as? ProfileUiState.Loaded)?.copy(emailInput = value) ?: it
        }
    }

    fun onEmailPasswordChange(value: String) {
        _uiState.update {
            (it as? ProfileUiState.Loaded)?.copy(emailPasswordInput = value) ?: it
        }
    }

    fun saveProfile() {
        val loaded = _uiState.value as? ProfileUiState.Loaded ?: return
        val nameChanged = loaded.nameInput.trim() != loaded.fullName
        val emailChanged = loaded.emailInput.trim() != loaded.email
        if (!nameChanged && !emailChanged) return
        if (emailChanged && loaded.emailPasswordInput.isBlank()) {
            // Espelho local do 400 do servidor: trocar email exige a senha atual.
            _uiState.update {
                (it as? ProfileUiState.Loaded)?.copy(
                    profileSaveState = ProfileSaveState.EmailNeedsPassword(
                        "Trocar o email exige a senha atual."
                    )
                ) ?: it
            }
            return
        }
        if (!profileInFlight.compareAndSet(false, true)) return
        _uiState.update {
            (it as? ProfileUiState.Loaded)?.copy(
                profileSaveState = ProfileSaveState.Saving
            ) ?: it
        }
        viewModelScope.launch {
            try {
                val response = profileApi.updateProfile(
                    app.wattflow.android.data.remote.dto.ProfilePatchRequestDto(
                        fullName = if (nameChanged) loaded.nameInput.trim() else null,
                        email = if (emailChanged) loaded.emailInput.trim() else null,
                        currentPassword = if (emailChanged) {
                            loaded.emailPasswordInput
                        } else {
                            null
                        }
                    )
                )
                if (!response.success || response.data == null) {
                    setProfileSaveState(
                        ProfileSaveState.Failed(
                            response.message ?: "O servidor recusou a alteração."
                        )
                    )
                    return@launch
                }
                setProfileSaveState(ProfileSaveState.Saved)
                applyProfile(response.data)
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                val appError = error.toAppError()
                when (appError) {
                    is AppError.Unauthorized -> {
                        // 401 aqui e senha atual errada (PATCH devolve 401), nao
                        // sessao expirada — a sessao local fica intacta.
                        setProfileSaveState(
                            ProfileSaveState.WrongPassword(
                                appError.message ?: "Senha atual incorreta."
                            )
                        )
                    }
                    is AppError.Conflict409 -> setProfileSaveState(
                        ProfileSaveState.EmailInUse(
                            appError.message ?: "Este email já está em uso."
                        )
                    )
                    is AppError.Validation -> setProfileSaveState(
                        if (appError.errorCode?.contains("password", ignoreCase = true) == true ||
                            (appError.message ?: "").contains("password", ignoreCase = true) ||
                            (appError.message ?: "").contains("senha", ignoreCase = true)
                        ) {
                            ProfileSaveState.EmailNeedsPassword(
                                appError.message ?: "Trocar o email exige a senha atual."
                            )
                        } else {
                            ProfileSaveState.Failed(appError.message ?: "Dados inválidos.")
                        }
                    )
                    else -> setProfileSaveState(
                        ProfileSaveState.Failed(
                            appError.message ?: "Não foi possível salvar o perfil."
                        )
                    )
                }
            } finally {
                profileInFlight.set(false)
                _uiState.update {
                    (it as? ProfileUiState.Loaded)?.copy(emailPasswordInput = "") ?: it
                }
            }
        }
    }

    private fun setProfileSaveState(state: ProfileSaveState) {
        _uiState.update {
            (it as? ProfileUiState.Loaded)?.copy(profileSaveState = state) ?: it
        }
    }

    fun dismissProfileResult() {
        setProfileSaveState(ProfileSaveState.Idle)
    }

    // ---------- Trocar senha ----------

    fun onCurrentPasswordChange(value: String) {
        _uiState.update {
            (it as? ProfileUiState.Loaded)?.copy(currentPasswordInput = value) ?: it
        }
    }

    fun onNewPasswordChange(value: String) {
        _uiState.update {
            (it as? ProfileUiState.Loaded)?.copy(newPasswordInput = value) ?: it
        }
    }

    /** Checklist factual do servidor (RawPassword + schema): comprimento 12-128. */
    fun newPasswordPolicyViolations(): List<String> {
        val newPassword = (_uiState.value as? ProfileUiState.Loaded)?.newPasswordInput ?: ""
        val violations = mutableListOf<String>()
        if (newPassword.length < 12) violations.add("pelo menos 12 caracteres")
        if (newPassword.length > 128) violations.add("no máximo 128 caracteres")
        return violations
    }

    fun changePassword() {
        val loaded = _uiState.value as? ProfileUiState.Loaded ?: return
        val violations = newPasswordPolicyViolations()
        if (violations.isNotEmpty()) {
            _uiState.update {
                (it as? ProfileUiState.Loaded)?.copy(
                    passwordChangeState = PasswordChangeState.PolicyRejected(
                        "A nova senha precisa de ${violations.joinToString(", ")}."
                    )
                ) ?: it
            }
            return
        }
        if (loaded.currentPasswordInput.isBlank()) {
            _uiState.update {
                (it as? ProfileUiState.Loaded)?.copy(
                    passwordChangeState = PasswordChangeState.WrongCurrent(
                        "Digite a senha atual."
                    )
                ) ?: it
            }
            return
        }
        if (!passwordInFlight.compareAndSet(false, true)) return
        _uiState.update {
            (it as? ProfileUiState.Loaded)?.copy(
                passwordChangeState = PasswordChangeState.Saving
            ) ?: it
        }
        viewModelScope.launch {
            try {
                val response = profileApi.changePassword(
                    app.wattflow.android.data.remote.dto.ChangePasswordRequestDto(
                        currentPassword = loaded.currentPasswordInput,
                        newPassword = loaded.newPasswordInput
                    )
                )
                if (!response.success) {
                    setPasswordState(
                        PasswordChangeState.Failed(
                            response.message ?: "O servidor recusou a troca de senha."
                        )
                    )
                    return@launch
                }
                setPasswordState(PasswordChangeState.Changed)
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                val appError = error.toAppError()
                when (appError) {
                    is AppError.Validation -> setPasswordState(
                        PasswordChangeState.WrongCurrent(
                            appError.message ?: "A senha atual digitada está incorreta."
                        )
                    )
                    else -> setPasswordState(
                        PasswordChangeState.Failed(
                            appError.message ?: "Não foi possível trocar a senha."
                        )
                    )
                }
            } finally {
                passwordInFlight.set(false)
                _uiState.update {
                    (it as? ProfileUiState.Loaded)?.copy(
                        currentPasswordInput = "",
                        newPasswordInput = ""
                    ) ?: it
                }
            }
        }
    }

    /** Aviso confirmado na tela: encerra a sessao local pelo caminho existente. */
    fun confirmPasswordChangedLogout() {
        sessionRepository.clearSession()
    }

    private fun setPasswordState(state: PasswordChangeState) {
        _uiState.update {
            (it as? ProfileUiState.Loaded)?.copy(passwordChangeState = state) ?: it
        }
    }

    fun dismissPasswordResult() {
        setPasswordState(PasswordChangeState.Idle)
    }

    // ---------- 2FA ----------

    fun onTwoFactorTokenChange(value: String) {
        _uiState.update {
            (it as? ProfileUiState.Loaded)?.copy(twoFactorTokenInput = value) ?: it
        }
    }

    fun onTwoFactorPasswordChange(value: String) {
        _uiState.update {
            (it as? ProfileUiState.Loaded)?.copy(twoFactorPasswordInput = value) ?: it
        }
    }

    fun startTwoFactorSetup() {
        if (!twoFactorInFlight.compareAndSet(false, true)) return
        setTwoFactorState(TwoFactorUiState.Working)
        viewModelScope.launch {
            try {
                val response = profileApi.twoFactor(TwoFactorRequestDto(action = "SETUP"))
                val data = response.data
                if (!response.success || data?.secret.isNullOrBlank()) {
                    setTwoFactorState(
                        TwoFactorUiState.Failed(
                            response.message ?: "Não foi possível gerar o segredo."
                        )
                    )
                    return@launch
                }
                val ready = TwoFactorUiState.SetupReady(
                    secret = data.secret!!,
                    otpauthUrl = data.otpauthUrl,
                    qrCodeDataUrl = data.qrCodeDataUrl,
                    qrAvailable = isPngDataUrl(data.qrCodeDataUrl)
                )
                pendingSetup = ready
                setTwoFactorState(ready)
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                onTwoFactorError(error)
            } finally {
                twoFactorInFlight.set(false)
            }
        }
    }

    fun cancelTwoFactorSetup() {
        if (twoFactorInFlight.get()) return
        pendingSetup = null
        setTwoFactorState(
            if ((_uiState.value as? ProfileUiState.Loaded)?.twoFactorEnabled == true) {
                TwoFactorUiState.Enabled
            } else {
                TwoFactorUiState.Idle
            }
        )
        _uiState.update {
            (it as? ProfileUiState.Loaded)?.copy(
                twoFactorTokenInput = "",
                twoFactorPasswordInput = ""
            ) ?: it
        }
    }

    fun verifyTwoFactor() {
        val loaded = _uiState.value as? ProfileUiState.Loaded ?: return
        val token = loaded.twoFactorTokenInput.trim()
        if (token.isBlank() || loaded.twoFactorPasswordInput.isBlank()) {
            setTwoFactorVerifyFailed("Digite o código do aplicativo e a sua senha.")
            return
        }
        if (!twoFactorInFlight.compareAndSet(false, true)) return
        setTwoFactorState(TwoFactorUiState.Working)
        viewModelScope.launch {
            try {
                // VERIFY nunca envia `secret` (o servidor usa o pendente do SETUP).
                val response = profileApi.twoFactor(
                    TwoFactorRequestDto(
                        action = "VERIFY_AND_ENABLE",
                        token = token,
                        currentPassword = loaded.twoFactorPasswordInput
                    )
                )
                if (!response.success) {
                    setTwoFactorVerifyFailed(
                        response.message ?: "Não foi possível ativar o 2FA."
                    )
                    return@launch
                }
                // Habilitar NAO encerra a sessao: a familia mobile segue valida.
                pendingSetup = null
                setTwoFactorState(TwoFactorUiState.Enabled)
                _uiState.update {
                    (it as? ProfileUiState.Loaded)?.copy(
                        twoFactorEnabled = true,
                        twoFactorTokenInput = "",
                        twoFactorPasswordInput = ""
                    ) ?: it
                }
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                onTwoFactorVerifyError(error)
            } finally {
                twoFactorInFlight.set(false)
                clearTwoFactorSecrets()
            }
        }
    }

    fun requestDisableTwoFactor() {
        _uiState.update {
            (it as? ProfileUiState.Loaded)?.copy(confirmingDisable2fa = true) ?: it
        }
    }

    fun cancelDisableTwoFactor() {
        _uiState.update {
            (it as? ProfileUiState.Loaded)?.copy(confirmingDisable2fa = false) ?: it
        }
    }

    fun confirmDisableTwoFactor() {
        val loaded = _uiState.value as? ProfileUiState.Loaded ?: return
        if (loaded.twoFactorPasswordInput.isBlank()) {
            setTwoFactorState(TwoFactorUiState.Failed("Digite a sua senha para desativar."))
            return
        }
        if (!twoFactorInFlight.compareAndSet(false, true)) return
        _uiState.update {
            (it as? ProfileUiState.Loaded)?.copy(confirmingDisable2fa = false) ?: it
        }
        setTwoFactorState(TwoFactorUiState.Working)
        viewModelScope.launch {
            try {
                val response = profileApi.twoFactor(
                    TwoFactorRequestDto(
                        action = "DISABLE",
                        currentPassword = loaded.twoFactorPasswordInput
                    )
                )
                if (!response.success) {
                    setTwoFactorState(
                        TwoFactorUiState.Failed(
                            response.message ?: "Não foi possível desativar o 2FA."
                        )
                    )
                    return@launch
                }
                setTwoFactorState(TwoFactorUiState.Idle)
                _uiState.update {
                    (it as? ProfileUiState.Loaded)?.copy(twoFactorEnabled = false) ?: it
                }
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                onTwoFactorError(error)
            } finally {
                twoFactorInFlight.set(false)
                clearTwoFactorSecrets()
            }
        }
    }

    private fun clearTwoFactorSecrets() {
        _uiState.update {
            (it as? ProfileUiState.Loaded)?.copy(
                twoFactorTokenInput = "",
                twoFactorPasswordInput = ""
            ) ?: it
        }
    }

    private fun setTwoFactorState(state: TwoFactorUiState) {
        _uiState.update {
            (it as? ProfileUiState.Loaded)?.copy(twoFactor = state) ?: it
        }
    }

    private fun onTwoFactorError(error: Exception) {
        val appError = error.toAppError()
        when (appError) {
            is AppError.Conflict409 -> setTwoFactorState(
                TwoFactorUiState.AlreadyEnabled(
                    appError.message ?: "O 2FA já está ativo."
                )
            )
            // Sem branch de Unauthorized (B-1/F8G): o 401 do 2FA e senha
            // digitada errada (VERIFY/DISABLE), nao sessao expirada — a
            // sessao local fica intacta, como no PATCH de perfil. A
            // expiracao real segue coberta pelo TokenAuthenticator.
            else -> setTwoFactorState(
                TwoFactorUiState.Failed(
                    appError.message ?: "Não foi possível concluir a operação de 2FA."
                )
            )
        }
    }

    /**
     * Falha de VERIFY (F8J): senha/codigo errados ou rede/5xx NAO saem do
     * SetupReady — o segredo/QR ficam em tela com o erro nomeado para o
     * retry sem novo SETUP. So sucesso, cancelamento explicito ou SETUP
     * novo encerram o estado.
     */
    private fun setTwoFactorVerifyFailed(message: String) {
        val pending = pendingSetup
        if (pending != null) {
            setTwoFactorState(pending.copy(errorMessage = message))
        } else {
            setTwoFactorState(TwoFactorUiState.Failed(message))
        }
    }

    private fun onTwoFactorVerifyError(error: Exception) {
        val appError = error.toAppError()
        if (appError is AppError.Conflict409) {
            // Ja habilitado no servidor: retry com este segredo nao faz sentido.
            pendingSetup = null
            setTwoFactorState(
                TwoFactorUiState.AlreadyEnabled(
                    appError.message ?: "O 2FA já está ativo."
                )
            )
        } else {
            setTwoFactorVerifyFailed(
                appError.message ?: "Não foi possível concluir a ativação do 2FA."
            )
        }
    }

    private fun isPngDataUrl(value: String?): Boolean =
        value?.startsWith("data:image/png;base64,") == true && value.length > 30

    // ---------- Sessoes ----------

    fun retrySessions() = loadSessions()

    fun loadSessions() {
        if (!sessionsInFlight.compareAndSet(false, true)) return
        if (sessionsStateField !is SessionsUiState.Ready) {
            setSessionsState(SessionsUiState.Loading)
        }
        val myEpoch = sessionsEpoch.incrementAndGet()
        viewModelScope.launch {
            try {
                val response = profileApi.listSessions()
                if (sessionsEpoch.get() != myEpoch) return@launch
                if (!response.success || response.data == null) {
                    setSessionsState(
                        SessionsUiState.Failed(
                            response.message ?: "Não foi possível listar as sessões."
                        )
                    )
                    return@launch
                }
                setSessionsState(SessionsUiState.Ready(response.data.sessions))
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                if (sessionsEpoch.get() != myEpoch) return@launch
                onSessionsError(error)
            } finally {
                sessionsInFlight.set(false)
            }
        }
    }

    fun requestRevoke(session: SessionItemDto) {
        if (session.isCurrent == true) {
            _uiState.update {
                (it as? ProfileUiState.Loaded)?.copy(
                    sessionsMessage = "Esta é a sessão atual — encerre-a no botão de sair."
                ) ?: it
            }
            return
        }
        _uiState.update {
            (it as? ProfileUiState.Loaded)?.copy(confirmingRevokeId = session.id) ?: it
        }
    }

    fun cancelRevoke() {
        _uiState.update {
            (it as? ProfileUiState.Loaded)?.copy(confirmingRevokeId = null) ?: it
        }
    }

    fun confirmRevoke() {
        val loaded = _uiState.value as? ProfileUiState.Loaded ?: return
        val id = loaded.confirmingRevokeId ?: return
        revoke(id = id, revokeOthers = false)
    }

    fun requestRevokeOthers() {
        _uiState.update {
            (it as? ProfileUiState.Loaded)?.copy(confirmingRevokeAll = true) ?: it
        }
    }

    fun cancelRevokeOthers() {
        _uiState.update {
            (it as? ProfileUiState.Loaded)?.copy(confirmingRevokeAll = false) ?: it
        }
    }

    fun confirmRevokeOthers() {
        revoke(id = null, revokeOthers = true)
    }

    private fun revoke(id: String?, revokeOthers: Boolean) {
        if (!sessionsInFlight.compareAndSet(false, true)) return
        _uiState.update {
            (it as? ProfileUiState.Loaded)?.copy(
                sessionBusyId = id ?: "others",
                confirmingRevokeId = null,
                confirmingRevokeAll = false,
                sessionsMessage = null
            ) ?: it
        }
        viewModelScope.launch {
            var needReload = false
            try {
                val response = if (revokeOthers) {
                    profileApi.revokeOtherSessions()
                } else {
                    profileApi.revokeSession(id!!)
                }
                if (!response.success) {
                    _uiState.update {
                        (it as? ProfileUiState.Loaded)?.copy(
                            sessionsMessage = response.message
                                ?: "Não foi possível revogar as sessões."
                        ) ?: it
                    }
                    return@launch
                }
                _uiState.update {
                    (it as? ProfileUiState.Loaded)?.copy(
                        sessionsMessage = if (revokeOthers) {
                            "Sessões encerradas: ${response.data?.revokedCount ?: 0}"
                        } else {
                            "Sessão encerrada."
                        }
                    ) ?: it
                }
                needReload = true
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                onSessionsError(error)
                // Revoke 404 tambem recarrega para a lista refletir o servidor.
                if (error is HttpException && error.code() == 404) {
                    needReload = true
                }
            } finally {
                sessionsInFlight.set(false)
                _uiState.update {
                    (it as? ProfileUiState.Loaded)?.copy(sessionBusyId = null) ?: it
                }
                if (needReload) loadSessions()
            }
        }
    }

    private fun onSessionsError(error: Exception) {
        if (error is HttpException && error.code() == 501) {
            setSessionsState(SessionsUiState.Unavailable)
            return
        }
        val appError = error.toAppError()
        if (appError is AppError.Unauthorized) sessionRepository.clearSession()
        if (error is HttpException && error.code() == 404) {
            _uiState.update {
                (it as? ProfileUiState.Loaded)?.copy(
                    sessionsMessage = appError.message ?: "Sessão não encontrada."
                ) ?: it
            }
            return
        }
        setSessionsState(
            SessionsUiState.Failed(appError.message ?: "Não foi possível carregar as sessões.")
        )
    }

    private fun setSessionsState(state: SessionsUiState) {
        sessionsStateField = state
        _uiState.update {
            (it as? ProfileUiState.Loaded)?.copy(sessions = state) ?: it
        }
    }

    fun dismissSessionsMessage() {
        _uiState.update {
            (it as? ProfileUiState.Loaded)?.copy(sessionsMessage = null) ?: it
        }
    }

    // ---------- Logout global (todas as sessoes) ----------

    fun requestLogoutAll() {
        _uiState.update {
            (it as? ProfileUiState.Loaded)?.copy(confirmingLogoutAll = true) ?: it
        }
    }

    fun cancelLogoutAll() {
        _uiState.update {
            (it as? ProfileUiState.Loaded)?.copy(confirmingLogoutAll = false) ?: it
        }
    }

    fun confirmLogoutAll() {
        if (!sessionsInFlight.compareAndSet(false, true)) return
        _uiState.update {
            (it as? ProfileUiState.Loaded)?.copy(
                confirmingLogoutAll = false,
                logoutAllState = ProfileSaveState.Saving
            ) ?: it
        }
        viewModelScope.launch {
            try {
                // Push M7: desregistra ANTES do logout global; falha nao bloqueia.
                pushRepository?.unregisterBeforeLogout()
                val response = authApi.logoutAll()
                if (!response.success) {
                    _uiState.update {
                        (it as? ProfileUiState.Loaded)?.copy(
                            logoutAllState = ProfileSaveState.Failed(
                                response.message ?: "Não foi possível encerrar as sessões."
                            )
                        ) ?: it
                    }
                    return@launch
                }
                // tokenVersion global invalidado no servidor: limpa o local.
                sessionRepository.clearSession()
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                val appError = error.toAppError()
                _uiState.update {
                    (it as? ProfileUiState.Loaded)?.copy(
                        logoutAllState = ProfileSaveState.Failed(
                            appError.message ?: "Não foi possível encerrar as sessões."
                        )
                    ) ?: it
                }
            } finally {
                sessionsInFlight.set(false)
            }
        }
    }
}
