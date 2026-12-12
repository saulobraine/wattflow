package app.wattflow.android.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.unit.sp

// Tokens do design system (plano SS8.2): port completo de tipografia/espacamento no M1.
private val WattFlowPrimary = Color(0xFF4EDEA3)
private val WattFlowSecondary = Color(0xFFFFB95F)
private val WattFlowTertiary = Color(0xFF4CD7F6)
private val WattFlowBackground = Color(0xFF0E1419)
private val WattFlowSurface = Color(0xFF171F27)
private val WattFlowSurfaceVariant = Color(0xFF232D38)

private val DarkColors = darkColorScheme(
    primary = WattFlowPrimary,
    secondary = WattFlowSecondary,
    tertiary = WattFlowTertiary,
    background = WattFlowBackground,
    surface = WattFlowSurface,
    surfaceVariant = WattFlowSurfaceVariant,
    onPrimary = Color(0xFF052E1F),
    onBackground = Color(0xFFE6EEF4),
    onSurface = Color(0xFFE6EEF4)
)

private val LightColors = lightColorScheme(
    primary = Color(0xFF00795A),
    secondary = Color(0xFF8A5310),
    tertiary = Color(0xFF006A7A),
    background = Color(0xFFF4F8FB),
    surface = Color(0xFFFFFFFF),
    onPrimary = Color.White,
    onBackground = Color(0xFF10181F),
    onSurface = Color(0xFF10181F)
)

// Convencoes SS8.2: texto >=16sp em campos, metricas em mono tabular.
private val WattFlowTypography = Typography(
    bodyLarge = TextStyle(
        fontFamily = FontFamily.Default,
        fontWeight = FontWeight.Normal,
        fontSize = 16.sp,
        lineHeight = 24.sp
    ),
    bodyMedium = TextStyle(
        fontFamily = FontFamily.Default,
        fontWeight = FontWeight.Normal,
        fontSize = 16.sp,
        lineHeight = 22.sp
    ),
    titleMedium = TextStyle(
        fontFamily = FontFamily.Default,
        fontWeight = FontWeight.SemiBold,
        fontSize = 17.sp,
        lineHeight = 24.sp
    ),
    labelMedium = TextStyle(
        fontFamily = FontFamily.Default,
        fontWeight = FontWeight.Medium,
        fontSize = 13.sp,
        lineHeight = 18.sp
    )
)

private val WattFlowShapes = Shapes(
    small = RoundedCornerShape(8.dp),
    medium = RoundedCornerShape(8.dp),
    large = RoundedCornerShape(12.dp)
)

@Composable
fun WattFlowTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit
) {
    MaterialTheme(
        colorScheme = if (darkTheme) DarkColors else LightColors,
        typography = WattFlowTypography,
        shapes = WattFlowShapes,
        content = content
    )
}
