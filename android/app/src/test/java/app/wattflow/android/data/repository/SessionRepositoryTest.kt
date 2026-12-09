package app.wattflow.android.data.repository

import app.wattflow.android.support.FakeAuthApi
import app.wattflow.android.support.FakeClock
import app.wattflow.android.support.FakeTokenStore
import app.wattflow.android.support.fakeMobileSession
import app.wattflow.android.support.fakeUser
import java.io.IOException
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.Response as RetrofitResponse

@OptIn(ExperimentalCoroutinesApi::class)
class SessionRepositoryTest {

    private fun unauthorizedResponse() =
        RetrofitResponse.error<app.wattflow.android.data.remote.dto.RefreshResponse>(
            401,
            "{\"success\":false}".toResponseBody("application/json".toMediaType())
        )

    @Test
    fun restore_sem_tokens_vai_para_login_sem_chamar_api() = runTest {
        val store = FakeTokenStore()
        val api = FakeAuthApi()
        val repo = SessionRepository(store, api, api, FakeClock())

        val state = repo.restore()

        assertEquals(SessionState.Unauthenticated, state)
        assertEquals(0, api.refreshCalls.get())
        assertEquals(0, api.meCalls.get())
    }

    @Test
    fun restore_com_refresh_renova_persiste_sucessor_e_valida_me() = runTest {
        val store = FakeTokenStore().apply { refreshToken = "refresh-antigo" }
        val api = FakeAuthApi().apply {
            refreshHandler = {
                RetrofitResponse.success(
                    app.wattflow.android.data.remote.dto.RefreshResponse(
                        success = true,
                        mobileSession = fakeMobileSession(
                            accessToken = "access-novo",
                            refreshToken = "refresh-novo"
                        )
                    )
                )
            }
        }
        val repo = SessionRepository(store, api, api, FakeClock())

        val state = repo.restore()

        assertTrue(state is SessionState.Authenticated)
        assertEquals("access-novo", store.accessToken)
        assertEquals("refresh-novo", store.refreshToken)
        assertEquals(1, api.refreshCalls.get())
        assertEquals(1, api.meCalls.get())
    }

    @Test
    fun restore_com_refresh_recusado_limpa_e_vai_para_login() = runTest {
        val store = FakeTokenStore().apply { refreshToken = "refresh-antigo" }
        val api = FakeAuthApi().apply { refreshHandler = { unauthorizedResponse() } }
        val repo = SessionRepository(store, api, api, FakeClock())

        val state = repo.restore()

        assertEquals(SessionState.Unauthenticated, state)
        assertTrue(store.cleared)
        assertNull(store.accessToken)
        assertNull(store.refreshToken)
    }

    @Test
    fun restore_offline_preserva_refresh_e_oferece_retry() = runTest {
        val store = FakeTokenStore().apply { refreshToken = "refresh-antigo" }
        val api = FakeAuthApi().apply {
            refreshHandler = { throw IOException("sem rede") }
        }
        val repo = SessionRepository(store, api, api, FakeClock())

        val state = repo.restore()

        assertTrue(state is SessionState.RestoreFailed)
        assertEquals("refresh-antigo", store.refreshToken)
        assertTrue(!store.cleared)
    }

    @Test
    fun restore_concorrente_dispara_um_unico_refresh() = runTest {
        val store = FakeTokenStore().apply { refreshToken = "refresh-antigo" }
        val gate = CompletableDeferred<Unit>()
        val api = FakeAuthApi().apply {
            refreshHandler = {
                gate.await()
                RetrofitResponse.success(
                    app.wattflow.android.data.remote.dto.RefreshResponse(
                        success = true,
                        mobileSession = fakeMobileSession()
                    )
                )
            }
        }
        val repo = SessionRepository(store, api, api, FakeClock())

        val first = async { repo.restore() }
        val second = async { repo.restore() }
        gate.complete(Unit)
        val results = listOf(first.await(), second.await())

        assertEquals(1, api.refreshCalls.get())
        assertTrue(results.all { it is SessionState.Authenticated })
    }

