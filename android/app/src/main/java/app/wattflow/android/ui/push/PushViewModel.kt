package app.wattflow.android.ui.push

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.wattflow.android.core.push.PushRepository
import app.wattflow.android.core.push.PushUiState
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

/**
 * Casca fina sobre o [PushRepository] para Dashboard/Perfil: disponibilidade
 * FCM, priming de permissao, status para Perfil › Notificacoes, ultimo
 * alerta (detalhe) e rota pendente do toque na notificacao.
 */
@HiltViewModel
class PushViewModel @Inject constructor(
    private val pushRepository: PushRepository
) : ViewModel() {

    val uiState: StateFlow<PushUiState> = pushRepository.uiState
    val lastAlert = pushRepository.lastAlert
    val pendingRoute = pushRepository.pendingRoute

    init {
        viewModelScope.launch { pushRepository.refreshAvailability() }
    }

    fun onPermissionResult(granted: Boolean) {
        pushRepository.setPermissionGranted(granted)
    }

    fun markPrimingShown() {
        viewModelScope.launch { pushRepository.markPrimingShown() }
    }

    fun retryRegistration() {
        pushRepository.retryRegistration()
    }

    fun dismissAlert() {
        pushRepository.dismissAlert()
    }

    fun consumePendingRoute() {
        pushRepository.clearPendingRoute()
    }
}
