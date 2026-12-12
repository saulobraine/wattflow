package app.wattflow.android.data.remote.dto

import kotlinx.serialization.Serializable

/**
 * DTOs do M2, fieis ao servidor atual:
 * - `POST /api/test-control` (`TestControlApiResponse`, test-control.ts:283-287):
 *   HTTP 200 com `success:false` e erro de negocio (a EcoFlow recusou) - o
 *   cliente NUNCA trata 200 como sucesso sem olhar `success`.
 * - `POST /api/storm-mode` (`StormModeApiResponse`, storm-mode.ts:247-254):
 *   `data.isStormModeActive` e o estado reivindicado; `acSwitchedToGrid`
 *   separa claim de estado de comutacao fisica confirmada.
 * Contrato de idempotencia: `impl-m2-backend.md` SS5 (SEN-06).
 */

@Serializable
data class TestControlRequest(
    val actionTarget: String
)

@Serializable
data class TestControlResponseDto(
    val success: Boolean = false,
    val message: String? = null,
    val data: EcoFlowTestResultDto? = null
)

@Serializable
data class EcoFlowTestResultDto(
    val isSuccess: Boolean? = null,
    val summaryMessage: String? = null
)

@Serializable
data class StormModeRequest(
    val isStormModeActive: Boolean
)

@Serializable
data class StormModeResponseDto(
    val success: Boolean = false,
    val message: String? = null,
    val data: StormModeDataDto? = null
)

@Serializable
data class StormModeDataDto(
    val isStormModeActive: Boolean? = null,
    val acSwitchedToGrid: Boolean? = null
)
