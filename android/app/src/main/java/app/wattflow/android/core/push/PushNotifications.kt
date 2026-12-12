package app.wattflow.android.core.push

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import app.wattflow.android.R
import app.wattflow.android.app.MainActivity
import app.wattflow.android.app.WattFlowRoutes

/**
 * Montagem da notificacao de alerta (M7): titulo generico + texto generico —
 * o `detail` operacional NUNCA vai para a sombra/bloqueio; ele segue so nos
 * extras da intent interna e e lido na tela de destino.
 */
object PushNotifications {

    const val CHANNEL_ID = "alerts"
    const val TITLE = "WattFlow"
    const val GENERIC_TEXT = "Você tem um alerta no WattFlow."

    const val EXTRA_ROUTE = "push_route"
    const val EXTRA_EVENT_TYPE = "push_event_type"
    const val EXTRA_DETAIL = "push_detail"

    data class NoticeContent(
        val title: String,
        val text: String,
        val targetRoute: String,
        val eventType: String,
        val detail: String
    )

    fun contentFor(eventType: String?, deepLink: String?, detail: String): NoticeContent {
        val type = eventType?.trim()?.lowercase().orEmpty()
            .ifBlank { deepLinkType(deepLink) }
        return NoticeContent(
            title = TITLE,
            text = GENERIC_TEXT,
            targetRoute = routeFor(type),
            eventType = type,
            detail = detail
        )
    }

    /**
     * Mapa de destinos: saude da bateria mora em Ajustes (M5); todo o resto
     * (storm/fonte/bateria e qualquer tipo desconhecido) cai no Dashboard,
     * onde o detalhe do alerta e exibido.
     */
    fun routeFor(eventType: String?): String {
        val type = eventType?.trim()?.lowercase().orEmpty()
        return if (type.contains("health")) {
            WattFlowRoutes.SETTINGS
        } else {
            WattFlowRoutes.DASHBOARD
        }
    }

    fun deepLinkType(deepLink: String?): String {
        val raw = deepLink?.trim().orEmpty()
        val afterScheme = raw.removePrefix("wattflow://")
        return afterScheme.takeWhile { it != '/' && it != '?' && it != '#' }
            .lowercase()
    }

    fun ensureChannel(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java)
        val channel = NotificationChannel(
            CHANNEL_ID,
            "Alertas",
            NotificationManager.IMPORTANCE_DEFAULT
        )
        manager.createNotificationChannel(channel)
    }

    fun buildNotification(context: Context, content: NoticeContent): Notification {
        ensureChannel(context)
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_CLEAR_TOP or
                Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(EXTRA_ROUTE, content.targetRoute)
            putExtra(EXTRA_EVENT_TYPE, content.eventType)
            putExtra(EXTRA_DETAIL, content.detail)
        }
        val pendingIntent = PendingIntent.getActivity(
            context,
            content.eventType.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.wattflow_icon)
            .setContentTitle(content.title)
            .setContentText(content.text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(content.text))
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setContentIntent(pendingIntent)
            .build()
    }
}
