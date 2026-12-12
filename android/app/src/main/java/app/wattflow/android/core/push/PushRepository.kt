package app.wattflow.android.core.push

import app.wattflow.android.core.network.AppError
import app.wattflow.android.core.network.toAppError
import app.wattflow.android.core.time.WattFlowClock
import app.wattflow.android.data.remote.api.PushApi
import app.wattflow.android.data.remote.dto.PushTokenDeleteRequestDto
import app.wattflow.android.data.remote.dto.PushTokenRegisterRequestDto
import java.security.MessageDigest
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import retrofit2.HttpException

/** Erros nomeados do registro de push — nunca derrubam a sessao (freeze F9A). */
sealed interface PushRegisterError {
    /** 409 `device_limit`: teto de 10 aparelhos ativos do usuario. */
    data object DeviceLimit : PushRegisterError
    data class RateLimited(val untilMs: Long) : PushRegisterError
    data class Failed(val message: String) : PushRegisterError
}

enum class PushDisplayStatus {
    Unavailable,
    PermissionDenied,
    RegisterError,
    Active,
    NotDetermined
}

data class PushUiState(
    val firebaseConfigured: Boolean = false,
    val primingShown: Boolean = false,
    /** null = nao determinado nesta execucao (a tela consulta o sistema). */
    val permissionGranted: Boolean? = null,
    val registered: Boolean = false,
    val registerError: PushRegisterError? = null
) {
    fun displayStatus(sdkInt: Int): PushDisplayStatus = when {
        !firebaseConfigured -> PushDisplayStatus.Unavailable
        sdkInt >= 33 && permissionGranted == false -> PushDisplayStatus.PermissionDenied
        registerError != null -> PushDisplayStatus.RegisterError
        registered -> PushDisplayStatus.Active
        else -> PushDisplayStatus.NotDetermined
    }
}

/** Alerta recebido (detalhe operacional: so dentro do app, nunca na notificacao). */
data class AlertNotice(
    val eventType: String,
    val detail: String,
    val receivedAtMs: Long
)

/**
 * Dono do registro FCM (M7): registra apos sessao valida
 * (login/TOTP/restauração via ganchos do SessionRepository), re-registra na
 * rotacao do token, desregistra ANTES do logout (falha nao bloqueia), e
 * guarda o ultimo alerta + rota pendente do toque na notificacao.
 * O token vive so em memoria/bytes de requisicao — nunca log, nunca persistido,
 * nunca em intent alem dos extras internos do proprio app.
 */
