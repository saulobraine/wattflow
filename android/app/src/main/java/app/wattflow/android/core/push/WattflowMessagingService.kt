package app.wattflow.android.core.push

import androidx.core.app.NotificationManagerCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import dagger.hilt.android.AndroidEntryPoint
import javax.inject.Inject

/**
 * Recebimento FCM (M7): na sombra/bloqueio so titulo generico + texto
 * generico; o detalhe operacional e guardado no [PushRepository] e lido na
 * tela aberta pelo toque. Sem sessao/permissao, o detalhe continua guardado
 * para a proxima abertura (nunca viaja na notificacao).
 */
@AndroidEntryPoint
class WattflowMessagingService : FirebaseMessagingService() {

    @Inject
    lateinit var pushRepository: PushRepository

    override fun onMessageReceived(message: RemoteMessage) {
        val eventType = message.data["eventType"].orEmpty()
        val detail = message.data["detail"].orEmpty()
        val deepLink = message.data["deepLink"]
        pushRepository.onAlertReceived(eventType, detail)
        val content = PushNotifications.contentFor(eventType, deepLink, detail)
        val notification = PushNotifications.buildNotification(this, content)
        try {
            NotificationManagerCompat.from(this).notify(NOTIFICATION_ID, notification)
        } catch (error: SecurityException) {
            // POST_NOTIFICATIONS negada (API 33+): o sistema descarta; o
            // detalhe ja esta guardado no repositorio para a proxima abertura.
        }
    }

    override fun onNewToken(token: String) {
        pushRepository.handleRotatedToken(token)
    }

    private companion object {
        const val NOTIFICATION_ID = 7001
    }
}
