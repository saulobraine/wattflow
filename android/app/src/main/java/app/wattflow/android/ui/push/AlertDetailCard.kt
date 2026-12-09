package app.wattflow.android.ui.push

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle

/**
 * Detalhe operacional do ultimo alerta push (M7): lido aqui dentro do app —
 * nunca na sombra/bloqueio. Dispensar limpa o aviso guardado localmente.
 */
@Composable
fun AlertDetailCard(
    viewModel: PushViewModel,
    modifier: Modifier = Modifier
) {
    val alert by viewModel.lastAlert.collectAsStateWithLifecycle()
    val notice = alert ?: return
    Card(modifier = modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                text = "Alerta WattFlow",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold
            )
            Text(
                text = notice.detail,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 6.dp)
            )
            TextButton(
                onClick = viewModel::dismissAlert,
                modifier = Modifier
                    .heightIn(min = 48.dp)
                    .semantics { contentDescription = "Dispensar o alerta" }
            ) {
                Text("Dispensar")
            }
        }
    }
}
