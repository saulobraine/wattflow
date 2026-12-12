package app.wattflow.android.ui.appliances

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.wattflow.android.core.network.AppError
import app.wattflow.android.core.network.toAppError
import app.wattflow.android.core.time.WattFlowClock
import app.wattflow.android.data.remote.api.AppliancesApi
import app.wattflow.android.data.remote.dto.ApplianceBatchToggleRequestDto
import app.wattflow.android.data.remote.dto.ApplianceCreateRequestDto
import app.wattflow.android.data.remote.dto.ApplianceDto
import app.wattflow.android.data.repository.SessionRepository
import app.wattflow.android.data.repository.SessionState
import dagger.hilt.android.lifecycle.HiltViewModel
import java.util.concurrent.atomic.AtomicBoolean
import javax.inject.Inject
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

sealed interface AppliancesUiState {
    data object Loading : AppliancesUiState
    data class LoadError(val message: String) : AppliancesUiState

    data class Loaded(
        val appliances: List<ApplianceDto>,
        /** Totais do simulador vindos do servidor (nunca recalculados aqui). */
        val totalSimulatedWatts: Double? = null,
        val formattedSimulatedRuntime: String? = null,
        /**
         * Parametro do simulador de autonomia do servidor (fallback 80 sem
         * telemetria) — exibido como parametro, JAMAIS como SOC medido.
         */
        val simulatorBatteryPercentage: Double? = null,
        val batteryCapacityWh: Int? = null,
        val busy: Boolean = false,
        val pendingDelete: ApplianceDto? = null,
        val errorMessage: String? = null,
        val rateLimitedUntilMs: Long? = null
    ) : AppliancesUiState
}

/**
 * Gerenciador de cargas M5: lista com toggles de simulacao, adicionar
 * (409 duplicado visivel), excluir somente com confirmacao nomeada e
 * simulador unico alimentado pelos totais do servidor. Trava de voo unica;
 * offline = erro honesto sem enfileirar; 429 por Retry-After sem loop.
 */
