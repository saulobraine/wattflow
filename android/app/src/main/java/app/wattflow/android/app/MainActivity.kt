package app.wattflow.android.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import app.wattflow.android.core.push.PushNotifications
import app.wattflow.android.core.push.PushRepository
import app.wattflow.android.ui.theme.WattFlowTheme
import dagger.hilt.android.AndroidEntryPoint
import javax.inject.Inject

@AndroidEntryPoint
class MainActivity : ComponentActivity() {

    @Inject
    lateinit var pushRepository: PushRepository

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        handlePushIntent(intent)
        setContent {
            WattFlowTheme {
                WattFlowNavHost()
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handlePushIntent(intent)
    }

    /**
     * Toque na notificacao (M7): o detalhe vem dos extras internos e fica
     * guardado no [PushRepository]; a rota pendente e consumida pelo NavHost
     * na area autenticada. Token nunca viaja em intent.
     */
    private fun handlePushIntent(intent: Intent?) {
        val eventType = intent?.getStringExtra(PushNotifications.EXTRA_EVENT_TYPE)
            ?: return
        val detail = intent.getStringExtra(PushNotifications.EXTRA_DETAIL).orEmpty()
        val route = intent.getStringExtra(PushNotifications.EXTRA_ROUTE)
            ?: PushNotifications.routeFor(eventType)
        pushRepository.onAlertReceived(eventType, detail)
        pushRepository.setPendingRoute(route)
    }
}