@Singleton
class PushRepository @Inject constructor(
    private val pushApi: PushApi,
    private val tokenProvider: PushTokenProvider,
    private val installStore: PushInstallStore,
    private val clock: WattFlowClock,
    private val appVersion: String
) {

    private val _uiState = MutableStateFlow(PushUiState())
    val uiState: StateFlow<PushUiState> = _uiState.asStateFlow()

    private val _lastAlert = MutableStateFlow<AlertNotice?>(null)
    val lastAlert: StateFlow<AlertNotice?> = _lastAlert.asStateFlow()

    private val _pendingRoute = MutableStateFlow<String?>(null)
    val pendingRoute: StateFlow<String?> = _pendingRoute.asStateFlow()

    private val registerMutex = Mutex()
    private val appScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    @Volatile
    private var sessionUserId: String? = null

    @Volatile
    private var pendingRotatedToken: String? = null

    /** `userId|sha256(token)` do ultimo registro OK: idempotencia local (sem token em claro). */
    @Volatile
    private var lastRegisteredKey: String? = null

    val hasSession: Boolean get() = sessionUserId != null

    suspend fun refreshAvailability() {
        val configured = try {
            tokenProvider.isFirebaseConfigured
        } catch (cancellation: CancellationException) {
            throw cancellation
        } catch (error: Exception) {
            false
        }
        val priming = try {
            installStore.primingShown()
        } catch (cancellation: CancellationException) {
            throw cancellation
        } catch (error: Exception) {
            false
        }
        _uiState.update { it.copy(firebaseConfigured = configured, primingShown = priming) }
    }

    fun setPermissionGranted(granted: Boolean) {
        _uiState.update { it.copy(permissionGranted = granted) }
        if (granted) {
            val userId = sessionUserId
            if (userId != null && !_uiState.value.registered) {
                appScope.launch { onSessionEstablished(userId) }
            }
        }
    }

    suspend fun markPrimingShown() {
        installStore.setPrimingShown()
        _uiState.update { it.copy(primingShown = true) }
    }

    /**
     * Sessao valida estabelecida: registra o token atual (ou o rotacionado
     * guardado sem sessao). Idempotente por (usuario, token): revalidacoes
     * de sessao nao repetem o POST.
     */
    suspend fun onSessionEstablished(userId: String) {
        sessionUserId = userId
        if (!tokenProvider.isFirebaseConfigured) {
            _uiState.update { it.copy(firebaseConfigured = false) }
            return
        }
        val token = pendingRotatedToken ?: tokenProvider.fetchToken()
        if (token.isNullOrBlank()) {
            if (pendingRotatedToken == null) {
                _uiState.update {
                    it.copy(
                        firebaseConfigured = true,
                        registerError = PushRegisterError.Failed(
                            "Não foi possível obter o token de notificações neste aparelho."
                        )
                    )
                }
            }
            return
        }
        register(token)
    }

    /** Rotacao de token vinda do servico FCM (chamar via [handleRotatedToken]). */
    suspend fun onTokenRotated(newToken: String) {
        pendingRotatedToken = newToken
        val userId = sessionUserId ?: return
        register(newToken)
    }

    /** Nova tentativa manual de registro (botao em Perfil): no-op sem sessao. */
    fun retryRegistration() {
        val userId = sessionUserId ?: return
        appScope.launch { onSessionEstablished(userId) }
    }

    /** Entrada do servico de mensageria: lanca no escopo do app. */
    fun handleRotatedToken(newToken: String) {
        appScope.launch { onTokenRotated(newToken) }
    }

    private suspend fun register(token: String) {
        val userId = sessionUserId ?: return
        if (!tokenProvider.isFirebaseConfigured) {
            _uiState.update { it.copy(firebaseConfigured = false) }
            return
        }
        val key = registrationKey(userId, token)
        if (key == lastRegisteredKey) return
        registerMutex.withLock {
            if (key == lastRegisteredKey) return@withLock
            _uiState.update { it.copy(firebaseConfigured = true) }
            try {
                val deviceId = installStore.deviceId()
                val response = pushApi.registerPushToken(
                    PushTokenRegisterRequestDto(
                        token = token,
                        deviceId = deviceId,
                        platform = "android",
                        appVersion = appVersion
                    )
                )
                if (response.success) {
                    lastRegisteredKey = key
                    if (pendingRotatedToken == token) pendingRotatedToken = null
                    _uiState.update {
                        it.copy(firebaseConfigured = true, registered = true, registerError = null)
                    }
                } else {
                    _uiState.update {
                        it.copy(
                            firebaseConfigured = true,
                            registerError = PushRegisterError.Failed(
                                response.message ?: "O servidor recusou o registro de push."
                            )
                        )
                    }
                }
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                onRegisterError(error)
            }
        }
    }

    private fun onRegisterError(error: Exception) {
        val appError = error.toAppError()
        val mapped = when (appError) {
            is AppError.Conflict409 -> if (appError.errorCode == "device_limit") {
                PushRegisterError.DeviceLimit
            } else {
                PushRegisterError.Failed(
                    appError.message ?: "Conflito no registro de push."
                )
            }
            is AppError.RateLimited -> PushRegisterError.RateLimited(
                clock.nowMs() + (appError.retryAfterSeconds ?: 60) * 1000L
            )
            else -> PushRegisterError.Failed(
                appError.message ?: "Não foi possível registrar o push."
            )
        }
        _uiState.update { it.copy(registerError = mapped) }
    }

    /**
     * Desregistro ANTES do logout concluir (missao M7): falha nao bloqueia —
     * o erro fica nomeado no estado e o upsert do proximo login reconcilia o
     * mesmo token no servidor. 404 (ja revogado) e sucesso silencioso.
     */
    suspend fun unregisterBeforeLogout() {
        try {
            if (!tokenProvider.isFirebaseConfigured) return
            val token = pendingRotatedToken ?: tokenProvider.fetchToken()
            if (!token.isNullOrBlank()) {
                try {
                    pushApi.unregisterPushToken(PushTokenDeleteRequestDto(token = token))
                } catch (cancellation: CancellationException) {
                    throw cancellation
                } catch (error: Exception) {
                    val benign404 = error is HttpException && error.code() == 404
                    if (!benign404) {
                        _uiState.update {
                            it.copy(
                                registerError = PushRegisterError.Failed(
                                    "Não foi possível remover o registro de push antes de sair."
                                )
                            )
                        }
                    }
                }
            }
        } catch (cancellation: CancellationException) {
            throw cancellation
        } catch (error: Exception) {
            // Provider indisponivel aqui: o logout segue de qualquer forma.
        } finally {
            sessionUserId = null
            pendingRotatedToken = null
            lastRegisteredKey = null
            _uiState.update { it.copy(registered = false) }
        }
    }

    fun onAlertReceived(eventType: String, detail: String) {
        _lastAlert.value = AlertNotice(
            eventType = eventType,
            detail = detail,
            receivedAtMs = clock.nowMs()
        )
    }

    fun dismissAlert() {
        _lastAlert.value = null
    }

    fun setPendingRoute(route: String?) {
        _pendingRoute.value = route
    }

    fun clearPendingRoute() {
        _pendingRoute.value = null
    }

    private fun registrationKey(userId: String, token: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(token.toByteArray(Charsets.UTF_8))
        val hex = digest.joinToString("") { "%02x".format(it) }
        return "$userId|$hex"
    }
}