@HiltViewModel
class AppliancesViewModel @Inject constructor(
    private val appliancesApi: AppliancesApi,
    private val sessionRepository: SessionRepository,
    private val clock: WattFlowClock
) : ViewModel() {

    val sessionState: StateFlow<SessionState> = sessionRepository.state

    private val _uiState = MutableStateFlow<AppliancesUiState>(AppliancesUiState.Loading)
    val uiState: StateFlow<AppliancesUiState> = _uiState.asStateFlow()

    private val loadInFlight = AtomicBoolean(false)
    private val mutationInFlight = AtomicBoolean(false)

    @Volatile
    private var rateLimitedUntilMs: Long? = null

    init {
        load()
    }

    fun retryLoad() = load()

    fun rateLimitRemainingMs(): Long? {
        val until = rateLimitedUntilMs ?: return null
        val remaining = until - clock.nowMs()
        return if (remaining > 0) remaining else null
    }

    fun load() {
        if (rateLimitRemainingMs() != null) {
            setBusy(false)
            return
        }
        if (!loadInFlight.compareAndSet(false, true)) return
        if (_uiState.value !is AppliancesUiState.Loaded) {
            _uiState.value = AppliancesUiState.Loading
        }
        viewModelScope.launch {
            try {
                val response = appliancesApi.getAppliances()
                if (!response.success || response.data == null) {
                    if (_uiState.value !is AppliancesUiState.Loaded) {
                        _uiState.value = AppliancesUiState.LoadError(
                            response.message ?: "Não foi possível carregar as cargas."
                        )
                    }
                    return@launch
                }
                applyData(response.data.appliances, response.data)
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                val appError = error.toAppError()
                applyErrorSideEffects(appError)
                if (_uiState.value !is AppliancesUiState.Loaded) {
                    _uiState.value = AppliancesUiState.LoadError(
                        appError.message ?: "Não foi possível carregar as cargas."
                    )
                }
            } finally {
                loadInFlight.set(false)
                // P3b: o busy so cai quando ESTE load termina (sucesso via
                // applyData ou erro aqui) — nunca antes do reload da mutacao.
                _uiState.update { current ->
                    (current as? AppliancesUiState.Loaded)?.copy(busy = false) ?: current
                }
            }
        }
    }

    private fun applyData(
        appliances: List<ApplianceDto>,
        data: app.wattflow.android.data.remote.dto.AppliancesDataDto
    ) {
        _uiState.update { current ->
            if (current is AppliancesUiState.Loaded) {
                current.copy(
                    appliances = appliances,
                    totalSimulatedWatts = data.totalSimulatedWatts,
                    formattedSimulatedRuntime = data.formattedSimulatedRuntime,
                    simulatorBatteryPercentage = data.batteryPercentage,
                    batteryCapacityWh = data.batteryCapacityWh,
                    busy = false,
                    // F7O: dado fresco do servidor apos mutacao limpa o erro anterior.
                    errorMessage = null
                )
            } else {
                AppliancesUiState.Loaded(
                    appliances = appliances,
                    totalSimulatedWatts = data.totalSimulatedWatts,
                    formattedSimulatedRuntime = data.formattedSimulatedRuntime,
                    simulatorBatteryPercentage = data.batteryPercentage,
                    batteryCapacityWh = data.batteryCapacityWh
                )
            }
        }
    }

    fun toggle(appliance: ApplianceDto, active: Boolean) {
        val id = appliance.id ?: return
        if (rateLimitRemainingMs() != null) return
        if (!mutationInFlight.compareAndSet(false, true)) return
        setBusy(true)
        viewModelScope.launch {
            try {
                val response = appliancesApi.toggleAppliances(
                    ApplianceBatchToggleRequestDto(
                        action = "toggleSimulation",
                        applianceIds = listOf(id),
                        isActive = active
                    )
                )
                if (!response.success) {
                    setMutationError(
                        response.message ?: "Não foi possível atualizar a carga."
                    )
                    return@launch
                }
                load()
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                onMutationError(error)
            } finally {
                // P3b: busy cai no load() pos-sucesso ou no erro (setMutationError).
                mutationInFlight.set(false)
            }
        }
    }

    fun addAppliance(name: String, category: String, wattsText: String) {
        if (rateLimitRemainingMs() != null) return
        val trimmedName = name.trim()
        val watts = wattsText.trim().replace(',', '.').toDoubleOrNull()?.toInt()
        if (trimmedName.isBlank()) {
            setMutationError("Dê um nome para a carga.")
            return
        }
        if (watts == null || watts !in 5..10000) {
            setMutationError("Potência inválida: use entre 5 e 10000 W.")
            return
        }
        if (!mutationInFlight.compareAndSet(false, true)) return
        setBusy(true)
        viewModelScope.launch {
            try {
                val response = appliancesApi.createAppliance(
                    ApplianceCreateRequestDto(
                        name = trimmedName,
                        category = category,
                        averageWatts = watts
                    )
                )
                if (!response.success) {
                    setMutationError(response.message ?: "Não foi possível adicionar a carga.")
                    return@launch
                }
                load()
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                onMutationError(error)
            } finally {
                // P3b: busy cai no load() pos-sucesso ou no erro (setMutationError).
                mutationInFlight.set(false)
            }
        }
    }

    /** Excluir so com confirmacao nomeada: pede aqui, executa no confirm. */
    fun requestDelete(appliance: ApplianceDto) {
        _uiState.update { current ->
            (current as? AppliancesUiState.Loaded)?.copy(pendingDelete = appliance) ?: current
        }
    }

    fun cancelDelete() {
        _uiState.update { current ->
            (current as? AppliancesUiState.Loaded)?.copy(pendingDelete = null) ?: current
        }
    }

    fun confirmDelete() {
        val loaded = _uiState.value as? AppliancesUiState.Loaded ?: return
        val target = loaded.pendingDelete ?: return
        val id = target.id ?: run {
            cancelDelete()
            return
        }
        if (rateLimitRemainingMs() != null) return
        if (!mutationInFlight.compareAndSet(false, true)) return
        setBusy(true)
        _uiState.update { current ->
            (current as? AppliancesUiState.Loaded)?.copy(pendingDelete = null) ?: current
        }
        viewModelScope.launch {
            try {
                val response = appliancesApi.deleteAppliance(id)
                if (!response.success) {
                    setMutationError(response.message ?: "Não foi possível excluir a carga.")
                    return@launch
                }
                load()
            } catch (cancellation: CancellationException) {
                throw cancellation
            } catch (error: Exception) {
                onMutationError(error)
            } finally {
                // P3b: busy cai no load() pos-sucesso ou no erro (setMutationError).
                mutationInFlight.set(false)
            }
        }
    }

    fun dismissError() {
        _uiState.update { current ->
            (current as? AppliancesUiState.Loaded)?.copy(errorMessage = null) ?: current
        }
    }

    private fun setBusy(busy: Boolean) {
        _uiState.update { current ->
            (current as? AppliancesUiState.Loaded)?.copy(busy = busy) ?: current
        }
    }

    private fun setMutationError(message: String) {
        _uiState.update { current ->
            (current as? AppliancesUiState.Loaded)?.copy(
                errorMessage = message,
                busy = false
            ) ?: current
        }
    }

    private fun onMutationError(error: Exception) {
        val appError = error.toAppError()
        applyErrorSideEffects(appError)
        val message = when (appError) {
            is AppError.Conflict409 -> {
                if (appError.errorCode == "duplicate_appliance_name") {
                    "Já existe uma carga com este nome."
                } else {
                    appError.message ?: "Conflito ao salvar a carga."
                }
            }
            is AppError.Offline ->
                "Sem conexão — nada foi alterado. Tente novamente quando voltar."
            is AppError.RateLimited ->
                "Muitas consultas. Aguarde antes de tentar novamente."
            else -> appError.message ?: "Não foi possível concluir a alteração."
        }
        setMutationError(message)
    }

    private fun applyErrorSideEffects(appError: AppError) {
        when (appError) {
            is AppError.Unauthorized -> sessionRepository.clearSession()
            is AppError.RateLimited -> {
                rateLimitedUntilMs =
                    clock.nowMs() + (appError.retryAfterSeconds ?: 60) * 1000L
                _uiState.update { current ->
                    (current as? AppliancesUiState.Loaded)?.copy(
                        rateLimitedUntilMs = rateLimitedUntilMs
                    ) ?: current
                }
            }
            else -> Unit
        }
    }
}
