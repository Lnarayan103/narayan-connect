package com.example.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.dp
import com.narayan.connect.gateway.core.ThemeMode

private val DarkColorScheme = darkColorScheme(
    primary = SignalCyan,
    onPrimary = OnSignalCyan,
    primaryContainer = SignalCyanContainer,
    onPrimaryContainer = OnSignalCyanContainer,
    secondary = SignalEmerald,
    onSecondary = OnSignalEmerald,
    secondaryContainer = SignalEmeraldContainer,
    onSecondaryContainer = OnSignalEmeraldContainer,
    tertiary = SignalAmber,
    onTertiary = OnSignalCyan,
    tertiaryContainer = SignalAmberContainer,
    onTertiaryContainer = OnSignalAmberContainer,
    error = SignalCrimson,
    onError = TextPrimaryDark,
    errorContainer = SignalCrimsonContainer,
    onErrorContainer = OnSignalCrimsonContainer,
    background = ObsidianBg,
    onBackground = TextPrimaryDark,
    surface = ObsidianSurface,
    onSurface = TextPrimaryDark,
    surfaceVariant = ObsidianSurfaceVariant,
    onSurfaceVariant = TextSecondaryDark,
    surfaceContainer = ObsidianSurfaceContainer,
    outline = ObsidianOutline,
    outlineVariant = ObsidianOutlineVariant
)

private val LightColorScheme = lightColorScheme(
    primary = SignalCyanLight,
    onPrimary = AlabasterSurface,
    primaryContainer = SignalCyanContainerLight,
    onPrimaryContainer = OnSignalCyanContainerLight,
    secondary = SignalEmeraldLight,
    onSecondary = AlabasterSurface,
    secondaryContainer = SignalEmeraldContainerLight,
    onSecondaryContainer = OnSignalEmeraldContainerLight,
    tertiary = SignalAmberLight,
    onTertiary = AlabasterSurface,
    tertiaryContainer = SignalAmberContainerLight,
    onTertiaryContainer = OnSignalAmberContainerLight,
    error = SignalCrimsonLight,
    onError = AlabasterSurface,
    errorContainer = SignalCrimsonContainerLight,
    onErrorContainer = OnSignalCrimsonContainerLight,
    background = AlabasterBg,
    onBackground = TextPrimaryLight,
    surface = AlabasterSurface,
    onSurface = TextPrimaryLight,
    surfaceVariant = AlabasterSurfaceVariant,
    onSurfaceVariant = TextSecondaryLight,
    surfaceContainer = AlabasterSurface,
    outline = AlabasterOutline,
    outlineVariant = AlabasterSurfaceVariant
)

val GatewayShapes = Shapes(
    small = RoundedCornerShape(10.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(22.dp)
)

@Composable
fun NarayanGatewayTheme(
    themeMode: ThemeMode = ThemeMode.SYSTEM,
    content: @Composable () -> Unit
) {
    val useDark = when (themeMode) {
        ThemeMode.SYSTEM -> isSystemInDarkTheme()
        ThemeMode.DARK -> true
        ThemeMode.LIGHT -> false
    }
    val colors = if (useDark) DarkColorScheme else LightColorScheme

    MaterialTheme(
        colorScheme = colors,
        typography = Typography,
        shapes = GatewayShapes,
        content = content
    )
}
