package app.wattflow.android.data.remote.api

import app.wattflow.android.data.remote.dto.SyncResponseDto
import retrofit2.http.POST

/**
 * POST /api/sync com o Bearer do usuario: executa um ciclo de sincronizacao
 * sob demanda (mesmo caminho do cron, escopo = usuario da sessao).
 */
interface SyncApi {

    @POST("api/sync")
    suspend fun syncNow(): SyncResponseDto
}
