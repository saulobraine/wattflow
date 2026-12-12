package app.wattflow.android.data.repository

import app.wattflow.android.core.network.AppError
import app.wattflow.android.core.network.AppError.Unauthorized
import app.wattflow.android.core.network.parseRetryAfterSeconds
import app.wattflow.android.core.network.toAppError
import app.wattflow.android.core.security.TokenStore
import app.wattflow.android.core.push.PushRepository
import app.wattflow.android.core.time.WattFlowClock
import app.wattflow.android.data.remote.api.AuthApi
import app.wattflow.android.data.remote.dto.LoginResponse
import app.wattflow.android.data.remote.dto.MobileSessionDto
import app.wattflow.android.data.remote.dto.RefreshRequest
import app.wattflow.android.data.remote.dto.WattFlowUserDto
import java.time.Instant
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import javax.inject.Inject
import javax.inject.Named
import javax.inject.Singleton
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import retrofit2.HttpException

/** Identidade minima exibivel (espelha o cache web: id/e-mail/nome, nunca segredo). */
data class WattFlowUser(
    val id: String,
    val email: String,
    val fullName: String? = null
)

sealed interface SessionState {
    data object Unknown : SessionState
    data object Restoring : SessionState
    data class Authenticated(val user: WattFlowUser) : SessionState
    data object Unauthenticated : SessionState

    /** Rede/5xx ao restaurar: tokens preservados, nunca desloga (plano SS3.5). */
    data class RestoreFailed(val error: AppError) : SessionState
}

sealed interface LoginOutcome {
    data class Authenticated(val user: WattFlowUser) : LoginOutcome
    data class TotpRequired(val challengeToken: String) : LoginOutcome
    data class Failure(val error: AppError) : LoginOutcome
}

/** Desfecho do cadastro M7: sessao so existe se o 201 trouxer o par mobile. */
sealed interface RegisterOutcome {
    /** Conta criada sem par mobile: volta ao Login com e-mail pre-preenchido. */
    data class Created(val email: String) : RegisterOutcome
    data class SessionEstablished(val user: WattFlowUser) : RegisterOutcome
    data class Failure(val error: AppError, val httpCode: Int?) : RegisterOutcome
}

enum class RefreshAccessResult {
    Refreshed,
    AlreadyFresh,
    TerminalFailure,
    TransientFailure
}

/**
 * Dono unico da sessao mobile (plano SS2.5/SS3.5, contrato A1 SS3):
 * access so em memoria (20 min), refresh so cifrado via Keystore, refresh
 * single-flight serializado por [mutex] com epoch incremental - uma resposta
 * tardia de uma geracao anterior nunca sobrescreve o estado vigente (C05).
 * 5xx/rede nunca desloga; 401 terminal (refresh recusado) limpa e volta ao login.
 * Sem biometria no M1 (Pulse B3): restaurar e puramente Keystore + `/refresh`.
 */
