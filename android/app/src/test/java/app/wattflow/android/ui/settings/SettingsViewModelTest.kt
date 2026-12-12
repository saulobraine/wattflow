package app.wattflow.android.ui.settings

import app.wattflow.android.data.remote.dto.BatteryHealthDataDto
import app.wattflow.android.data.remote.dto.BatteryHealthResponseDto
import app.wattflow.android.data.remote.dto.SettingsDataDto
import app.wattflow.android.data.remote.dto.SettingsGetResponseDto
import app.wattflow.android.data.remote.dto.SettingsPostResponseDto
import app.wattflow.android.data.remote.dto.SettingsVersionDataDto
import app.wattflow.android.data.repository.SessionRepository
import app.wattflow.android.support.FakeAuthApi
import app.wattflow.android.support.FakeClock
import app.wattflow.android.support.FakeSettingsApi
import app.wattflow.android.support.FakeTokenStore
import java.io.IOException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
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
 * M5 settings: GET sem data = wizard que cria sem versao; secreto vazio nao
 * altera o armazenado; 409 com escolhas explicitas; version_required
 * nomeado; discover sem auto-save + confirmacao de serial; test pelo corpo;
 * duplo toque = 1 intencao; offline sem enfileirar. Oraculo = requests +
 * chaves registrados no fake.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class SettingsViewModelTest {

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun newViewModel(api: FakeSettingsApi): SettingsViewModel {
        val clock = FakeClock()
        val store = FakeTokenStore().apply {
            accessToken = "access-teste"
            refreshToken = "refresh-teste"
        }
        val authApi = FakeAuthApi()
        val sessionRepository = SessionRepository(store, authApi, authApi, clock)
        var keyCounter = 0
        return SettingsViewModel(
            settingsApi = api,
            sessionRepository = sessionRepository,
            clock = clock,
            idGenerator = { "key-${++keyCounter}" }
        )
    }

    private fun httpError(code: Int, body: String): HttpException {
        val raw = okhttp3.Response.Builder()
            .request(okhttp3.Request.Builder().url("http://127.0.0.1/api/settings").build())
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

    private fun conflict409(serverVersion: String?): HttpException {
        val data = if (serverVersion != null) {
            "\"data\":{\"updatedAt\":\"$serverVersion\"}"
        } else {
            "\"data\":{\"updatedAt\":null}"
        }
        val body = "{\"success\":false,\"error\":\"settings_conflict\"," +
            "\"message\":\"A configuração mudou no servidor.\",$data}"
        val raw = okhttp3.Response.Builder()
            .request(okhttp3.Request.Builder().url("http://127.0.0.1/api/settings").build())
            .protocol(okhttp3.Protocol.HTTP_1_1)
            .code(409)
            .message("Conflict")
            .body(body.toResponseBody("application/json".toMediaType()))
            .build()
        return HttpException(
            RetrofitResponse.error<SettingsPostResponseDto>(
                body.toResponseBody("application/json".toMediaType()),
                raw
            )
        )
    }

    @Test
    fun get_sem_data_vira_unconfigured_e_wizard_cria_sem_versao() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        var getCalls = 0
        val api = FakeSettingsApi().apply {
            getHandler = {
                getCalls++
                if (getCalls == 1) {
                    SettingsGetResponseDto(success = true, message = "Nenhuma configuração cadastrada.")
                } else {
                    SettingsGetResponseDto(
                        success = true,
                        data = SettingsDataDto(
                            ecoflowAccessKey = "AK-NOVA",
                            ecoflowSerialNumber = "SN-NOVO-2222",
                            updatedAt = "2030-01-01T01:00:00.000Z"
                        )
                    )
                }
            }
        }
        val vm = newViewModel(api)
        runCurrent()

        assertTrue(vm.uiState.value is SettingsUiState.Unconfigured)

        vm.onCredentialsChange {
            it.copy(accessKey = "AK-NOVA", secretInput = "segredo-digitado", serialNumber = "SN-NOVO-2222")
        }
        vm.saveWizard()
        runCurrent()

        assertEquals(1, api.saveCalls.get())
        val request = api.saveRequests.single()
        assertEquals(null, request.expectedUpdatedAt)
        assertEquals("AK-NOVA", request.ecoflowAccessKey)
        assertEquals("segredo-digitado", request.ecoflowAccessSecret)
        assertEquals("SN-NOVO-2222", request.ecoflowSerialNumber)
        assertTrue(vm.uiState.value is SettingsUiState.Loaded)
    }

    @Test
    fun secret_vazio_mantem_armazenado_e_digitado_substitui() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeSettingsApi()
        val vm = newViewModel(api)
        runCurrent()

        // Sem digitar secreto: payload NAO carrega o campo (mantem o armazenado).
        vm.saveCredentials()
        runCurrent()
        assertEquals(1, api.saveCalls.get())
        assertEquals(null, api.saveRequests[0].ecoflowAccessSecret)
        assertEquals("2030-01-01T00:00:00.000Z", api.saveRequests[0].expectedUpdatedAt)

        // Digitando um novo: payload carrega o valor explicito.
        vm.onCredentialsChange { it.copy(secretInput = "novo-segredo") }
        vm.saveCredentials()
        runCurrent()
        assertEquals(2, api.saveCalls.get())
        assertEquals("novo-segredo", api.saveRequests[1].ecoflowAccessSecret)
        assertEquals("2030-01-01T01:00:00.000Z", api.saveRequests[1].expectedUpdatedAt)

        // Pos-save o campo volta a vazio (baseline refeita, dirty limpo).
        val loaded = vm.uiState.value as SettingsUiState.Loaded
        assertEquals("", loaded.credentials.secretInput)
        assertTrue(!loaded.dirtyCredentials)
        assertTrue(loaded.savedSecrets.hasEcoflowAccessSecret)
    }

    @Test
    fun conflito_409_oferece_versao_nova_sem_sobrescrever() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeSettingsApi().apply {
            saveHandler = { _, _ -> throw conflict409("2030-01-01T02:00:00.000Z") }
        }
        val vm = newViewModel(api)
        runCurrent()

        vm.onCredentialsChange { it.copy(accessKey = "AK-EDITADA") }
        vm.saveCredentials()
        runCurrent()

        var loaded = vm.uiState.value as SettingsUiState.Loaded
        val conflict = loaded.saveState as SettingsSaveState.Conflict
        assertEquals("2030-01-01T02:00:00.000Z", conflict.serverVersion)
        assertEquals("AK-EDITADA", loaded.credentials.accessKey)
        assertTrue(loaded.dirtyCredentials)
        assertEquals(1, api.saveCalls.get())

        // Escolha explicita: intencao NOVA (chave nova) sobre a versao do 409.
        api.saveHandler = { _, _ ->
            SettingsPostResponseDto(
                success = true,
                data = SettingsVersionDataDto(updatedAt = "2030-01-01T02:05:00.000Z")
            )
        }
        vm.saveOverServerVersion()
        runCurrent()

        assertEquals(2, api.saveCalls.get())
        assertEquals(listOf("key-1", "key-2"), api.saveKeys.toList())
        assertEquals("2030-01-01T02:00:00.000Z", api.saveRequests[1].expectedUpdatedAt)
        loaded = vm.uiState.value as SettingsUiState.Loaded
        assertTrue(loaded.saveState is SettingsSaveState.Saved)
        assertTrue(!loaded.dirtyCredentials)
    }

    @Test
    fun version_required_vira_estado_nomeado_sem_retry_automatico() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeSettingsApi().apply {
            saveHandler = { _, _ ->
                throw httpError(
                    400,
                    "{\"success\":false,\"error\":\"version_required\"," +
                        "\"message\":\"Versão obrigatória.\"}"
                )
            }
        }
        val vm = newViewModel(api)
        runCurrent()

        vm.saveNotifications()
        runCurrent()

        val loaded = vm.uiState.value as SettingsUiState.Loaded
        assertTrue(loaded.saveState is SettingsSaveState.VersionRequired)
        assertEquals(1, api.saveCalls.get())

        advanceUntilIdle()
        assertEquals(1, api.saveCalls.get())
    }

    @Test
    fun discover_escolher_nao_salva_e_serial_nova_exige_confirmacao() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeSettingsApi()
        val vm = newViewModel(api)
        runCurrent()

        vm.discover()
        runCurrent()
        var loaded = vm.uiState.value as SettingsUiState.Loaded
        val listed = loaded.discover as DiscoverUiState.Listed
        assertEquals(2, listed.count)

        // Escolher preenche o formulario; NADA e salvo ainda.
        vm.chooseDevice(listed.devices[0])
        runCurrent()
        loaded = vm.uiState.value as SettingsUiState.Loaded
        assertEquals("SN-NOVO-2222", loaded.credentials.serialNumber)
        assertEquals(0, api.saveCalls.get())

        // Salvar com serial divergente: confirmacao nomeada ANTES do POST.
        vm.saveCredentials()
        runCurrent()
        loaded = vm.uiState.value as SettingsUiState.Loaded
        assertTrue(loaded.confirmingSerialChange)
        assertEquals(0, api.saveCalls.get())

        vm.cancelSerialChange()
        runCurrent()
        assertEquals(0, api.saveCalls.get())

        vm.saveCredentials()
        vm.confirmSerialChangeSave()
        runCurrent()
        assertEquals(1, api.saveCalls.get())
        assertEquals("SN-NOVO-2222", api.saveRequests.single().ecoflowSerialNumber)
    }

    @Test
    fun discover_endpoint_invalido_e_erro_tipado() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeSettingsApi().apply {
            discoverHandler = { _ ->
                throw httpError(
                    400,
                    "{\"success\":false,\"error\":\"invalid_endpoint_region\"," +
                        "\"message\":\"Região de endpoint EcoFlow inválida ou não permitida.\"," +
                        "\"devices\":[],\"count\":0}"
                )
            }
        }
        val vm = newViewModel(api)
        runCurrent()

        vm.discover()
        runCurrent()

        val loaded = vm.uiState.value as SettingsUiState.Loaded
        val failed = loaded.discover as DiscoverUiState.Failed
        assertEquals("invalid_endpoint_region", failed.errorCode)
        assertTrue(failed.message.contains("inválida"))
    }

    @Test
    fun test_notification_falha_com_200_mostra_error_details() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeSettingsApi().apply {
            testNotificationHandler = { request ->
                app.wattflow.android.data.remote.dto.TestNotificationResponseDto(
                    success = false,
                    message = "Falha no envio",
                    channel = request.channel,
                    errorDetails = "Chat not found (400)"
                )
            }
        }
        val vm = newViewModel(api)
        runCurrent()

        vm.testChannel("TELEGRAM")
        runCurrent()

        val loaded = vm.uiState.value as SettingsUiState.Loaded
        val failed = loaded.telegramTest as TestChannelUiState.Failed
        assertEquals("Chat not found (400)", failed.message)
        assertEquals(1, api.testCalls.get())
    }

    @Test
    fun offline_salvar_nao_enfileira() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeSettingsApi().apply {
            saveHandler = { _, _ -> throw IOException("sem rede") }
        }
        val vm = newViewModel(api)
        runCurrent()

        vm.onCredentialsChange { it.copy(accessKey = "AK-X") }
        vm.saveCredentials()
        runCurrent()

        val loaded = vm.uiState.value as SettingsUiState.Loaded
        assertTrue(loaded.saveState is SettingsSaveState.OfflineAmbiguous)
        assertEquals(1, api.saveCalls.get())

        advanceUntilIdle()
        assertEquals(1, api.saveCalls.get())
    }

    @Test
    fun duplo_toque_salvar_uma_intencao_uma_chave() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeSettingsApi()
        val vm = newViewModel(api)
        runCurrent()

        vm.onCredentialsChange { it.copy(accessKey = "AK-DUPLO") }
        vm.saveCredentials()
        vm.saveCredentials()
        runCurrent()

        assertEquals(1, api.saveCalls.get())
        assertEquals(listOf("key-1"), api.saveKeys.toList())
    }

    @Test
    fun retry_ambiguo_reusa_chave_e_payload_mudado_gera_nova() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        var attempts = 0
        val api = FakeSettingsApi().apply {
            saveHandler = { _, _ ->
                attempts++
                if (attempts == 1) throw IOException("timeout ambiguo")
                SettingsPostResponseDto(
                    success = true,
                    data = SettingsVersionDataDto(updatedAt = "2030-01-01T01:00:00.000Z")
                )
            }
        }
        val vm = newViewModel(api)
        runCurrent()

        vm.onCredentialsChange { it.copy(accessKey = "AK-A") }
        vm.saveCredentials()
        runCurrent()
        assertTrue(
            (vm.uiState.value as SettingsUiState.Loaded).saveState is
                SettingsSaveState.OfflineAmbiguous
        )

        // Edita apos a ambiguidade e salva de novo: payload divergente = chave NOVA.
        vm.onCredentialsChange { it.copy(accessKey = "AK-B") }
        vm.saveCredentials()
        runCurrent()

        assertEquals(2, api.saveCalls.get())
        assertEquals(listOf("key-1", "key-2"), api.saveKeys.toList())
        assertEquals("AK-B", api.saveRequests[1].ecoflowAccessKey)
    }

    @Test
    fun health_404_vira_not_configured() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeSettingsApi().apply {
            batteryHealthHandler = {
                throw httpError(404, "{\"success\":false,\"message\":\"Sem configuração.\"}")
            }
        }
        val vm = newViewModel(api)
        runCurrent()

        val loaded = vm.uiState.value as SettingsUiState.Loaded
        assertTrue(loaded.health is HealthUiState.NotConfigured)
    }

    // F7J/S6: a health termina (404) ANTES do settings montar o Loaded —
    // o resultado nao pode se perder; ao reentrar, recarrega sozinha.
    @Test
    fun health_404_pre_config_sai_de_loading_e_reentra_recarrrega() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val gate = kotlinx.coroutines.CompletableDeferred<Unit>()
        val api = FakeSettingsApi().apply {
            getHandler = {
                gate.await()
                SettingsGetResponseDto(
                    success = true,
                    data = SettingsDataDto(updatedAt = "2030-01-01T00:00:00.000Z")
                )
            }
            batteryHealthHandler = {
                throw httpError(404, "{\"success\":false,\"message\":\"Sem configuração.\"}")
            }
        }
        val vm = newViewModel(api)
        runCurrent()

        // Health ja terminou em 404 com o settings ainda carregando.
        assertTrue(vm.uiState.value is SettingsUiState.Loading)

        gate.complete(Unit)
        runCurrent()

        var loaded = vm.uiState.value as SettingsUiState.Loaded
        assertTrue(loaded.health is HealthUiState.NotConfigured)
        assertEquals(1, api.healthCalls.get())

        // Configuracao passa a existir: reentrar na tela recarrega a health.
        api.batteryHealthHandler = {
            BatteryHealthResponseDto(
                success = true,
                data = BatteryHealthDataDto(currentTempCelsius = 26.0)
            )
        }
        vm.onScreenEntered()
        runCurrent()

        loaded = vm.uiState.value as SettingsUiState.Loaded
        assertTrue(loaded.health is HealthUiState.Ready)
        assertEquals(2, api.healthCalls.get())
    }

    @Test
    fun health_erro_de_rede_sai_de_loading() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeSettingsApi().apply {
            batteryHealthHandler = { throw IOException("sem rede") }
        }
        val vm = newViewModel(api)
        runCurrent()

        val loaded = vm.uiState.value as SettingsUiState.Loaded
        assertTrue(loaded.health is HealthUiState.Failed)
    }

    @Test
    fun discover_duplo_toque_uma_chamada() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val gate = kotlinx.coroutines.CompletableDeferred<Unit>()
        val api = FakeSettingsApi().apply {
            discoverHandler = { request ->
                gate.await()
                app.wattflow.android.data.remote.dto.DiscoverResponseDto(
                    success = true,
                    devices = emptyList(),
                    count = 0
                )
            }
        }
        val vm = newViewModel(api)
        runCurrent()

        vm.discover()
        vm.discover()
        runCurrent()
        assertEquals(1, api.discoverCalls.get())

        gate.complete(Unit)
        runCurrent()
        assertEquals(1, api.discoverCalls.get())
    }

    // B-2 (F7L): toque de discover em estado nao-carregavel (Loading) nao
    // pode vazar a guarda — o discover seguinte acontece e publica estado.
    @Test
    fun discover_em_loading_nao_vaza_guarda() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val gate = kotlinx.coroutines.CompletableDeferred<Unit>()
        val api = FakeSettingsApi().apply {
            getHandler = {
                gate.await()
                SettingsGetResponseDto(
                    success = true,
                    data = SettingsDataDto(updatedAt = "2030-01-01T00:00:00.000Z")
                )
            }
        }
        val vm = newViewModel(api)
        runCurrent()
        assertTrue(vm.uiState.value is SettingsUiState.Loading)

        vm.discover()
        runCurrent()
        assertEquals(0, api.discoverCalls.get())

        gate.complete(Unit)
        runCurrent()
        assertTrue(vm.uiState.value is SettingsUiState.Loaded)

        vm.discover()
        runCurrent()
        assertEquals(1, api.discoverCalls.get())
        val loaded = vm.uiState.value as SettingsUiState.Loaded
        assertTrue(loaded.discover is DiscoverUiState.Listed)
    }

    @Test
    fun health_nulos_preservados_sem_zero_fabricado() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val api = FakeSettingsApi().apply {
            batteryHealthHandler = {
                BatteryHealthResponseDto(
                    success = true,
                    data = BatteryHealthDataDto(
                        currentTempCelsius = null,
                        thermalRiskLevel = null,
                        voltageVolts = null,
                        powerWatts = null
                    )
                )
            }
        }
        val vm = newViewModel(api)
        runCurrent()

        val loaded = vm.uiState.value as SettingsUiState.Loaded
        val ready = loaded.health as HealthUiState.Ready
        assertEquals(null, ready.data.currentTempCelsius)
        assertEquals(null, ready.data.voltageVolts)
        assertEquals(null, ready.data.thermalRiskLevel)
    }
}
