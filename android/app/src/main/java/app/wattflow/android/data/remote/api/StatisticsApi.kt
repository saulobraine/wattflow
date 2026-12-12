package app.wattflow.android.data.remote.api

import app.wattflow.android.data.remote.dto.HistoryResponseDto
import app.wattflow.android.data.remote.dto.PaybackResponseDto
import app.wattflow.android.data.remote.dto.StatisticsResponseDto
import okhttp3.ResponseBody
import retrofit2.http.GET
import retrofit2.http.Query
import retrofit2.http.Streaming

/**
 * Leitura M4 (impl-m4-backend §7): statistics + history (ranges N21) +
 * payback + exports. Tudo GET — exportar nunca é escrita, então não há
 * chave de idempotência nem retry cego (1 chamada por toque).
 */
interface StatisticsApi {

    @GET("api/statistics")
    suspend fun getStatistics(): StatisticsResponseDto

    @GET("api/statistics/history")
    suspend fun getHistory(@Query("range") range: String): HistoryResponseDto

    @GET("api/finance/payback")
    suspend fun getPayback(): PaybackResponseDto

    /** CSV com BOM UTF-8 do servidor (bytes preservados ate o arquivo). */
    @Streaming
    @GET("api/statistics/export")
    suspend fun exportCsv(
        @Query("range") range: String,
        @Query("format") format: String = "csv"
    ): ResponseBody

    /**
     * format=pdf no servidor entrega HTML (decisao N23): o cliente imprime
     * via WebView+PrintManager — nunca afirma PDF gerado no servidor.
     */
    @Streaming
    @GET("api/reports/export")
    suspend fun exportReportHtml(
        @Query("period") period: String,
        @Query("format") format: String = "pdf"
    ): ResponseBody
}