@Singleton
class SessionRepository @Inject constructor(
    private val tokenStore: TokenStore,
    @Named("refresh") private val publicApi: AuthApi,
    private val authedApi: AuthApi,
    private val clock: WattFlowClock,
    // Push M7: opcional para os harnesses JVM legados (sem push nos CTs antigos).
    private val pushRepository: PushRepository? = null
) {

    private val _state = MutableStateFlow<SessionState>(SessionState.Unknown)
    val state: StateFlow<SessionState> = _state.asStateFlow()

    private val mutex = Mutex()
    private val epoch = AtomicLong(0)
    private val logoutInFlight = AtomicBoolean(false)

    @Volatile
    private var accessExpiresAtMs: Long? = null

    @Volatile
    private var lastRefreshError: AppError? = null

    /** Último erro tipado de refresh (sem segredo): telemetria decide backoff/Retry-After dele. */
    val refreshError: AppError?
        get() = lastRefreshError

    /** Último erro tipado do logout-device (diagnóstico local, sem segredo — N5). */
    @Volatile
    var lastLogoutError: AppError? = null
        private set

    @Volatile
    private var lastRevalidatedAtMs: Long = 0

    /**
     * Restauracao na abertura: sem access em memoria, troca o refresh guardado
     * por um par novo (persistindo o sucessor antes de confiar nele) e valida
     * com `/me`. Chamadas concorrentes esperam o voo atual e devolvem o estado.
     */
    suspend fun restore(): SessionState {
        if (!mutex.tryLock()) {
            mutex.lock()
            mutex.unlock()
            return _state.value
        }
        val myEpoch = epoch.incrementAndGet()
        try {
            _state.value = SessionState.Restoring
            val hasRefresh = !tokenStore.loadRefreshToken().isNullOrBlank()
            val hasAccess = !tokenStore.accessToken.isNullOrBlank()
            if (!hasRefresh && !hasAccess) {
                applyState(SessionState.Unauthenticated, myEpoch)
                return _state.value
            }
            if (!hasAccess) {
                when (refreshInternalLocked(myEpoch)) {
                    RefreshAccessResult.Refreshed,
                    RefreshAccessResult.AlreadyFresh -> Unit
                    RefreshAccessResult.TerminalFailure -> {
                        applyState(SessionState.Unauthenticated, myEpoch)
                        return _state.value
                    }
                    RefreshAccessResult.TransientFailure -> {
                        applyState(
                            SessionState.RestoreFailed(lastRefreshError ?: AppError.Offline()),
                            myEpoch
                        )
                        return _state.value
                    }
                }
            }
            applyMeResult(myEpoch)
            // Push M7: sessao restaurada valida registra o token (idempotente).
            val authenticated = _state.value as? SessionState.Authenticated
            if (authenticated != null) {
                pushRepository?.onSessionEstablished(authenticated.user.id)
            }
            return _state.value
        } finally {
            mutex.unlock()
        }
    }

    /**
     * Revalidacao ao voltar ao foreground: no maximo uma a cada 30s, serializada
     * com epoch. Erro transiente preserva a sessao autenticada.
     */
    suspend fun revalidate() {
        if (_state.value !is SessionState.Authenticated) return
        val now = clock.nowMs()
        if (now - lastRevalidatedAtMs < REVALIDATE_THROTTLE_MS) return
        if (!mutex.tryLock()) return
        val myEpoch = epoch.incrementAndGet()
        try {
            if (_state.value !is SessionState.Authenticated) return
            lastRevalidatedAtMs = clock.nowMs()
            applyMeResult(myEpoch)
        } finally {
            mutex.unlock()
        }
    }

    /** Login etapa 1. Nao emite sessao quando o servidor exige TOTP. */
    suspend fun login(email: String, password: String, rememberMe: Boolean): LoginOutcome {
        val response = try {
            publicApi.login(
                app.wattflow.android.data.remote.dto.LoginRequest(email, password, rememberMe)
            )
        } catch (cancellation: CancellationException) {
            throw cancellation
        } catch (error: Exception) {
            return LoginOutcome.Failure(error.toAppError())
        }
        if (!response.success) {
            return LoginOutcome.Failure(
                AppError.BusinessFailure(response.message ?: "Não foi possível entrar.")
            )
        }
        if (response.requiresTwoFactor) {
            val challenge = response.challengeToken
            if (challenge.isNullOrBlank()) {
                return LoginOutcome.Failure(
                    AppError.BusinessFailure("O servidor exigiu o segundo passo sem emitir o desafio. Tente novamente.")
                )
            }
            return LoginOutcome.TotpRequired(challenge)
        }
        return finishLogin(response)
    }

    /** Login etapa 2 (TOTP): repetir o MESMO rememberMe da etapa 1 (contrato A1). */
    suspend fun loginTwoFactor(
        challengeToken: String,
        code: String,
        rememberMe: Boolean
    ): LoginOutcome {
        val response = try {
            publicApi.loginTwoFactor(
                app.wattflow.android.data.remote.dto.LoginTwoFactorRequest(
                    challengeToken = challengeToken,
                    token = code,
                    rememberMe = rememberMe
                )
            )
        } catch (cancellation: CancellationException) {
            throw cancellation
        } catch (error: Exception) {
            return LoginOutcome.Failure(error.toAppError())
        }
        if (!response.success) {
            return LoginOutcome.Failure(
                AppError.BusinessFailure(response.message ?: "Código de verificação recusado.")
            )
        }
        return finishLogin(response)
    }

    /**
     * Refresh proativo (margem de 2 min antes de `accessExpiresAt`) ou forcado
     * apos um 401 (ex.: stream SSE). Single-flight via [mutex]; nunca roda em
     * paralelo com restore/login, e o epoch protege contra resultado tardio.
     */
    suspend fun refreshAccess(force: Boolean = false): RefreshAccessResult {
        if (!force && isAccessFresh()) {
            return RefreshAccessResult.AlreadyFresh
        }
        if (!mutex.tryLock()) {
            mutex.lock()
            mutex.unlock()
            return if (isAccessFresh()) {
                RefreshAccessResult.AlreadyFresh
            } else {
                RefreshAccessResult.TransientFailure
            }
        }
        try {
            if (!force && isAccessFresh()) {
                return RefreshAccessResult.AlreadyFresh
            }
            return refreshInternalLocked(epoch.get())
        } finally {
            mutex.unlock()
        }
    }

    fun isAccessFresh(): Boolean {
        if (tokenStore.accessToken.isNullOrBlank()) return false
        val expiresAt = accessExpiresAtMs ?: return false
        return expiresAt - clock.nowMs() > REFRESH_MARGIN_MS
    }

    /**
     * Logout DESTE aparelho: revoga so esta sessao no servidor
     * (`logout-device`) e limpa o armazenamento local em qualquer caso.
     * Single-flight: segundo toque durante o voo nao emite um segundo POST.
     */
    suspend fun logout() {
        if (!logoutInFlight.compareAndSet(false, true)) return
        val myEpoch = epoch.incrementAndGet()
        var skipLogoutDevice = false
        try {
            // D1/F3G (fundido apos copia paralela): renovacao proativa unica sob
            // o MESMO mutex quando o access esta vencido/na margem e o mutex
            // esta livre AGORA (tryLock nunca bloqueia o logout nem disputa com
            // restore em voo). Terminal -> sessao ja caiu no servidor, nao chama
            // logout-device. Transiente -> segue com o authenticator de backstop.
            val hasAccessToken = !tokenStore.accessToken.isNullOrBlank()
            if (hasAccessToken && !isAccessFresh() && mutex.tryLock()) {
                try {
                    val result = refreshInternalLocked(myEpoch)
                    if (result == RefreshAccessResult.TerminalFailure) {
                        skipLogoutDevice = true
                    }
                } finally {
                    mutex.unlock()
                }
            }
            if (!skipLogoutDevice) {
                // Push M7: desregistra ANTES de concluir o logout (com o
                // Bearer ainda valido); falha nao bloqueia o logout.
                pushRepository?.unregisterBeforeLogout()
                authedApi.logoutDevice()
            }
        } catch (cancellation: CancellationException) {
            throw cancellation
        } catch (error: Exception) {
            // Mesmo sem o ACK (ex.: 501 legado sem jti ou rede), a intenção de
            // logout limpa o aparelho; o servidor expira a sessão sozinha.
            // O erro tipado fica só para diagnóstico local (N5), sem segredo.
            lastLogoutError = error.toAppError()
        } finally {
            // Epoch do próprio voo: um login que concluiu durante o logout
            // (geração mais nova) nunca é apagado por esta limpeza tardia.
            if (epoch.get() == myEpoch) {
                tokenStore.clear()
                accessExpiresAtMs = null
                _state.value = SessionState.Unauthenticated
            }
            logoutInFlight.set(false)
        }
    }

    /** Limpeza terminal apos 401 pos-refresh (chamado pelo dono da telemetria). */
    fun clearSession() {
        epoch.incrementAndGet()
        tokenStore.clear()
        accessExpiresAtMs = null
        _state.value = SessionState.Unauthenticated
    }

    private suspend fun applyMeResult(myEpoch: Long) {
        if (epoch.get() != myEpoch) return
        try {
            val me = authedApi.me()
            val user = me.user
            if (me.isAuthenticated && user != null) {
                lastRevalidatedAtMs = clock.nowMs()
                applyState(SessionState.Authenticated(user.toDomain()), myEpoch)
            } else {
                clearAndUnauthenticateIfCurrent(myEpoch)
            }
        } catch (cancellation: CancellationException) {
            throw cancellation
        } catch (error: Exception) {
            val appError = error.toAppError()
            if (appError is Unauthorized || error is HttpException && error.code() == 401) {
                clearAndUnauthenticateIfCurrent(myEpoch)
            } else {
                // 5xx/rede transiente: preserva sessao (RestoreFailed so substitui o
                // estado quando ainda nao ha usuario autenticado exibivel).
                if (_state.value !is SessionState.Authenticated) {
                    applyState(SessionState.RestoreFailed(appError), myEpoch)
                }
            }
        }
    }

    private suspend fun refreshInternalLocked(expectedEpoch: Long?): RefreshAccessResult {
        val refreshToken = tokenStore.loadRefreshToken()
        if (refreshToken.isNullOrBlank()) {
            lastRefreshError = Unauthorized("Sessão expirada. Faça login novamente.")
            clearAndUnauthenticateIfCurrent(expectedEpoch)
            return RefreshAccessResult.TerminalFailure
        }
        val response = try {
            publicApi.refresh(RefreshRequest(refreshToken))
        } catch (cancellation: CancellationException) {
            throw cancellation
        } catch (error: Exception) {
            val appError = error.toAppError()
            lastRefreshError = appError
            if (appError is Unauthorized) {
                clearAndUnauthenticateIfCurrent(expectedEpoch)
                return RefreshAccessResult.TerminalFailure
            }
            return RefreshAccessResult.TransientFailure
        }
        val mobileSession = if (response.isSuccessful) response.body()?.mobileSession else null
        if (mobileSession == null) {
            return if (response.code() == 401) {
                lastRefreshError = Unauthorized("Sessão expirada. Faça login novamente.")
                clearAndUnauthenticateIfCurrent(expectedEpoch)
                RefreshAccessResult.TerminalFailure
            } else if (response.code() == 429) {
                lastRefreshError = AppError.RateLimited(
                    retryAfterSeconds = response.headers()
                        .get("Retry-After")?.let(::parseRetryAfterSeconds)
                )
                RefreshAccessResult.TransientFailure
            } else {
                lastRefreshError = AppError.Server("Erro ao renovar a sessão (HTTP ${response.code()}).")
                RefreshAccessResult.TransientFailure
            }
        }
        // Logout/geracao nova durante o voo: resultado tardio nao persiste tokens.
        if (expectedEpoch != null && epoch.get() != expectedEpoch) {
            return RefreshAccessResult.TransientFailure
        }
        persistMobileSession(mobileSession)
        lastRefreshError = null
        return RefreshAccessResult.Refreshed
    }

    /**
     * Cadastro M7 (freeze F9A §5) no cliente publico. Sucesso 201 SEM par
     * mobile volta ao Login (Created); COM o par, estabelece a sessao como
     * no login normal. Erros HTTP (403/409/400/429) viram Failure tipado.
     */
    suspend fun register(
        email: String,
        password: String,
        fullName: String?
    ): RegisterOutcome {
        val response = try {
            publicApi.register(
                app.wattflow.android.data.remote.dto.RegisterRequestDto(
                    email = email,
                    password = password,
                    fullName = fullName
                )
            )
        } catch (cancellation: CancellationException) {
            throw cancellation
        } catch (error: Exception) {
            return RegisterOutcome.Failure(
                error.toAppError(),
                (error as? HttpException)?.code()
            )
        }
        if (!response.success) {
            return RegisterOutcome.Failure(
                AppError.BusinessFailure(response.message ?: "O servidor recusou o cadastro."),
                null
            )
        }
        val mobileSession = response.mobileSession
        val user = response.user
        if (mobileSession == null || user == null) {
            return RegisterOutcome.Created(email)
        }
        epoch.incrementAndGet()
        persistMobileSession(mobileSession)
        lastRevalidatedAtMs = clock.nowMs()
        val domainUser = user.toDomain()
        _state.value = SessionState.Authenticated(domainUser)
        pushRepository?.onSessionEstablished(domainUser.id)
        return RegisterOutcome.SessionEstablished(domainUser)
    }

    private suspend fun finishLogin(response: LoginResponse): LoginOutcome {
        val mobileSession = response.mobileSession
            ?: return LoginOutcome.Failure(
                AppError.BusinessFailure(
                    "O servidor ainda não emitiu uma sessão mobile para este aparelho. " +
                        "Atualize o servidor e tente novamente."
                )
            )
        val user = response.user
            ?: return LoginOutcome.Failure(
                AppError.BusinessFailure("A resposta de login não trouxe o usuário.")
            )
        epoch.incrementAndGet()
        persistMobileSession(mobileSession)
        lastRevalidatedAtMs = clock.nowMs()
        val domainUser = user.toDomain()
        _state.value = SessionState.Authenticated(domainUser)
        // Push M7: sessao nova registra o token FCM (falha nomeada, nunca derruba o login).
        pushRepository?.onSessionEstablished(domainUser.id)
        return LoginOutcome.Authenticated(domainUser)
    }

    /**
     * Ordem anti-kill (A1 SS3.3): persiste o refresh sucessor cifrado e confirma
     * a escrita antes de confiar no access novo em memoria.
     */
    private fun persistMobileSession(mobileSession: MobileSessionDto) {
        tokenStore.saveRefreshToken(mobileSession.refreshToken)
        tokenStore.accessToken = mobileSession.accessToken
        accessExpiresAtMs = parseInstantMs(mobileSession.accessExpiresAt)
    }

    private fun applyState(next: SessionState, myEpoch: Long) {
        if (epoch.get() == myEpoch) {
            _state.value = next
        }
    }

    private fun epochCurrent(expectedEpoch: Long?): Boolean =
        expectedEpoch == null || epoch.get() == expectedEpoch

    /**
     * Limpeza terminal protegida por epoch (M1-B2): voo de uma geração antiga
     * que falha depois de um login novo NUNCA apaga os tokens da sessão nova.
     * Toda mutação sensível (clear/persist/estado) passa por esta guarda.
     */
    private fun clearAndUnauthenticateIfCurrent(expectedEpoch: Long?) {
        if (!epochCurrent(expectedEpoch)) return
        tokenStore.clear()
        accessExpiresAtMs = null
        _state.value = SessionState.Unauthenticated
    }

    private fun parseInstantMs(value: String?): Long? {
        if (value.isNullOrBlank()) return null
        return try {
            Instant.parse(value).toEpochMilli()
        } catch (error: Exception) {
            null
        }
    }

    private fun WattFlowUserDto.toDomain(): WattFlowUser = WattFlowUser(
        id = id,
        email = email,
        fullName = fullName
    )

    private companion object {
        const val REFRESH_MARGIN_MS = 120_000L
        const val REVALIDATE_THROTTLE_MS = 30_000L
    }
}
