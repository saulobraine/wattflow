package app.wattflow.android.ui.register

import app.wattflow.android.data.remote.dto.RegisterResponseDto
import app.wattflow.android.data.repository.SessionRepository
import app.wattflow.android.data.repository.SessionState
import app.wattflow.android.support.FakeAuthApi
import app.wattflow.android.support.FakeClock
import app.wattflow.android.support.FakeTokenStore
import app.wattflow.android.support.fakeMobileSession
import app.wattflow.android.support.fakeUser
import app.wattflow.android.ui.login.LoginViewModel
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.HttpException
import retrofit2.Response as RetrofitResponse

/**
 * M7 cadastro (freeze F9A §5): 403/409/400 nomeados, sucesso sem par volta
 * ao Login com pre-preenchimento, com par estabelece a sessao; duplo toque
 * = 1 POST. Oraculos = contadores do fake + SessionState do repositorio.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class RegisterViewModelTest {

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private class Harness(
        val viewModel: RegisterViewModel,
        val authApi: FakeAuthApi,
        val sessionRepository: SessionRepository,
        val store: FakeTokenStore
    )

    private fun newHarness(authApi: FakeAuthApi = FakeAuthApi()): Harness {
        val clock = FakeClock()
        val store = FakeTokenStore()
        val sessionRepository = SessionRepository(store, authApi, authApi, clock)
        val vm = RegisterViewModel(sessionRepository, clock)
        return Harness(vm, authApi, sessionRepository, store)
    }

    private fun httpError(code: Int, body: String): HttpException {
        val raw = okhttp3.Response.Builder()
            .request(okhttp3.Request.Builder().url("http://127.0.0.1/api/auth/register").build())
            .protocol(okhttp3.Protocol.HTTP_1_1)
            .code(code)
            .message("Error")
            .body(body.toResponseBody("application/json".toMediaType()))
            .build()
        return HttpException(
            RetrofitResponse.error<Any>(
                body.toResponseBody("application/json".toMediaType()),
                raw
            )
        )
    }

    private fun filled(harness: Harness) {
        harness.viewModel.onEmailChange("nova@exemplo.com")
        harness.viewModel.onPasswordChange("senha-valida-123")
    }

    @Test
    fun flag_desligada_403_nomeado_sem_sessao() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeAuthApi().apply {
            registerHandler = {
                throw httpError(
                    403,
                    "{\"success\":false,\"message\":\"O cadastro público de novas contas está desativado no momento.\"}"
                )
            }
        }
        val harness = newHarness(api)
        filled(harness)

        harness.viewModel.submit()
        runCurrent()

        assertEquals(
            RegisterErrorState.RegistrationDisabled,
            harness.viewModel.uiState.value.error
        )
        assertEquals(1, api.registerCalls.get())
        assertTrue(harness.sessionRepository.state.value !is SessionState.Authenticated)
    }

    @Test
    fun email_duplicado_409_nomeado() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeAuthApi().apply {
            registerHandler = {
                throw httpError(
                    409,
                    "{\"success\":false,\"message\":\"Este email ja esta em uso.\"}"
                )
            }
        }
        val harness = newHarness(api)
        filled(harness)

        harness.viewModel.submit()
        runCurrent()

        assertEquals(
            RegisterErrorState.EmailInUse,
            harness.viewModel.uiState.value.error
        )
    }

    @Test
    fun senha_curta_400_do_servidor_nomeado() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeAuthApi().apply {
            registerHandler = {
                throw httpError(
                    400,
                    "{\"success\":false,\"message\":\"A senha precisa de pelo menos 12 caracteres.\"}"
                )
            }
        }
        val harness = newHarness(api)
        filled(harness)

        harness.viewModel.submit()
        runCurrent()

        val error = harness.viewModel.uiState.value.error as RegisterErrorState.PolicyRejected
        assertEquals("A senha precisa de pelo menos 12 caracteres.", error.message)
        assertEquals("", harness.viewModel.uiState.value.password)
    }

    @Test
    fun sucesso_sem_par_mobile_volta_ao_login_com_prefill() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeAuthApi().apply {
            registerHandler = {
                RegisterResponseDto(
                    success = true,
                    message = "Conta criada.",
                    user = fakeUser,
                    mobileSession = null
                )
            }
        }
        val harness = newHarness(api)
        filled(harness)

        harness.viewModel.submit()
        runCurrent()

        assertEquals(
            RegisterNavigation.OpenLogin("nova@exemplo.com"),
            harness.viewModel.uiState.value.navigation
        )
        assertTrue(harness.sessionRepository.state.value !is SessionState.Authenticated)
    }

    @Test
    fun sucesso_com_par_mobile_estabelece_sessao() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeAuthApi().apply {
            registerHandler = {
                RegisterResponseDto(
                    success = true,
                    user = fakeUser,
                    mobileSession = fakeMobileSession()
                )
            }
        }
        val harness = newHarness(api)
        filled(harness)

        harness.viewModel.submit()
        runCurrent()

        assertEquals(
            RegisterNavigation.OpenDashboard,
            harness.viewModel.uiState.value.navigation
        )
        assertTrue(harness.sessionRepository.state.value is SessionState.Authenticated)
        assertEquals("access-teste", harness.store.accessToken)
    }

    @Test
    fun duplo_toque_um_post() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val gate = CompletableDeferred<Unit>()
        val api = FakeAuthApi().apply {
            registerHandler = {
                gate.await()
                RegisterResponseDto(success = true, user = fakeUser, mobileSession = null)
            }
        }
        val harness = newHarness(api)
        filled(harness)

        harness.viewModel.submit()
        harness.viewModel.submit()
        runCurrent()
        assertEquals(1, api.registerCalls.get())

        gate.complete(Unit)
        runCurrent()
        assertEquals(
            RegisterNavigation.OpenLogin("nova@exemplo.com"),
            harness.viewModel.uiState.value.navigation
        )
    }

    @Test
    fun login_pos_cadastro_prefill_e_aviso() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val clock = FakeClock()
        val api = FakeAuthApi()
        val repo = SessionRepository(FakeTokenStore(), api, api, clock)
        val vm = LoginViewModel(repo, clock)

        // Mesmas chamadas que a LoginScreen faz ao entrar com argumentos.
        vm.onEmailChange("nova@exemplo.com")
        vm.showRegisteredNotice()
        runCurrent()

        assertEquals("nova@exemplo.com", vm.uiState.value.email)
        assertEquals(true, vm.uiState.value.registeredNotice)

        vm.dismissRegisteredNotice()
        assertEquals(false, vm.uiState.value.registeredNotice)
    }
}