    @Test
    fun login_sem_mobile_session_e_erro_honesto_sem_gravar_tokens() = runTest {
        val store = FakeTokenStore()
        val api = FakeAuthApi().apply {
            loginHandler = {
                app.wattflow.android.data.remote.dto.LoginResponse(
                    success = true,
                    user = fakeUser,
                    mobileSession = null
                )
            }
        }
        val repo = SessionRepository(store, api, api, FakeClock())

        val outcome = repo.login("pessoa@exemplo.com", "senha-teste", rememberMe = true)

        assertTrue(outcome is LoginOutcome.Failure)
        assertTrue((outcome as LoginOutcome.Failure).error.message?.contains("sessão mobile") == true)
        assertNull(store.accessToken)
        assertNull(store.refreshToken)
        assertEquals(SessionState.Unknown, repo.state.value)
    }

    @Test
    fun login_com_sucesso_persiste_refresh_e_autentica() = runTest {
        val store = FakeTokenStore()
        val api = FakeAuthApi().apply {
            loginHandler = {
                app.wattflow.android.data.remote.dto.LoginResponse(
                    success = true,
                    user = fakeUser,
                    mobileSession = fakeMobileSession()
                )
            }
        }
        val repo = SessionRepository(store, api, api, FakeClock())

        val outcome = repo.login("pessoa@exemplo.com", "senha-teste", rememberMe = true)

        assertTrue(outcome is LoginOutcome.Authenticated)
        assertEquals("refresh-teste", store.refreshToken)
        assertEquals("access-teste", store.accessToken)
        assertTrue(repo.state.value is SessionState.Authenticated)
    }

    @Test
    fun logout_tardio_de_restore_nao_ressuscita_sessao() = runTest {
        val store = FakeTokenStore().apply { refreshToken = "refresh-antigo" }
        val gate = CompletableDeferred<Unit>()
        val api = FakeAuthApi().apply {
            refreshHandler = {
                gate.await()
                RetrofitResponse.success(
                    app.wattflow.android.data.remote.dto.RefreshResponse(
                        success = true,
                        mobileSession = fakeMobileSession()
                    )
                )
            }
        }
        val repo = SessionRepository(store, api, api, FakeClock())

        val restoreJob = launch { repo.restore() }
        // Logout durante o restore em voo: invalida o epoch do voo anterior.
        repo.logout()
        gate.complete(Unit)
        restoreJob.cancelAndJoin()

        assertEquals(SessionState.Unauthenticated, repo.state.value)
        assertEquals(1, api.logoutCalls.get())
    }

    @Test
    fun voo_antigo_com_401_nao_apaga_login_novo() = runTest {
        // M1-B2: o clear do ramo de erro tambem e protegido por epoch.
        val store = FakeTokenStore().apply { refreshToken = "refresh-antigo" }
        val gate = CompletableDeferred<Unit>()
        val api = FakeAuthApi().apply {
            refreshHandler = {
                gate.await()
                unauthorizedResponse()
            }
            loginHandler = {
                app.wattflow.android.data.remote.dto.LoginResponse(
                    success = true,
                    user = fakeUser,
                    mobileSession = fakeMobileSession(
                        accessToken = "access-login",
                        refreshToken = "refresh-login"
                    )
                )
            }
        }
        val repo = SessionRepository(store, api, api, FakeClock())

        val restoreJob = async { repo.restore() }
        runCurrent()
        repo.logout()
        val loginOutcome = repo.login("pessoa@exemplo.com", "senha-teste", rememberMe = true)
        assertTrue(loginOutcome is LoginOutcome.Authenticated)

        gate.complete(Unit)
        restoreJob.await()

        assertEquals("access-login", store.accessToken)
        assertEquals("refresh-login", store.refreshToken)
        assertTrue(repo.state.value is SessionState.Authenticated)
        assertEquals(
            "pessoa@exemplo.com",
            (repo.state.value as SessionState.Authenticated).user.email
        )
    }

