package app.wattflow.android.ui.login

import app.wattflow.android.data.repository.LoginOutcome
import app.wattflow.android.data.repository.SessionRepository
import app.wattflow.android.data.repository.SessionState
import app.wattflow.android.data.remote.dto.LoginResponse
import app.wattflow.android.support.FakeAuthApi
import app.wattflow.android.support.FakeClock
import app.wattflow.android.support.FakeTokenStore
import app.wattflow.android.support.fakeMobileSession
import app.wattflow.android.support.fakeUser
import java.io.IOException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.HttpException
import retrofit2.Response as RetrofitResponse

@OptIn(ExperimentalCoroutinesApi::class)
class LoginViewModelTest {

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun unauthorizedHttp(message: String): HttpException {
        val body = "{\"success\":false,\"message\":\"$message\"}"
        return HttpException(
            RetrofitResponse.error<LoginResponse>(
                401,
                body.toResponseBody("application/json".toMediaType())
            )
        )
    }

    private fun rateLimitedHttp(): HttpException {
        val body = "{\"success\":false,\"message\":\"Muitas tentativas.\"}"
        val raw = okhttp3.Response.Builder()
            .request(
                okhttp3.Request.Builder().url("http://127.0.0.1/api/auth/login").build()
            )
            .protocol(okhttp3.Protocol.HTTP_1_1)
            .code(429)
            .message("Too Many Requests")
            .header("Retry-After", "30")
            .body(body.toResponseBody("application/json".toMediaType()))
            .build()
        return HttpException(
            RetrofitResponse.error<LoginResponse>(
                body.toResponseBody("application/json".toMediaType()),
                raw
            )
        )
    }

    @Test
    fun duplo_submit_dispara_um_unico_post_e_autentica() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val store = FakeTokenStore()
        val gate = CompletableDeferred<Unit>()
        val api = FakeAuthApi().apply {
            loginHandler = {
                gate.await()
                LoginResponse(success = true, user = fakeUser, mobileSession = fakeMobileSession())
            }
        }
        val repo = SessionRepository(store, api, api, FakeClock())
        val vm = LoginViewModel(repo, FakeClock())
        vm.onEmailChange("pessoa@exemplo.com")
        vm.onPasswordChange("senha-teste")

        vm.submitLogin()
        vm.submitLogin()
        runCurrent()

        assertEquals(1, api.loginCalls.get())

        gate.complete(Unit)
        runCurrent()

        assertTrue(repo.state.value is SessionState.Authenticated)
        assertTrue(!vm.uiState.value.isSubmitting)
    }

    @Test
    fun fluxo_totp_sem_sessao_intermediaria_e_com_mesmo_remember_me() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val store = FakeTokenStore()
        val api = FakeAuthApi().apply {
            loginHandler = {
                LoginResponse(
                    success = true,
                    requiresTwoFactor = true,
                    challengeToken = "desafio-teste"
                )
            }
            totpHandler = {
                LoginResponse(success = true, user = fakeUser, mobileSession = fakeMobileSession())
            }
        }
        val repo = SessionRepository(store, api, api, FakeClock())
        val vm = LoginViewModel(repo, FakeClock())
        vm.onEmailChange("pessoa@exemplo.com")
        vm.onPasswordChange("senha-teste")
        vm.onRememberMeChange(false)

        vm.submitLogin()
        runCurrent()

        assertEquals(LoginStep.Totp, vm.uiState.value.step)
        assertEquals("", vm.uiState.value.password)
        assertNull(store.accessToken)
        assertTrue(repo.state.value !is SessionState.Authenticated)

        vm.onTotpCodeChange("123456")
        vm.submitTotp()
        runCurrent()

        assertEquals(false, api.lastTotpRequest?.rememberMe)
        assertEquals("desafio-teste", api.lastTotpRequest?.challengeToken)
        assertTrue(repo.state.value is SessionState.Authenticated)
    }

    @Test
    fun erro_401_exibe_mensagem_do_servidor_sem_cooldown() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeAuthApi().apply {
            loginHandler = { throw unauthorizedHttp("Credenciais inválidas.") }
        }
        val repo = SessionRepository(FakeTokenStore(), api, api, FakeClock())
        val vm = LoginViewModel(repo, FakeClock())
        vm.onEmailChange("pessoa@exemplo.com")
        vm.onPasswordChange("errada")

        vm.submitLogin()
        runCurrent()

        assertEquals("Credenciais inválidas.", vm.uiState.value.errorMessage)
        assertEquals(0, vm.uiState.value.cooldownSeconds)
        assertTrue(repo.state.value !is SessionState.Authenticated)
    }

    @Test
    fun erro_429_bloqueia_novo_submit_ate_retry_after() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val clock = FakeClock()
        val api = FakeAuthApi().apply {
            loginHandler = { throw rateLimitedHttp() }
        }
        val repo = SessionRepository(FakeTokenStore(), api, api, clock)
        val vm = LoginViewModel(repo, clock)
        vm.onEmailChange("pessoa@exemplo.com")
        vm.onPasswordChange("senha-teste")

        vm.submitLogin()
        runCurrent()

        assertEquals(1, api.loginCalls.get())
        val cooldown = vm.uiState.value.cooldownSeconds
        assertTrue("cooldown esperado ~30s, foi $cooldown", cooldown in 29..30)

        vm.submitLogin()
        runCurrent()
        assertEquals(1, api.loginCalls.get())

        clock.advanceMs(31_000)
        advanceTimeBy(600)
        runCurrent()
        assertEquals(0, vm.uiState.value.cooldownSeconds)

        vm.submitLogin()
        runCurrent()
        assertEquals(2, api.loginCalls.get())

        // Encerra o ticker do segundo cooldown antes do fim do runTest:
        // o FakeClock so avanca manualmente, senao advanceUntilIdle giraria para sempre.
        clock.advanceMs(31_000)
        advanceTimeBy(600)
        runCurrent()
        assertEquals(0, vm.uiState.value.cooldownSeconds)
    }

    @Test
    fun erro_de_rede_vira_mensagem_offline_sem_sessao() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeAuthApi().apply {
            loginHandler = { throw IOException("sem rota") }
        }
        val repo = SessionRepository(FakeTokenStore(), api, api, FakeClock())
        val vm = LoginViewModel(repo, FakeClock())
        vm.onEmailChange("pessoa@exemplo.com")
        vm.onPasswordChange("senha-teste")

        vm.submitLogin()
        runCurrent()

        assertEquals("Sem conexão com o servidor.", vm.uiState.value.errorMessage)
        assertTrue(repo.state.value !is SessionState.Authenticated)
    }
}
