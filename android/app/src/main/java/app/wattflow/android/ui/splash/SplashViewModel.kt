package app.wattflow.android.ui.splash

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.wattflow.android.data.repository.SessionRepository
import app.wattflow.android.data.repository.SessionState
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

/**
 * Splash/restauracao (plano SS5.1): decide login vs painel a partir do
 * [SessionRepository] unico. Sem gate biometrico no M1 (Pulse B3) - abrir o
 * app usa a sessao restaurada via Keystore; falha de rede/5xx preserva a
 * sessao e oferece retry, nunca um login forcado.
 */
@HiltViewModel
class SplashViewModel @Inject constructor(
    private val sessionRepository: SessionRepository
) : ViewModel() {

    val sessionState: StateFlow<SessionState> = sessionRepository.state

    init {
        restore()
    }

    fun restore() {
        viewModelScope.launch {
            try {
                sessionRepository.restore()
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                // O repositorio ja traduziu o erro para RestoreFailed; nada a fazer.
            }
        }
    }
}
