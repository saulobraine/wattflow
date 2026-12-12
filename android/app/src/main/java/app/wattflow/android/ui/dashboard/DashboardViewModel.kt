package app.wattflow.android.ui.dashboard

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.wattflow.android.core.time.WattFlowClock
import app.wattflow.android.data.repository.ConnectionStatus
import app.wattflow.android.data.repository.SessionRepository
import app.wattflow.android.data.repository.SessionState
import app.wattflow.android.data.repository.TelemetryRepository
import app.wattflow.android.data.repository.TelemetrySnapshot
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class DashboardUiState(
    val status: ConnectionStatus = ConnectionStatus.CONNECTING,
    val snapshot: TelemetrySnapshot? = null,
    val isConfigured: Boolean? = null,
    val errorMessage: String? = null,
    val userEmail: String? = null,
    val isStormModeActive: Boolean? = null,
    val nowMs: Long = 0
) {
    /** Carregando essencial: nada para mostrar e nenhum erro para exibir. */
    val isLoadingEssential: Boolean
        get() = snapshot == null && errorMessage == null

    /** Vazio honesto: snapshot existe mas nenhuma grandeza real chegou. */
    val isEmpty: Boolean
        get() = snapshot?.isEmpty == true

    val ageSeconds: Long?
        get() {
            val updatedAt = snapshot?.updatedAtMs ?: return null
            return ((nowMs - updatedAt).coerceAtLeast(0)) / 1000
        }
}

/**
 * Glance somente-leitura do M1: assina o repositorio unico de telemetria,
 * inicia o stream/polling na criacao e cancela tudo em [onCleared]
 * (cancelamento ao sair da tela, plano SS4). Nenhuma escrita alem de auth:
 * sem storm/sync/test-control (voltam no M2), sem acoes que fingem agir.
 */
@HiltViewModel
class DashboardViewModel @Inject constructor(
    private val telemetryRepository: TelemetryRepository,
    private val sessionRepository: SessionRepository,
    private val clock: WattFlowClock
) : ViewModel() {

    val sessionState: StateFlow<SessionState> = sessionRepository.state

    private val _uiState = MutableStateFlow(DashboardUiState(nowMs = clock.nowMs()))
    val uiState: StateFlow<DashboardUiState> = _uiState.asStateFlow()

    init {
        telemetryRepository.start()
        viewModelScope.launch {
            telemetryRepository.state.collect { data ->
                _uiState.update { current ->
                    current.copy(
                        status = data.status,
                        snapshot = data.snapshot,
                        isConfigured = data.isConfigured,
                        isStormModeActive = data.isStormModeActive,
                        errorMessage = data.lastError?.message
                    )
                }
            }
        }
        viewModelScope.launch {
            sessionRepository.state.collect { session ->
                _uiState.update { current ->
                    current.copy(
                        userEmail = (session as? SessionState.Authenticated)?.user?.email
                            ?: current.userEmail
                    )
                }
            }
        }
        viewModelScope.launch {
            while (true) {
                delay(1000)
                _uiState.update { it.copy(nowMs = clock.nowMs()) }
            }
        }
    }

    fun retry() {
        telemetryRepository.retryNow()
    }

    /**
     * F7O: ao (re)entrar, um poll imediato — configuracao criada fora desta
     * tela (wizard de Ajustes ou seed via API) reflete no card BYOK sem
     * esperar o ciclo normal de polling.
     */
    fun onScreenEntered() {
        telemetryRepository.pollNow()
    }

    fun logout() {
        viewModelScope.launch {
            sessionRepository.logout()
        }
    }

    override fun onCleared() {
        telemetryRepository.stop()
        super.onCleared()
    }
}
