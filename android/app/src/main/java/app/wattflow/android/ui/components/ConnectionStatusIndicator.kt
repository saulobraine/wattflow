package app.wattflow.android.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import app.wattflow.android.data.repository.ConnectionStatus

/**
 * Selo de conexao PURAMENTE apresentacional (fecha C02 no nativo): nao abre
 * stream, nao conhece repositorio - apenas pinta o estado recebido, com os
 * cinco rotulos nomeados em pt-BR (plano SS3.5).
 */
@Composable
fun ConnectionStatusIndicator(
    status: ConnectionStatus,
    modifier: Modifier = Modifier
) {
    val label = when (status) {
        ConnectionStatus.LIVE -> "Ao Vivo"
        ConnectionStatus.POLLING -> "Ao Vivo (Polling)"
        ConnectionStatus.CONNECTING -> "Conectando"
        ConnectionStatus.RECONNECTING -> "Reconectando"
        ConnectionStatus.OFFLINE -> "Offline"
    }
    val dotColor = when (status) {
        ConnectionStatus.LIVE, ConnectionStatus.POLLING -> Color(0xFF10B981)
        ConnectionStatus.CONNECTING -> Color(0xFF0EA5E9)
        ConnectionStatus.RECONNECTING -> Color(0xFFF59E0B)
        ConnectionStatus.OFFLINE -> Color(0xFFF43F5E)
    }
    Row(
        modifier = modifier
            .semantics { contentDescription = "Status da conexão: $label" }
            .clip(RoundedCornerShape(50))
            .border(1.dp, dotColor.copy(alpha = 0.5f), RoundedCornerShape(50))
            .background(dotColor.copy(alpha = 0.12f))
            .padding(horizontal = 10.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        Box(
            modifier = Modifier
                .size(8.dp)
                .clip(CircleShape)
                .background(dotColor)
        )
        Text(
            text = label,
            style = MaterialTheme.typography.labelMedium,
            color = dotColor
        )
    }
}
