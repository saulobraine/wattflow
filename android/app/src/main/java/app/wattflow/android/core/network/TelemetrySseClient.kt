package app.wattflow.android.core.network

import app.wattflow.android.core.security.TokenStore
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.sse.EventSource
import okhttp3.sse.EventSourceListener
import okhttp3.sse.EventSources

/**
 * Cliente SSE de telemetria (fundacao A2, estendida no M1): uma conexao com
 * header Bearer [REDACTED] access em memoria. Reconnect/backoff, epoch e estados
 * LIVE/POLLING pertencem ao `TelemetryRepository` - esta camada so abre,
 * repassa eventos e cancela. Falhas HTTP preservam o codigo em
 * [TelemetrySseException] para o repositorio decidir (401 = refresh/reabrir).
 */
interface TelemetrySseClient {

    interface Listener {
        fun onEvent(type: String, data: String)
        fun onClosed()
        fun onFailure(error: Throwable)
    }

    fun interface Handle {
        fun cancel()
    }

    fun connect(url: String, listener: Listener): Handle
}

/** Falha de abertura/manutencao do stream com o codigo HTTP, quando houve resposta. */
class TelemetrySseException(
    val httpCode: Int?,
    val retryAfterSeconds: Int? = null,
    cause: Throwable? = null
) : Exception(
    if (httpCode != null) "SSE fechou com HTTP $httpCode" else "SSE fechou sem resposta HTTP",
    cause
)

class OkHttpTelemetrySseClient(
    private val tokenStore: TokenStore,
    private val client: OkHttpClient
) : TelemetrySseClient {

    private val eventSourceFactory = EventSources.createFactory(client)

    override fun connect(url: String, listener: TelemetrySseClient.Listener): TelemetrySseClient.Handle {
        val requestBuilder = Request.Builder().url(url)
        val accessToken = tokenStore.accessToken
        if (!accessToken.isNullOrBlank()) {
            requestBuilder.header("Authorization", "Bearer $accessToken")
        }
        val eventSource: EventSource = eventSourceFactory.newEventSource(
            requestBuilder.build(),
            object : EventSourceListener() {
                override fun onEvent(eventSource: EventSource, id: String?, type: String?, data: String) {
                    listener.onEvent(type ?: "message", data)
                }

                override fun onClosed(eventSource: EventSource) {
                    listener.onClosed()
                }

                override fun onFailure(eventSource: EventSource, error: Throwable?, response: okhttp3.Response?) {
                    listener.onFailure(
                        TelemetrySseException(
                            httpCode = response?.code,
                            retryAfterSeconds = response?.header("Retry-After")
                                ?.let(::parseRetryAfterSeconds),
                            cause = error
                        )
                    )
                }
            }
        )
        return TelemetrySseClient.Handle { eventSource.cancel() }
    }
}
