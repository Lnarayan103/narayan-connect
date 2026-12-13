package com.narayan.connect.gateway.ui.screens

import android.content.Intent
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Logout
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material.icons.rounded.Security
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Terminal
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import com.example.ui.theme.JetBrainsMonoFamily
import com.narayan.connect.gateway.backend.BackendApiContract
import com.narayan.connect.gateway.core.ConnectionPreference
import com.narayan.connect.gateway.core.ThemeMode
import com.narayan.connect.gateway.ui.GatewayUiState
import com.narayan.connect.gateway.ui.components.KeyValueRow
import com.narayan.connect.gateway.ui.components.NoticeCallout
import com.narayan.connect.gateway.ui.components.StatusPill
import com.narayan.connect.gateway.ui.components.StatusTone
import com.narayan.connect.gateway.ui.components.TelemetryCard
import com.narayan.connect.gateway.ui.components.formatTimestamp

@Composable
fun GatewayLogsScreen(
    state: GatewayUiState,
    onClearLogs: () -> Unit
) {
    var selectedLevel by remember { mutableStateOf("ALL") }
    val filtered = remember(state.logs, selectedLevel) {
        if (selectedLevel == "ALL") state.logs else state.logs.filter { it.level == selectedLevel }
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .testTag("logs_screen"),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        item {
            NoticeCallout(
                title = "Sanitized Telemetry Logs Only",
                body = "Access tokens, pairing tokens, private keys, full phone numbers, and raw audio are automatically stripped before logging.",
                tone = StatusTone.INFO
            )
        }

        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("ALL", "INFO", "WARN", "ERROR").forEach { lvl ->
                        FilterChip(
                            selected = selectedLevel == lvl,
                            onClick = { selectedLevel = lvl },
                            label = { Text(lvl) }
                        )
                    }
                }
                OutlinedButton(
                    onClick = onClearLogs,
                    modifier = Modifier.testTag("clear_logs_button")
                ) {
                    Icon(Icons.Rounded.DeleteOutline, contentDescription = null)
                    Spacer(Modifier.width(4.dp))
                    Text("Clear")
                }
            }
        }

        if (filtered.isEmpty()) {
            item {
                TelemetryCard(title = "No Log Entries", icon = Icons.Rounded.Terminal) {
                    Text(
                        text = "Gateway events, heartbeats, and sanitized API summaries will appear here.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        } else {
            items(filtered, key = { it.id }) { entry ->
                val tone = when (entry.level) {
                    "ERROR" -> StatusTone.NEGATIVE
                    "WARN" -> StatusTone.WARNING
                    "INFO" -> StatusTone.INFO
                    else -> StatusTone.NEUTRAL
                }
                TelemetryCard {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        StatusPill(label = "${entry.level} • ${entry.tag}", tone = tone)
                        Text(
                            text = formatTimestamp(entry.timestampMs),
                            style = MaterialTheme.typography.labelSmall,
                            fontFamily = JetBrainsMonoFamily,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    Spacer(Modifier.height(6.dp))
                    Text(
                        text = entry.message,
                        style = MaterialTheme.typography.bodySmall,
                        fontFamily = JetBrainsMonoFamily,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                }
            }
        }
    }
}

@Composable
fun SettingsScreen(
    state: GatewayUiState,
    onSaveServerUrl: (String) -> Unit,
    onSetAutoReconnect: (Boolean) -> Unit,
    onSetAutoStartOnBoot: (Boolean) -> Unit,
    onSetAllowLoopbackDev: (Boolean) -> Unit,
    onSetConnectionPref: (ConnectionPreference) -> Unit,
    onSetThemeMode: (ThemeMode) -> Unit,
    onRefreshPermissions: () -> Unit,
    onProbeDiagnostics: () -> Unit,
    onDisconnect: () -> Unit,
    onLogout: () -> Unit
) {
    val context = LocalContext.current

    val singlePermLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { onRefreshPermissions() }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .testTag("settings_screen"),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        // Backend endpoint is fixed in the app; it is intentionally not exposed in UI.
        item {
            TelemetryCard(title = "Connection & Service", icon = Icons.Rounded.Settings) {
                OutlinedButton(
                    onClick = onProbeDiagnostics,
                    modifier = Modifier.fillMaxWidth().testTag("settings_diagnostics_button")
                ) {
                    Text("Run Connection Diagnostics")
                }
                Spacer(Modifier.height(12.dp))
                ToggleSettingRow(
                    title = "Auto-Reconnect",
                    subtitle = "Reconnect Socket.IO using exponential backoff with jitter.",
                    checked = state.settings.autoReconnect,
                    onCheckedChange = onSetAutoReconnect,
                    testTag = "toggle_auto_reconnect"
                )
                ToggleSettingRow(
                    title = "Auto-Start on Boot (Opt-In)",
                    subtitle = "Schedules WorkManager health sync after device reboot (respects Android 15+/16 FGS rules).",
                    checked = state.settings.autoStartOnBoot,
                    onCheckedChange = onSetAutoStartOnBoot,
                    testTag = "toggle_auto_start"
                )
                ToggleSettingRow(
                    title = "Allow Dev Loopback HTTP (127.0.0.1)",
                    subtitle = "Temporary ADB reverse testing ONLY. Production LAN always requires HTTPS.",
                    checked = state.settings.allowLoopbackHttpForDev,
                    onCheckedChange = onSetAllowLoopbackDev,
                    testTag = "toggle_loopback_dev"
                )
            }
        }

        // Connection Preference & Theme
        item {
            TelemetryCard(title = "Transport Priority & Appearance") {
                Text("Connection Preference", style = MaterialTheme.typography.titleSmall)
                Spacer(Modifier.height(6.dp))
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    ConnectionPreference.entries.forEach { pref ->
                        FilterChip(
                            selected = state.settings.connectionPreference == pref,
                            onClick = { onSetConnectionPref(pref) },
                            label = { Text(pref.label) }
                        )
                    }
                }
                Spacer(Modifier.height(12.dp))
                Text("Interface Theme", style = MaterialTheme.typography.titleSmall)
                Spacer(Modifier.height(6.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    ThemeMode.entries.forEach { mode ->
                        FilterChip(
                            selected = state.settings.themeMode == mode,
                            onClick = { onSetThemeMode(mode) },
                            label = { Text(mode.label) }
                        )
                    }
                }
                Spacer(Modifier.height(12.dp))
                OutlinedButton(
                    onClick = {
                        val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                            putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
                        }
                        runCatching { context.startActivity(intent) }
                    },
                    modifier = Modifier.testTag("open_notification_settings_button")
                ) {
                    Icon(Icons.Rounded.Notifications, contentDescription = null)
                    Spacer(Modifier.width(6.dp))
                    Text("Android Notification Settings")
                }
            }
        }

        // Permission Management
        item {
            TelemetryCard(title = "Runtime Permission Center", icon = Icons.Rounded.Security) {
                state.permissions?.toItemList()?.forEach { perm ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 6.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(perm.label, style = MaterialTheme.typography.titleSmall)
                            Text(
                                perm.purpose,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Spacer(Modifier.width(8.dp))
                        if (perm.isGranted) {
                            StatusPill(label = "Granted", tone = StatusTone.POSITIVE)
                        } else {
                            OutlinedButton(onClick = { singlePermLauncher.launch(perm.permission) }) {
                                Text("Grant")
                            }
                        }
                    }
                }
            }
        }

        // Backend Contract Transparency (Unverified Assumptions List)
        item {
            TelemetryCard(title = "Backend v${BackendApiContract.BACKEND_VERSION} Contract Notes", icon = Icons.Rounded.Info) {
                KeyValueRow("App Version", state.appVersion, monoValue = true)
                KeyValueRow("API Base Path", BackendApiContract.API_BASE_PATH, monoValue = true)
                KeyValueRow("Device", state.deviceModelLabel)
                KeyValueRow("Android SDK", state.androidVersionLabel)
                Spacer(Modifier.height(8.dp))
                Text(
                    text = "Unverified API Assumptions (awaiting backend source):",
                    style = MaterialTheme.typography.titleSmall
                )
                Spacer(Modifier.height(4.dp))
                BackendApiContract.UNVERIFIED_ASSUMPTIONS.forEach { note ->
                    Text(
                        text = "• $note",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(vertical = 2.dp)
                    )
                }
            }
        }

        // Disconnect & Logout
        item {
            TelemetryCard(title = "Session Controls", icon = Icons.Rounded.Logout) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    OutlinedButton(
                        onClick = onDisconnect,
                        modifier = Modifier
                            .weight(1f)
                            .testTag("settings_disconnect_button")
                    ) {
                        Text("Disconnect")
                    }
                    Button(
                        onClick = onLogout,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = MaterialTheme.colorScheme.error,
                            contentColor = MaterialTheme.colorScheme.onError
                        ),
                        modifier = Modifier
                            .weight(1f)
                            .testTag("settings_logout_button")
                    ) {
                        Text("Logout & Wipe")
                    }
                }
            }
        }
    }
}

@Composable
private fun ToggleSettingRow(
    title: String,
    subtitle: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    testTag: String
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 6.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleSmall)
            Text(
                subtitle,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
        Spacer(Modifier.width(12.dp))
        Switch(
            checked = checked,
            onCheckedChange = onCheckedChange,
            modifier = Modifier.testTag(testTag)
        )
    }
}
