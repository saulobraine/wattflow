package app.wattflow.android.core.push

import app.wattflow.android.data.repository.SessionRepository
import app.wattflow.android.data.repository.SessionState
import app.wattflow.android.support.FakeAuthApi
import app.wattflow.android.support.FakeClock
import app.wattflow.android.support.FakeProfileApi
import app.wattflow.android.support.FakePushApi
import app.wattflow.android.support.FakePushInstallStore
import app.wattflow.android.support.FakePushTokenProvider
import app.wattflow.android.support.FakeTokenStore
import app.wattflow.android.support.fakeMobileSession
import app.wattflow.android.support.fakeUser
import app.wattflow.android.ui.profile.ProfileViewModel
import java.io.IOException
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
 * M7 push: oraculos = contadores/pedidos dos fakes + log ordenado
 * compartilhado (desregistro ANTES do logout nos dois fluxos). Token nunca
 * impresso — so asseverado em memoria.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class PushRepositoryTest {

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private class Harness(
        val repo: PushRepository,
        val api: FakePushApi,
        val provider: FakePushTokenProvider,
        val store: FakePushInstallStore,
        val clock: FakeClock,
        val sessionRepository: SessionRepository,
        val authApi: FakeAuthApi,
        val tokenStore: FakeTokenStore
    )

    private fun newHarness(): Harness {
        val clock = FakeClock()
        val api = FakePushApi()
        val provider = FakePushTokenProvider()
        val store = FakePushInstallStore()
        val repo = PushRepository(api, provider, store, clock, "1.0.0")
        val authApi = FakeAuthApi()
        val tokenStore = FakeTokenStore().apply {
            accessToken = "access-teste"
            refreshToken = "refresh-teste"
        }
        val sessionRepository = SessionRepository(tokenStore, authApi, authApi, clock, repo)
        return Harness(repo, api, provider, store, clock, sessionRepository, authApi, tokenStore)
    }

    private fun httpError(code: Int, body: String, retryAfter: String? = null): HttpException {
        val builder = okhttp3.Response.Builder()
            .request(okhttp3.Request.Builder().url("http://127.0.0.1/api/mobile/devices/push-token").build())
            .protocol(okhttp3.Protocol.HTTP_1_1)
            .code(code)
            .message("Error")
            .body(body.toResponseBody("application/json".toMediaType()))
        if (retryAfter != null) builder.header("Retry-After", retryAfter)
        return HttpException(
            RetrofitResponse.error<Any>(
                body.toResponseBody("application/json".toMediaType()),
                builder.build()
            )
        )
    }

    @Test
    fun registro_apos_sessao_payload_exato() = runTest {
        val harness = newHarness()

        harness.repo.onSessionEstablished("user-1")

        assertEquals(1, harness.api.registerCalls.get())
        val request = harness.api.registerRequests.single()
        assertEquals("token-fcm-teste", request.token)
        assertEquals("install-teste", request.deviceId)
        assertEquals("android", request.platform)
        assertEquals("1.0.0", request.appVersion)
        assertTrue(harness.repo.uiState.value.registered)
        assertEquals(null, harness.repo.uiState.value.registerError)
    }

    @Test
    fun segundo_estabelecimento_mesmo_token_nao_repete_post() = runTest {
        val harness = newHarness()

        harness.repo.onSessionEstablished("user-1")
        harness.repo.onSessionEstablished("user-1")

        assertEquals(1, harness.api.registerCalls.get())
    }

    @Test
    fun rotacao_re_registra_com_token_novo() = runTest {
        val harness = newHarness()
        harness.repo.onSessionEstablished("user-1")

        harness.repo.onTokenRotated("token-rotacionado")

        assertEquals(2, harness.api.registerCalls.get())
        assertEquals("token-rotacionado", harness.api.registerRequests.last().token)
    }

    @Test
    fun rotacao_sem_sessao_guarda_e_registra_no_login() = runTest {
        val harness = newHarness()

        harness.repo.onTokenRotated("token-pendente")
        assertEquals(0, harness.api.registerCalls.get())

        harness.repo.onSessionEstablished("user-1")
        assertEquals(1, harness.api.registerCalls.get())
        assertEquals("token-pendente", harness.api.registerRequests.single().token)
    }

    @Test
    fun firebase_ausente_indisponivel_sem_post() = runTest {
        val harness = newHarness()
        harness.provider.configured = false

        harness.repo.refreshAvailability()
        harness.repo.onSessionEstablished("user-1")

        assertEquals(0, harness.api.registerCalls.get())
        assertEquals(
            PushDisplayStatus.Unavailable,
            harness.repo.uiState.value.displayStatus(33)
        )
    }

    @Test
    fun device_limit_409_nomeado_sem_registrar() = runTest {
        val harness = newHarness()
        harness.repo.refreshAvailability()
        harness.api.registerHandler = {
            throw httpError(
                409,
                "{\"success\":false,\"error\":\"device_limit\",\"message\":\"Limite atingido.\"}"
            )
        }

        harness.repo.onSessionEstablished("user-1")

        assertEquals(PushRegisterError.DeviceLimit, harness.repo.uiState.value.registerError)
        assertEquals(false, harness.repo.uiState.value.registered)
        assertEquals(
            PushDisplayStatus.RegisterError,
            harness.repo.uiState.value.displayStatus(33)
        )
    }

    @Test
    fun registro_429_nomeado_com_janela_do_retry_after() = runTest {
        val harness = newHarness()
        harness.api.registerHandler = {
            throw httpError(429, "{\"success\":false,\"message\":\"Muitas tentativas.\"}", "30")
        }

        harness.repo.onSessionEstablished("user-1")

        val error = harness.repo.uiState.value.registerError as PushRegisterError.RateLimited
        assertEquals(harness.clock.nowMs() + 30_000L, error.untilMs)
    }

    @Test
    fun permissao_negada_desativado_e_priming_persiste() = runTest {
        val harness = newHarness()
        harness.repo.refreshAvailability()
        harness.repo.setPermissionGranted(false)

        assertEquals(
            PushDisplayStatus.PermissionDenied,
            harness.repo.uiState.value.displayStatus(33)
        )
        // Abaixo da API 33 a permissao e implicita: nunca Desativadas.
        assertEquals(
            PushDisplayStatus.NotDetermined,
            harness.repo.uiState.value.displayStatus(32)
        )

        harness.repo.markPrimingShown()
        harness.repo.refreshAvailability()
        assertTrue(harness.store.priming)
        assertTrue(harness.repo.uiState.value.primingShown)
    }

    @Test
    fun login_registra_push_e_logout_desregistra_antes_na_ordem() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val harness = newHarness()
        val log = mutableListOf<String>()
        harness.authApi.eventLog = log
        harness.api.eventLog = log
        harness.authApi.loginHandler = {
            app.wattflow.android.data.remote.dto.LoginResponse(
                success = true,
                mobileSession = fakeMobileSession(),
                user = fakeUser
            )
        }

        val outcome = harness.sessionRepository.login("pessoa@exemplo.com", "senha-teste", true)
        assertTrue(outcome is app.wattflow.android.data.repository.LoginOutcome.Authenticated)
        assertEquals(1, harness.api.registerCalls.get())

        harness.sessionRepository.logout()

        val unregisterIndex = log.indexOf("push-unregister")
        val logoutIndex = log.indexOf("auth-logout-device")
        assertTrue("log deve conter os dois eventos: $log", unregisterIndex >= 0 && logoutIndex >= 0)
        assertTrue("DELETE antes do logout-device: $log", unregisterIndex < logoutIndex)
        assertEquals("token-fcm-teste", harness.api.unregisterRequests.single().token)
        assertTrue(harness.sessionRepository.state.value is SessionState.Unauthenticated)
    }

    @Test
    fun delete_falho_nao_bloqueia_logout() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val harness = newHarness()
        harness.api.unregisterHandler = { throw IOException("sem rota") }
        harness.authApi.loginHandler = {
            app.wattflow.android.data.remote.dto.LoginResponse(
                success = true,
                mobileSession = fakeMobileSession(),
                user = fakeUser
            )
        }
        harness.sessionRepository.login("pessoa@exemplo.com", "senha-teste", true)

        harness.sessionRepository.logout()

        assertEquals(1, harness.authApi.logoutCalls.get())
        assertTrue(harness.sessionRepository.state.value is SessionState.Unauthenticated)
        assertTrue(harness.repo.uiState.value.registerError is PushRegisterError.Failed)
    }

    @Test
    fun logout_global_desregistra_antes_do_logout_all() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val harness = newHarness()
        val log = mutableListOf<String>()
        harness.authApi.eventLog = log
        harness.api.eventLog = log
        val profileApi = FakeProfileApi()
        val sessionRepository = SessionRepository(
            harness.tokenStore, harness.authApi, harness.authApi, harness.clock
        )
        val vm = ProfileViewModel(profileApi, harness.authApi, sessionRepository, harness.repo)
        runCurrent()

        vm.requestLogoutAll()
        vm.confirmLogoutAll()
        runCurrent()

        val unregisterIndex = log.indexOf("push-unregister")
        val logoutAllIndex = log.indexOf("auth-logout-all")
        assertTrue("log deve conter os dois eventos: $log", unregisterIndex >= 0 && logoutAllIndex >= 0)
        assertTrue("DELETE antes do logout global: $log", unregisterIndex < logoutAllIndex)
    }

    // ---------- PushNotifications (puro) ----------

    @Test
    fun notificacao_generica_detalhe_fora_do_texto() {
        val content = PushNotifications.contentFor(
            eventType = "storm",
            deepLink = "wattflow://storm",
            detail = "Detalhe operacional interno"
        )

        assertEquals("WattFlow", content.title)
        assertEquals("Você tem um alerta no WattFlow.", content.text)
        assertTrue(!content.text.contains("Detalhe operacional interno"))
        assertTrue(!content.title.contains("Detalhe operacional interno"))
        assertEquals("storm", content.eventType)
        assertEquals("Detalhe operacional interno", content.detail)
    }

    @Test
    fun deep_link_mapeado_conhecido_e_desconhecido() {
        assertEquals("settings", PushNotifications.routeFor("battery_health"))
        assertEquals("settings", PushNotifications.routeFor("health"))
        assertEquals("dashboard", PushNotifications.routeFor("storm"))
        assertEquals("dashboard", PushNotifications.routeFor("tipo-desconhecido"))
        assertEquals("dashboard", PushNotifications.routeFor(null))
        assertEquals("storm", PushNotifications.deepLinkType("wattflow://storm"))
        assertEquals(
            "settings",
            PushNotifications.contentFor(null, "wattflow://battery_health", "x").targetRoute
        )
    }
}
