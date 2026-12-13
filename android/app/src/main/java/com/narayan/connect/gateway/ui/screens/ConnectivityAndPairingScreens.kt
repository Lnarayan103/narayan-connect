package com.narayan.connect.gateway.ui.screens

import android.Manifest
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Lan
import androidx.compose.material.icons.rounded.QrCodeScanner
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Router
import androidx.compose.material.icons.rounded.Usb
import androidx.compose.material.icons.rounded.VerifiedUser
import androidx.compose.material.icons.rounded.Wifi
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.example.R
import com.narayan.connect.gateway.backend.SocketConnectionState
import com.narayan.connect.gateway.ui.GatewayUiState
import com.narayan.connect.gateway.ui.components.CameraQrScannerBox
import com.narayan.connect.gateway.ui.components.KeyValueRow
import com.narayan.connect.gateway.ui.components.NoticeCallout
import com.narayan.connect.gateway.ui.components.StatusPill
import com.narayan.connect.gateway.ui.components.StatusTone
import com.narayan.connect.gateway.ui.components.TelemetryCard
import com.narayan.connect.gateway.ui.components.formatTimestamp

@Composable
fun ConnectivityScreen(
    state: GatewayUiState,
    onRefresh: () -> Unit,
    onProbeBackend: () -> Unit,
    onReconnect: () -> Unit
) {
    val conn = state.connectivity

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .testTag("connectivity_screen"),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item {
            TelemetryCard(
                title = "Transport & Backend Reachability",
                icon = Icons.Rounded.Lan,
                trailing = {
                    StatusPill(
                        label = conn.activeTransport.uppercase(),
                        tone = if (conn.activeTransport != "unknown") StatusTone.POSITIVE else StatusTone.WARNING
                    )
                }
            ) {
                KeyValueRow("Backend Reachability", state.runtime.reachabilityStatus)
                KeyValueRow("Socket.IO State", state.runtime.socketState.name, monoValue = true)
                KeyValueRow("Next Reconnect", formatTimestamp(state.runtime.nextReconnectAtMs), monoValue = true)
                KeyValueRow("Last Sync", formatTimestamp(state.runtime.lastNetworkSyncMs), monoValue = true)
                KeyValueRow("Connection Priority", state.settings.connectionPreference.label)
                KeyValueRow("Phone Internet", conn.internetState.uppercase(), monoValue = true)
                KeyValueRow("USB Tether + Wi-Fi", if (conn.simultaneousUsbTetherAndWifi) "Simultaneous Active" else "Not Simultaneous")

                Spacer(Modifier.height(10.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = onProbeBackend,
                        modifier = Modifier
                            .weight(1f)
                            .testTag("probe_backend_button")
                    ) {
                        Text("Check PC Backend")
                    }
                    FilledTonalButton(
                        onClick = onReconnect,
                        modifier = Modifier.testTag("reconnect_socket_button")
                    ) {
                        Text("Reconnect")
                    }
                    OutlinedButton(
                        onClick = onRefresh,
                        modifier = Modifier.testTag("refresh_connectivity_button")
                    ) {
                        Icon(Icons.Rounded.Refresh, contentDescription = null, modifier = Modifier.size(18.dp))
                    }
                }
            }
        }

        item {
            TelemetryCard(
                title = "USB Connection & Tethering",
                icon = Icons.Rounded.Usb,
                trailing = {
                    StatusPill(
                        label = if (conn.usbTetheringActive) "Tethering UP" else if (conn.usbConnected) "USB Plugged" else "Unplugged",
                        tone = if (conn.usbTetheringActive) StatusTone.POSITIVE else if (conn.usbConnected) StatusTone.INFO else StatusTone.NEUTRAL
                    )
                }
            ) {
                KeyValueRow("USB Cable State", if (conn.usbConnected) "Connected" else "Disconnected")
                KeyValueRow("USB Tethering Interface", conn.usbTetheringInterfaceName ?: "Not Active")
                KeyValueRow("USB Interface IP", conn.usbTetheringAddress ?: "Unavailable", monoValue = true)
                KeyValueRow(
                    "USB Debugging (ADB)",
                    when (conn.usbDebuggingEnabled) {
                        true -> "Enabled (Not required for production)"
                        false -> "Disabled"
                        null -> "Unavailable"
                    }
                )
                Spacer(Modifier.height(6.dp))
                Text(
                    text = "Note: USB tethering provides SIM-to-PC internet uplink. Reaching the Windows backend over USB tethering requires the Windows PC to listen on its USB RNDIS/LAN interface with HTTPS.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        item {
            TelemetryCard(
                title = "Wi-Fi LAN Connection",
                icon = Icons.Rounded.Wifi,
                trailing = {
                    StatusPill(
                        label = if (conn.wifiConnected) "Connected" else if (conn.wifiEnabled) "Enabled" else "Off",
                        tone = if (conn.wifiConnected) StatusTone.POSITIVE else StatusTone.NEUTRAL
                    )
                }
            ) {
                KeyValueRow("Wi-Fi Radio", if (conn.wifiEnabled) "Enabled" else "Disabled")
                KeyValueRow("Network SSID", conn.wifiSsid)
                KeyValueRow("Local Wi-Fi IP", conn.wifiIpAddress ?: "Unavailable", monoValue = true)
                KeyValueRow(
                    "Signal Strength",
                    when {
                        conn.wifiSignalDbm != null && conn.wifiSignalLevel != null -> "${conn.wifiSignalDbm} dBm (Level ${conn.wifiSignalLevel}/4)"
                        conn.wifiSignalDbm != null -> "${conn.wifiSignalDbm} dBm"
                        else -> "Unavailable"
                    }
                )
            }
        }

        // Truthful Windows Hotspot Panel
        item {
            TelemetryCard(
                title = "Windows PC Hotspot Topology",
                icon = Icons.Rounded.Router,
                trailing = {
                    StatusPill(
                        label = state.runtime.backendNetworkStatus?.hotspot?.uppercase() ?: "UNKNOWN",
                        tone = StatusTone.WARNING
                    )
                }
            ) {
                KeyValueRow("Phone USB Tether", if (conn.usbTetheringActive) "Detected" else "Not Detected")
                KeyValueRow("PC Backend Reachable", if (state.runtime.socketState == SocketConnectionState.READY) "Yes" else state.runtime.reachabilityStatus)
                KeyValueRow("PC Internet (Backend)", state.runtime.backendNetworkStatus?.internet ?: "Awaiting backend report")
                KeyValueRow("PC Hotspot (Backend)", state.runtime.backendNetworkStatus?.hotspot ?: "Unknown")
                state.runtime.backendNetworkStatus?.connectedClientCount?.let { count ->
                    KeyValueRow("Connected Clients", count.toString())
                }
                Spacer(Modifier.height(8.dp))
                NoticeCallout(
                    title = "Windows Owns Mobile Hotspot (HTTP 501 in v1.0.0)",
                    body = "Hotspot start/stop and Windows ICS are not implemented in backend v1.0.0 and are never faked inside this Android app.",
                    tone = StatusTone.WARNING
                )
            }
        }

        // Detected Local Network Interfaces
        if (conn.interfaces.isNotEmpty()) {
            item {
                TelemetryCard(title = "Reported Phone Network Interfaces (${conn.interfaces.size})") {
                    conn.interfaces.forEach { iface ->
                        KeyValueRow(
                            label = "${iface.name} [${iface.kind}]",
                            value = "${iface.address ?: "no IPv4"} (${iface.state})",
                            monoValue = true
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun DevicePairingScreen(
    state: GatewayUiState,
    onUsernameChange: (String) -> Unit,
    onPasswordChange: (String) -> Unit,
    onSubmitLogin: () -> Unit
) {
    val pairing = state.pairing
    LazyColumn(
        modifier = Modifier.fillMaxSize().testTag("pairing_screen"),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item {
            TelemetryCard(
                title = "Master Account Authentication",
                icon = Icons.Rounded.VerifiedUser,
                trailing = {
                    val (label, tone) = when {
                        state.session == null -> "Signed out" to StatusTone.NEUTRAL
                        state.session.isRevoked -> "Revoked" to StatusTone.NEGATIVE
                        state.session.isExpired() -> "Expired" to StatusTone.WARNING
                        else -> "Authenticated" to StatusTone.POSITIVE
                    }
                    StatusPill(label = label, tone = tone)
                }
            ) {
                KeyValueRow("Device UUID", state.session?.deviceId ?: "Assigned after login", monoValue = true)
                KeyValueRow("Account role", state.session?.role ?: "Master", monoValue = true)
                KeyValueRow("Device type", state.session?.deviceType ?: "master_android", monoValue = true)
                KeyValueRow("Session storage", "Android Keystore AES-256-GCM")
            }
        }
        item {
            TelemetryCard(title = "Sign in to Narayan Connect", icon = Icons.Rounded.VerifiedUser) {
                Text("Use the Master username and password created in the Owner Dashboard.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.height(14.dp))
                OutlinedTextField(
                    value = pairing.usernameInput, onValueChange = onUsernameChange,
                    label = { Text("Master username") }, singleLine = true,
                    modifier = Modifier.fillMaxWidth().testTag("master_username_input")
                )
                Spacer(Modifier.height(10.dp))
                OutlinedTextField(
                    value = pairing.passwordInput, onValueChange = onPasswordChange,
                    label = { Text("Password") }, singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    modifier = Modifier.fillMaxWidth().testTag("master_password_input")
                )
                Spacer(Modifier.height(14.dp))
                Button(
                    onClick = onSubmitLogin,
                    enabled = !pairing.isPairingInProgress && pairing.usernameInput.trim().length >= 3 && pairing.passwordInput.length >= 10,
                    modifier = Modifier.fillMaxWidth().height(50.dp).testTag("submit_master_login")
                ) {
                    if (pairing.isPairingInProgress) {
                        CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
                        Spacer(Modifier.width(10.dp))
                        Text("Signing in...")
                    } else Text("Sign in")
                }
                pairing.lastPairingMessage?.let { msg ->
                    Spacer(Modifier.height(12.dp))
                    NoticeCallout(
                        title = if (pairing.lastPairingWasError) "Login Failed" else "Login Update",
                        body = msg,
                        tone = if (pairing.lastPairingWasError) StatusTone.NEGATIVE else StatusTone.POSITIVE
                    )
                }
            }
        }
    }
}