    @Test
    fun me_tardio_com_401_nao_apaga_login_novo() = runTest {
        val store = FakeTokenStore().apply {
            accessToken = "access-velho"
            refreshToken = "refresh-velho"
        }
        val gate = CompletableDeferred<Unit>()
        val api = FakeAuthApi().apply {
            meHandler = {
                gate.await()
                throw retrofit2.HttpException(
                    RetrofitResponse.error<app.wattflow.android.data.remote.dto.MeResponse>(
                        401,
                        "{}".toResponseBody("application/json".toMediaType())
                    )
                )
            }
            loginHandler = {
                app.wattflow.android.data.remote.dto.LoginResponse(
                    success = true,
                    user = fakeUser,
                    mobileSession = fakeMobileSession(
                        accessToken = "access-login",
                        refreshToken = "refresh-login"
                    )
                )
            }
        }
        val repo = SessionRepository(store, api, api, FakeClock())

        val restoreJob = async { repo.restore() }
        runCurrent()
        repo.login("pessoa@exemplo.com", "senha-teste", rememberMe = true)

        gate.complete(Unit)
        restoreJob.await()

        assertEquals("access-login", store.accessToken)
        assertEquals("refresh-login", store.refreshToken)
        assertTrue(repo.state.value is SessionState.Authenticated)
    }

    @Test
    fun logout_com_access_vencido_renova_antes_de_revogar() = runTest {
        // F3G/D1-H2: logout com access expirado renova UMA vez (single-flight do
        // mutex) antes do logout-device, para a revogacao no servidor acontecer
        // com access valido em vez de depender so do retry do authenticator.
        val store = FakeTokenStore()
        val clock = FakeClock()
        val seenAccessAtLogout = mutableListOf<String?>()
        val api = FakeAuthApi().apply {
            loginHandler = {
                app.wattflow.android.data.remote.dto.LoginResponse(
                    success = true,
                    user = fakeUser,
                    mobileSession = fakeMobileSession(
                        accessToken = "access-velho",
                        refreshToken = "refresh-velho"
                    )
                )
            }
            refreshHandler = {
                RetrofitResponse.success(
                    app.wattflow.android.data.remote.dto.RefreshResponse(
                        success = true,
                        mobileSession = fakeMobileSession(
                            accessToken = "access-novo",
                            refreshToken = "refresh-novo",
                            accessExpiresAt = "2031-01-01T00:20:00.000Z"
                        )
                    )
                )
            }
            logoutHandler = {
                seenAccessAtLogout.add(store.accessToken)
                app.wattflow.android.data.remote.dto.LogoutDeviceResponse(
                    success = true,
                    scope = "current_session"
                )
            }
        }
        val repo = SessionRepository(store, api, api, clock)

        val outcome = repo.login("pessoa@exemplo.com", "senha-teste", rememberMe = true)
        assertTrue(outcome is LoginOutcome.Authenticated)
        clock.advanceMs(200_000_000_000L) // access (2030) vencido no relogio falso

        repo.logout()

        assertEquals(1, api.refreshCalls.get())
        assertEquals(1, api.logoutCalls.get())
        assertEquals("access-novo", seenAccessAtLogout.single())
        assertTrue(store.cleared)
        assertNull(store.accessToken)
        assertNull(store.refreshToken)
        assertEquals(SessionState.Unauthenticated, repo.state.value)
    }

    @Test
    fun logout_tardio_nao_apaga_login_novo() = runTest {
        val store = FakeTokenStore()
        val gate = CompletableDeferred<Unit>()
        val api = FakeAuthApi().apply {
            logoutHandler = {
                gate.await()
                app.wattflow.android.data.remote.dto.LogoutDeviceResponse(
                    success = true,
                    scope = "current_session"
                )
            }
            loginHandler = {
                app.wattflow.android.data.remote.dto.LoginResponse(
                    success = true,
                    user = fakeUser,
                    mobileSession = fakeMobileSession(
                        accessToken = "access-login",
                        refreshToken = "refresh-login"
                    )
                )
            }
        }
        val repo = SessionRepository(store, api, api, FakeClock())

        val logoutJob = async { repo.logout() }
        runCurrent()
        repo.login("pessoa@exemplo.com", "senha-teste", rememberMe = true)

        gate.complete(Unit)
        logoutJob.await()

        assertEquals("access-login", store.accessToken)
        assertEquals("refresh-login", store.refreshToken)
        assertTrue(repo.state.value is SessionState.Authenticated)
    }
}
