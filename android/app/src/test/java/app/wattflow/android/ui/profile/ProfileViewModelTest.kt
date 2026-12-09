package app.wattflow.android.ui.profile

import app.wattflow.android.data.remote.dto.ProfileDataDto
import app.wattflow.android.data.remote.dto.ProfileGetResponseDto
import app.wattflow.android.data.remote.dto.ProfilePatchResponseDto
import app.wattflow.android.data.remote.dto.TwoFactorResponseDto
import app.wattflow.android.data.repository.SessionRepository
import app.wattflow.android.data.repository.SessionState
import app.wattflow.android.support.FakeAuthApi
import app.wattflow.android.support.FakeClock
import app.wattflow.android.support.FakeProfileApi
import app.wattflow.android.support.FakeTokenStore
import app.wattflow.android.support.ProfileDataDtoFixture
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
 * Defesas do M6 (freeze): email so com senha (400/401/409 nomeados, sessao
 * intacta no 401 de PATCH), senha nova so encerra apos o aviso, 2FA
 * SETUP/VERIFY sem logout e DISABLE com confirmacao, sessoes com
 * 400/404/501 nomeados e trava de voo. Oraculos = contadores/registros
 * dos fakes e o SessionState do repositorio real.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class ProfileViewModelTest {

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private class Harness(
        val viewModel: ProfileViewModel,
        val profileApi: FakeProfileApi,
        val authApi: FakeAuthApi,
        val sessionRepository: SessionRepository,
        val store: FakeTokenStore
    )

    private fun newHarness(
        profileApi: FakeProfileApi = FakeProfileApi(),
        authApi: FakeAuthApi = FakeAuthApi()
    ): Harness {
        val clock = FakeClock()
        val store = FakeTokenStore().apply {
            accessToken = "access-teste"
            refreshToken = "refresh-teste"
        }
        val sessionRepository = SessionRepository(store, authApi, authApi, clock)
        val vm = ProfileViewModel(profileApi, authApi, sessionRepository)
        return Harness(vm, profileApi, authApi, sessionRepository, store)
    }

    private fun loaded(vm: ProfileViewModel): ProfileUiState.Loaded =
        vm.uiState.value as ProfileUiState.Loaded

    private suspend fun Harness.authenticate() {
        sessionRepository.restore()
        assertTrue(sessionRepository.state.value is SessionState.Authenticated)
    }

    private fun httpError(code: Int, body: String): HttpException {
        val raw = okhttp3.Response.Builder()
            .request(okhttp3.Request.Builder().url("http://127.0.0.1/api/auth/profile").build())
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

    @Test
    fun carga_ok_preenche_dados_e_sessoes() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val harness = newHarness()
        runCurrent()

        val state = loaded(harness.viewModel)
        assertEquals("usuario@exemplo.com", state.email)
        assertEquals("Usuário Teste", state.fullName)
        assertEquals(false, state.twoFactorEnabled)
        assertEquals("2030-01-01T00:00:00.000Z", state.createdAt)

        val sessions = state.sessions as SessionsUiState.Ready
        assertEquals(2, sessions.sessions.size)
        assertEquals(true, sessions.sessions.first().isCurrent)
    }

    @Test
    fun sessoes_que_resolvem_antes_do_perfil_nao_se_perdem() = runTest {
        // Corrida do init: lista pronta antes do GET de perfil terminar;
        // o campo do VM preserva o Ready ate o Loaded nascer.
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val gate = CompletableDeferred<Unit>()
        val api = FakeProfileApi().apply {
            getHandler = {
                gate.await()
                ProfileGetResponseDto(success = true, data = ProfileDataDtoFixture.profile)
            }
        }
        val harness = newHarness(api)
        runCurrent()
        assertTrue(harness.viewModel.uiState.value is ProfileUiState.Loading)

        gate.complete(Unit)
        runCurrent()

        val sessions = loaded(harness.viewModel).sessions
        assertTrue(sessions is SessionsUiState.Ready)
        assertEquals(2, (sessions as SessionsUiState.Ready).sessions.size)
    }

    @Test
    fun salvar_nome_sucesso_envia_apenas_o_nome() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeProfileApi().apply {
            patchHandler = {
                ProfilePatchResponseDto(
                    success = true,
                    data = ProfileDataDtoFixture.profile.copy(fullName = "Novo Nome")
                )
            }
        }
        val harness = newHarness(api)
        runCurrent()

        harness.viewModel.onNameChange("Novo Nome")
        harness.viewModel.saveProfile()
        runCurrent()

        assertEquals(1, api.patchCalls.get())
        val request = api.lastPatchRequest!!
        assertEquals("Novo Nome", request.fullName)
        assertEquals(null, request.email)
        assertEquals(null, request.currentPassword)
        assertEquals(ProfileSaveState.Saved, loaded(harness.viewModel).profileSaveState)
        assertEquals("Novo Nome", loaded(harness.viewModel).fullName)
    }

    @Test
    fun email_sem_senha_exige_senha_localmente_sem_patch() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val harness = newHarness()
        runCurrent()

        harness.viewModel.onEmailChange("novo@exemplo.com")
        harness.viewModel.saveProfile()
        runCurrent()

        assertEquals(0, harness.profileApi.patchCalls.get())
        assertTrue(
            loaded(harness.viewModel).profileSaveState is ProfileSaveState.EmailNeedsPassword
        )
    }

    @Test
    fun email_senha_errada_401_nomeado_e_sessao_intacta() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeProfileApi().apply {
            patchHandler = {
                throw httpError(401, "{\"success\":false,\"message\":\"Senha atual incorreta.\"}")
            }
        }
        val harness = newHarness(api)
        harness.authenticate()
        runCurrent()

        harness.viewModel.onEmailChange("novo@exemplo.com")
        harness.viewModel.onEmailPasswordChange("senha-errada")
        harness.viewModel.saveProfile()
        runCurrent()

        val state = loaded(harness.viewModel)
        assertTrue(state.profileSaveState is ProfileSaveState.WrongPassword)
        assertEquals("", state.emailPasswordInput)
        assertTrue(harness.sessionRepository.state.value is SessionState.Authenticated)
    }

    @Test
    fun email_ja_em_uso_409_nomeado() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeProfileApi().apply {
            patchHandler = {
                throw httpError(
                    409,
                    "{\"success\":false,\"error\":\"email_in_use\"," +
                        "\"message\":\"Este email já está em uso.\"}"
                )
            }
        }
        val harness = newHarness(api)
        runCurrent()

        harness.viewModel.onEmailChange("ocupado@exemplo.com")
        harness.viewModel.onEmailPasswordChange("senha-atual-ok")
        harness.viewModel.saveProfile()
        runCurrent()

        val saveState = loaded(harness.viewModel).profileSaveState
        assertTrue(saveState is ProfileSaveState.EmailInUse)
        assertEquals("Este email já está em uso.", (saveState as ProfileSaveState.EmailInUse).message)
    }

    @Test
    fun patch_400_de_senha_obrigatoria_vira_email_needs_password() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeProfileApi().apply {
            patchHandler = {
                throw httpError(
                    400,
                    "{\"success\":false,\"error\":\"email_requires_password\"," +
                        "\"message\":\"Current password is required to change the email.\"}"
                )
            }
        }
        val harness = newHarness(api)
        runCurrent()

        harness.viewModel.onEmailChange("novo@exemplo.com")
        harness.viewModel.onEmailPasswordChange("qualquer-uma")
        harness.viewModel.saveProfile()
        runCurrent()

        assertTrue(
            loaded(harness.viewModel).profileSaveState is ProfileSaveState.EmailNeedsPassword
        )
    }

    @Test
    fun senha_curta_e_rejeitada_localmente_sem_post() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val harness = newHarness()
        runCurrent()

        harness.viewModel.onCurrentPasswordChange("senha-atual-ok")
        harness.viewModel.onNewPasswordChange("curta")
        harness.viewModel.changePassword()
        runCurrent()

        assertEquals(0, harness.profileApi.changePasswordCalls.get())
        assertTrue(
            loaded(harness.viewModel).passwordChangeState is PasswordChangeState.PolicyRejected
        )
    }

    @Test
    fun senha_atual_errada_400_inline_e_limpa_os_campos() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeProfileApi().apply {
            changePasswordHandler = {
                throw httpError(
                    400,
                    "{\"success\":false,\"message\":\"A senha atual digitada está incorreta.\"}"
                )
            }
        }
        val harness = newHarness(api)
        harness.authenticate()
        runCurrent()

        harness.viewModel.onCurrentPasswordChange("errada")
        harness.viewModel.onNewPasswordChange("nova-senha-valida-1")
        harness.viewModel.changePassword()
        runCurrent()

        val state = loaded(harness.viewModel)
        assertTrue(state.passwordChangeState is PasswordChangeState.WrongCurrent)
        assertEquals(
            "A senha atual digitada está incorreta.",
            (state.passwordChangeState as PasswordChangeState.WrongCurrent).message
        )
        assertEquals("", state.currentPasswordInput)
        assertEquals("", state.newPasswordInput)
        assertTrue(harness.sessionRepository.state.value is SessionState.Authenticated)
    }

    @Test
    fun trocar_senha_sucesso_so_encerra_apos_confirmacao_do_aviso() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val harness = newHarness()
        harness.authenticate()
        runCurrent()

        harness.viewModel.onCurrentPasswordChange("senha-atual-ok")
        harness.viewModel.onNewPasswordChange("nova-senha-valida-1")
        harness.viewModel.changePassword()
        runCurrent()

        assertEquals(1, harness.profileApi.changePasswordCalls.get())
        assertEquals(
            PasswordChangeState.Changed,
            loaded(harness.viewModel).passwordChangeState
        )
        // Antes do OK do aviso, a sessao segue valida.
        assertTrue(harness.sessionRepository.state.value is SessionState.Authenticated)

        harness.viewModel.confirmPasswordChangedLogout()
        runCurrent()
        assertTrue(harness.sessionRepository.state.value is SessionState.Unauthenticated)
    }

    @Test
    fun dois_toques_trocar_senha_emitem_um_post() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val gate = CompletableDeferred<Unit>()
        val api = FakeProfileApi().apply {
            changePasswordHandler = {
                gate.await()
                app.wattflow.android.data.remote.dto.SimpleAuthResponseDto(success = true)
            }
        }
        val harness = newHarness(api)
        runCurrent()

        harness.viewModel.onCurrentPasswordChange("senha-atual-ok")
        harness.viewModel.onNewPasswordChange("nova-senha-valida-1")
        harness.viewModel.changePassword()
        harness.viewModel.changePassword()
        runCurrent()
        assertEquals(1, api.changePasswordCalls.get())

        gate.complete(Unit)
        runCurrent()
        assertEquals(
            PasswordChangeState.Changed,
            loaded(harness.viewModel).passwordChangeState
        )
    }

    @Test
    fun setup_2fa_expoe_segredo_e_verify_habilita_sem_logout() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val harness = newHarness()
        harness.authenticate()
        runCurrent()

        harness.viewModel.startTwoFactorSetup()
        runCurrent()

        val setup = loaded(harness.viewModel).twoFactor as TwoFactorUiState.SetupReady
        assertEquals("SEGREDO-DE-TESTE", setup.secret)
        assertEquals(true, setup.qrAvailable)
        assertEquals("SETUP", harness.profileApi.twoFactorRequests.single().action)

        harness.viewModel.onTwoFactorTokenChange("123456")
        harness.viewModel.onTwoFactorPasswordChange("senha-atual-ok")
        harness.viewModel.verifyTwoFactor()
        runCurrent()

        val verify = harness.profileApi.twoFactorRequests.last()
        assertEquals("VERIFY_AND_ENABLE", verify.action)
        assertEquals("123456", verify.token)
        assertEquals("senha-atual-ok", verify.currentPassword)

        val state = loaded(harness.viewModel)
        assertEquals(TwoFactorUiState.Enabled, state.twoFactor)
        assertEquals(true, state.twoFactorEnabled)
        assertEquals("", state.twoFactorPasswordInput)
        assertTrue(harness.sessionRepository.state.value is SessionState.Authenticated)
    }

    @Test
    fun verify_ja_habilitado_409_vira_already_enabled() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeProfileApi().apply {
            twoFactorHandler = { request ->
                if (request.action == "VERIFY_AND_ENABLE") {
                    throw httpError(
                        409,
                        "{\"success\":false,\"message\":\"O 2FA já está ativo.\"}"
                    )
                }
                app.wattflow.android.support.FakeProfileApi().twoFactorHandler(request)
            }
        }
        val harness = newHarness(api)
        runCurrent()

        harness.viewModel.startTwoFactorSetup()
        runCurrent()
        harness.viewModel.onTwoFactorTokenChange("123456")
        harness.viewModel.onTwoFactorPasswordChange("senha-atual-ok")
        harness.viewModel.verifyTwoFactor()
        runCurrent()

        assertTrue(loaded(harness.viewModel).twoFactor is TwoFactorUiState.AlreadyEnabled)
    }

    @Test
    fun disable_exige_confirmacao_e_senha() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeProfileApi().apply {
            getHandler = {
                ProfileGetResponseDto(
                    success = true,
                    data = ProfileDataDtoFixture.profile.copy(twoFactorEnabled = true)
                )
            }
        }
        val harness = newHarness(api)
        runCurrent()
        assertEquals(TwoFactorUiState.Enabled, loaded(harness.viewModel).twoFactor)

        harness.viewModel.requestDisableTwoFactor()
        harness.viewModel.confirmDisableTwoFactor()
        runCurrent()
        // Sem senha: nenhum POST.
        assertEquals(0, api.twoFactorRequests.size)
        assertTrue(loaded(harness.viewModel).twoFactor is TwoFactorUiState.Failed)

        harness.viewModel.onTwoFactorPasswordChange("senha-atual-ok")
        harness.viewModel.requestDisableTwoFactor()
        harness.viewModel.confirmDisableTwoFactor()
        runCurrent()

        val disable = api.twoFactorRequests.single()
        assertEquals("DISABLE", disable.action)
        assertEquals("senha-atual-ok", disable.currentPassword)
        val state = loaded(harness.viewModel)
        assertEquals(TwoFactorUiState.Idle, state.twoFactor)
        assertEquals(false, state.twoFactorEnabled)
    }

    @Test
    fun cancelar_setup_2fa_nao_emite_verify() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val harness = newHarness()
        runCurrent()

        harness.viewModel.startTwoFactorSetup()
        runCurrent()
        harness.viewModel.onTwoFactorTokenChange("123456")
        harness.viewModel.cancelTwoFactorSetup()
        runCurrent()

        assertEquals(listOf("SETUP"), harness.profileApi.twoFactorRequests.map { it.action })
        val state = loaded(harness.viewModel)
        assertEquals(TwoFactorUiState.Idle, state.twoFactor)
        assertEquals(false, state.twoFactorEnabled)
        assertEquals("", state.twoFactorTokenInput)
    }

    @Test
    fun sessoes_501_vira_unavailable_nomeado() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeProfileApi().apply {
            listSessionsHandler = {
                throw httpError(501, "{\"success\":false,\"message\":\"Não implementado.\"}")
            }
        }
        val harness = newHarness(api)
        runCurrent()

        assertEquals(
            SessionsUiState.Unavailable,
            loaded(harness.viewModel).sessions
        )
    }

    @Test
    fun revogar_sessao_atual_e_recusado_localmente() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val harness = newHarness()
        runCurrent()

        val current = ProfileDataDtoFixture.sessions.first { it.isCurrent == true }
        harness.viewModel.requestRevoke(current)
        runCurrent()

        assertEquals(0, harness.profileApi.revokeCalls.get())
        assertTrue(
            (loaded(harness.viewModel).sessionsMessage ?: "").contains("sessão atual")
        )
    }

    @Test
    fun revogar_outra_duplo_toque_um_delete_e_recarrega() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val gate = CompletableDeferred<Unit>()
        val api = FakeProfileApi().apply {
            revokeHandler = {
                gate.await()
                app.wattflow.android.data.remote.dto.RevokeSessionsResponseDto(
                    success = true,
                    data = app.wattflow.android.data.remote.dto.RevokeSessionsDataDto(
                        revokedCount = 1
                    )
                )
            }
        }
        val harness = newHarness(api)
        runCurrent()
        val listCallsBefore = api.listSessionsCalls.get()

        val web = ProfileDataDtoFixture.sessions.first { it.isCurrent != true }
        harness.viewModel.requestRevoke(web)
        harness.viewModel.confirmRevoke()
        harness.viewModel.confirmRevoke()
        runCurrent()
        assertEquals(1, api.revokeCalls.get())
        assertEquals(listOf(web.id), api.revokedIds.toList())

        gate.complete(Unit)
        runCurrent()

        assertEquals("Sessão encerrada.", loaded(harness.viewModel).sessionsMessage)
        assertEquals(listCallsBefore + 1, api.listSessionsCalls.get())
    }

    @Test
    fun revogar_inexistente_404_nomeado_e_recarrega() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeProfileApi().apply {
            revokeHandler = {
                throw httpError(404, "{\"success\":false,\"message\":\"Sessão não encontrada.\"}")
            }
        }
        val harness = newHarness(api)
        runCurrent()
        val listCallsBefore = api.listSessionsCalls.get()

        val web = ProfileDataDtoFixture.sessions.first { it.isCurrent != true }
        harness.viewModel.requestRevoke(web)
        harness.viewModel.confirmRevoke()
        runCurrent()

        assertEquals(
            "Sessão não encontrada.",
            loaded(harness.viewModel).sessionsMessage
        )
        assertEquals(listCallsBefore + 1, api.listSessionsCalls.get())
    }

    @Test
    fun encerrar_outras_mostra_a_contagem_do_servidor() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val harness = newHarness()
        runCurrent()

        harness.viewModel.requestRevokeOthers()
        harness.viewModel.confirmRevokeOthers()
        runCurrent()

        assertEquals(1, harness.profileApi.revokeOthersCalls.get())
        assertEquals(
            "Sessões encerradas: 2",
            loaded(harness.viewModel).sessionsMessage
        )
    }

    @Test
    fun logout_global_cancelado_nao_chama_api() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val harness = newHarness()
        runCurrent()

        harness.viewModel.requestLogoutAll()
        harness.viewModel.cancelLogoutAll()
        runCurrent()

        assertEquals(0, harness.authApi.logoutAllCalls.get())
    }

    @Test
    fun logout_global_confirmado_limpa_a_sessao_local() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val harness = newHarness()
        harness.authenticate()
        runCurrent()

        harness.viewModel.requestLogoutAll()
        harness.viewModel.confirmLogoutAll()
        runCurrent()

        assertEquals(1, harness.authApi.logoutAllCalls.get())
        assertTrue(harness.sessionRepository.state.value is SessionState.Unauthenticated)
    }

    @Test
    fun carga_401_limpa_a_sessao_e_vira_load_error() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeProfileApi().apply {
            getHandler = {
                throw httpError(401, "{\"success\":false,\"message\":\"Sessão expirada.\"}")
            }
        }
        val harness = newHarness(api)
        harness.authenticate()
        runCurrent()

        assertTrue(harness.viewModel.uiState.value is ProfileUiState.LoadError)
        assertTrue(harness.sessionRepository.state.value is SessionState.Unauthenticated)
    }

    @Test
    fun lista_de_sessoes_falha_nao_toca_o_perfil_carregado() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeProfileApi().apply {
            listSessionsHandler = { throw java.io.IOException("sem rota") }
        }
        val harness = newHarness(api)
        runCurrent()

        val state = loaded(harness.viewModel)
        assertEquals("usuario@exemplo.com", state.email)
        assertTrue(state.sessions is SessionsUiState.Failed)
    }

    @Test
    fun verify_senha_errada_401_preserva_setup_ready_e_retry_conclui() = runTest {
        // F8G/F8J: 401 nomeado, SetupReady (segredo/QR) preservado com o
        // erro visivel, sessao intacta; retry com a senha certa conclui
        // sem novo SETUP (1 unico SETUP no registro).
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        var verifyAttempts = 0
        val api = FakeProfileApi().apply {
            twoFactorHandler = { request ->
                if (request.action == "VERIFY_AND_ENABLE") {
                    verifyAttempts++
                    if (verifyAttempts == 1) {
                        throw httpError(401, "{\"success\":false,\"message\":\"Senha atual incorreta.\"}")
                    }
                    TwoFactorResponseDto(success = true)
                } else {
                    FakeProfileApi().twoFactorHandler(request)
                }
            }
        }
        val harness = newHarness(api)
        harness.authenticate()
        runCurrent()

        harness.viewModel.startTwoFactorSetup()
        runCurrent()
        harness.viewModel.onTwoFactorTokenChange("123456")
        harness.viewModel.onTwoFactorPasswordChange("senha-errada")
        harness.viewModel.verifyTwoFactor()
        runCurrent()

        val preserved = loaded(harness.viewModel).twoFactor as TwoFactorUiState.SetupReady
        assertEquals("SEGREDO-DE-TESTE", preserved.secret)
        assertEquals(true, preserved.qrAvailable)
        assertEquals("Senha atual incorreta.", preserved.errorMessage)
        assertTrue(harness.sessionRepository.state.value is SessionState.Authenticated)

        harness.viewModel.onTwoFactorTokenChange("654321")
        harness.viewModel.onTwoFactorPasswordChange("senha-certa")
        harness.viewModel.verifyTwoFactor()
        runCurrent()

        val state = loaded(harness.viewModel)
        assertEquals(TwoFactorUiState.Enabled, state.twoFactor)
        assertEquals(true, state.twoFactorEnabled)
        assertEquals(1, api.twoFactorRequests.count { it.action == "SETUP" })
        assertEquals(2, api.twoFactorRequests.count { it.action == "VERIFY_AND_ENABLE" })
        assertTrue(harness.sessionRepository.state.value is SessionState.Authenticated)
    }

    @Test
    fun verify_codigo_errado_400_preserva_setup_ready_e_retry_conclui() = runTest {
        // F8J: codigo TOTP errado (400) preserva o SetupReady com o erro
        // nomeado; o retry usa um codigo novo do MESMO segredo (sem SETUP).
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        var verifyAttempts = 0
        val api = FakeProfileApi().apply {
            twoFactorHandler = { request ->
                if (request.action == "VERIFY_AND_ENABLE") {
                    verifyAttempts++
                    if (verifyAttempts == 1) {
                        throw httpError(400, "{\"success\":false,\"message\":\"Codigo invalido ou expirado.\"}")
                    }
                    TwoFactorResponseDto(success = true)
                } else {
                    FakeProfileApi().twoFactorHandler(request)
                }
            }
        }
        val harness = newHarness(api)
        harness.authenticate()
        runCurrent()

        harness.viewModel.startTwoFactorSetup()
        runCurrent()
        harness.viewModel.onTwoFactorTokenChange("000000")
        harness.viewModel.onTwoFactorPasswordChange("senha-certa")
        harness.viewModel.verifyTwoFactor()
        runCurrent()

        val preserved = loaded(harness.viewModel).twoFactor as TwoFactorUiState.SetupReady
        assertEquals("SEGREDO-DE-TESTE", preserved.secret)
        assertEquals("Codigo invalido ou expirado.", preserved.errorMessage)
        assertTrue(harness.sessionRepository.state.value is SessionState.Authenticated)

        harness.viewModel.onTwoFactorTokenChange("123456")
        harness.viewModel.onTwoFactorPasswordChange("senha-certa")
        harness.viewModel.verifyTwoFactor()
        runCurrent()

        assertEquals(TwoFactorUiState.Enabled, loaded(harness.viewModel).twoFactor)
        assertEquals(1, api.twoFactorRequests.count { it.action == "SETUP" })
        assertEquals(2, api.twoFactorRequests.count { it.action == "VERIFY_AND_ENABLE" })
    }

    @Test
    fun disable_senha_errada_401_nomeado_sessao_intacta_e_permite_nova_tentativa() = runTest {
        // B-1/F8G: idem no DISABLE — nomeado, sessao intacta, 2FA segue
        // ativo e a guarda liberada permite tentar de novo com a senha certa.
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        var disableAttempts = 0
        val api = FakeProfileApi().apply {
            getHandler = {
                ProfileGetResponseDto(
                    success = true,
                    data = ProfileDataDtoFixture.profile.copy(twoFactorEnabled = true)
                )
            }
            twoFactorHandler = { request ->
                if (request.action == "DISABLE") {
                    disableAttempts++
                    if (disableAttempts == 1) {
                        throw httpError(
                            401,
                            "{\"success\":false,\"message\":\"Senha atual incorreta.\"}"
                        )
                    }
                    TwoFactorResponseDto(success = true)
                } else {
                    FakeProfileApi().twoFactorHandler(request)
                }
            }
        }
        val harness = newHarness(api)
        harness.authenticate()
        runCurrent()

        harness.viewModel.requestDisableTwoFactor()
        harness.viewModel.onTwoFactorPasswordChange("senha-errada")
        harness.viewModel.confirmDisableTwoFactor()
        runCurrent()

        val failed = loaded(harness.viewModel).twoFactor as TwoFactorUiState.Failed
        assertEquals("Senha atual incorreta.", failed.message)
        assertTrue(harness.sessionRepository.state.value is SessionState.Authenticated)
        assertEquals(true, loaded(harness.viewModel).twoFactorEnabled)

        harness.viewModel.onTwoFactorPasswordChange("senha-certa")
        harness.viewModel.requestDisableTwoFactor()
        harness.viewModel.confirmDisableTwoFactor()
        runCurrent()

        assertEquals(2, disableAttempts)
        val state = loaded(harness.viewModel)
        assertEquals(TwoFactorUiState.Idle, state.twoFactor)
        assertEquals(false, state.twoFactorEnabled)
        assertTrue(harness.sessionRepository.state.value is SessionState.Authenticated)
    }
}
