package com.narayan.connect.gateway.ui.screens

import android.Manifest
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.BatteryChargingFull
import androidx.compose.material.icons.rounded.Call
import androidx.compose.material.icons.rounded.CellTower
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Devices
import androidx.compose.material.icons.rounded.GraphicEq
import androidx.compose.material.icons.rounded.Hub
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.SimCard
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material.icons.rounded.Usb
import androidx.compose.material.icons.rounded.Wifi
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.narayan.connect.gateway.audio.AudioBridgeStatus
import com.narayan.connect.gateway.backend.SocketConnectionState
import com.narayan.connect.gateway.ui.GatewayUiState
import com.narayan.connect.gateway.ui.components.KeyValueRow
import com.narayan.connect.gateway.ui.components.NoticeCallout
import com.narayan.connect.gateway.ui.components.StatusPill
import com.narayan.connect.gateway.ui.components.StatusTone
import com.narayan.connect.gateway.ui.components.TelemetryCard
import com.narayan.connect.gateway.ui.components.formatTimestamp

@Composable
fun DashboardScreen(
    state: GatewayUiState,
    onStartGateway: () -> Unit,
    onStopGateway: () -> Unit,
    onRefresh: () -> Unit,
    onNavigateTo: (String) -> Unit
) {
    val notificationPermLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { onStartGateway() }

    val socketTone = when (state.runtime.socketState) {
        SocketConnectionState.READY -> StatusTone.POSITIVE
        SocketConnectionState.CONNECTED, SocketConnectionState.CONNECTING, SocketConnectionState.RECONNECTING -> StatusTone.INFO
        SocketConnectionState.AUTH_FAILED, SocketConnectionState.REVOKED -> StatusTone.NEGATIVE
        SocketConnectionState.DISCONNECTED -> StatusTone.NEUTRAL
    }

    val audioStatus = state.audioReport?.status ?: AudioBridgeStatus.UNSUPPORTED
    val audioTone = when (audioStatus) {
        AudioBridgeStatus.SUPPORTED -> StatusTone.POSITIVE
        AudioBridgeStatus.TESTING_REQUIRED -> StatusTone.INFO
        AudioBridgeStatus.PERMISSION_REQUIRED -> StatusTone.WARNING
        else -> StatusTone.NEGATIVE
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .testTag("dashboard_screen"),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        // Hero Gateway Status Banner
        item {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(MaterialTheme.shapes.large)
                    .background(
                        Brush.linearGradient(
                            colors = listOf(
                                MaterialTheme.colorScheme.primaryContainer,
                                MaterialTheme.colorScheme.surface
                            )
                        )
                    )
                    .padding(18.dp)
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "NARAYAN CONNECT",
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.primary
                            )
                            Text(
                                text = if (state.runtime.serviceRunning) "Gateway Active" else "Gateway Standby",
                                style = MaterialTheme.typography.headlineSmall,
                                color = MaterialTheme.colorScheme.onSurface
                            )
                        }
                        StatusPill(
                            label = state.runtime.socketState.name,
                            tone = socketTone
                        )
                    }

                    Text(
                        text = if (state.session != null) {
                            "Paired Master: ${state.session.deviceName} (${state.session.deviceId.take(12)}…)"
                        } else {
                            "Not paired with Windows PC backend yet. Open Pairing to connect."
                        },
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        if (!state.runtime.serviceRunning) {
                            Button(
                                onClick = {
                                    if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.TIRAMISU &&
                                        state.permissions?.postNotifications == false
                                    ) {
                                        notificationPermLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                                    } else {
                                        onStartGateway()
                                    }
                                },
                                modifier = Modifier
                                    .weight(1f)
                                    .testTag("start_gateway_button")
                            ) {
                                Icon(Icons.Rounded.PlayArrow, contentDescription = null)
                                Spacer(Modifier.width(6.dp))
                                Text("Start Gateway")
                            }
                        } else {
                            Button(
                                onClick = onStopGateway,
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = MaterialTheme.colorScheme.error,
                                    contentColor = MaterialTheme.colorScheme.onError
                                ),
                                modifier = Modifier
                                    .weight(1f)
                                    .testTag("stop_gateway_button")
                            ) {
                                Icon(Icons.Rounded.Stop, contentDescription = null)
                                Spacer(Modifier.width(6.dp))
                                Text("Stop Gateway")
                            }
                        }

                        FilledTonalButton(
                            onClick = onRefresh,
                            modifier = Modifier.testTag("dashboard_refresh_button")
                        ) {
                            Icon(Icons.Rounded.Refresh, contentDescription = "Refresh telemetry")
                        }
                    }
                }
            }
        }

        // Revoked / Active Error Notice
        if (state.session?.isRevoked == true) {
            item {
                NoticeCallout(
                    title = "Device Token Revoked",
                    body = "This Android gateway was revoked on the Windows PC. Open Pairing to re-pair with a fresh master token.",
                    tone = StatusTone.NEGATIVE
                )
            }
        } else if (state.runtime.lastError != null) {
            item {
                NoticeCallout(
                    title = "Backend Status (${state.runtime.lastError.code})",
                    body = state.runtime.lastError.userMessage,
                    tone = if (state.runtime.lastError.code == "HTTP_501") StatusTone.WARNING else StatusTone.NEGATIVE
                )
            }
        }

        // Quick 2-Column Status Tiles
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                MetricTile(
                    modifier = Modifier
                        .weight(1f)
                        .testTag("tile_sim_manager"),
                    icon = Icons.Rounded.SimCard,
                    title = "SIM & Cellular",
                    primaryValue = state.sim.activeCarrier,
                    secondaryValue = "${state.sim.primarySimState} • ${state.sim.activeNetworkType}",
                    onClick = { onNavigateTo("sim_manager") }
                )
                MetricTile(
                    modifier = Modifier
                        .weight(1f)
                        .testTag("tile_audio_bridge"),
                    icon = Icons.Rounded.GraphicEq,
                    title = "Audio Bridge",
                    primaryValue = audioStatus.label,
                    secondaryValue = "Tap for capability report",
                    onClick = { onNavigateTo("audio_bridge") }
                )
            }
        }

        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                MetricTile(
                    modifier = Modifier
                        .weight(1f)
                        .testTag("tile_connectivity"),
                    icon = if (state.connectivity.usbTetheringActive) Icons.Rounded.Usb else Icons.Rounded.Wifi,
                    title = "Active Transport",
                    primaryValue = state.connectivity.activeTransport.uppercase(),
                    secondaryValue = "USB: ${if (state.connectivity.usbConnected) "Plugged" else "None"} • Wi-Fi: ${if (state.connectivity.wifiConnected) "On" else "Off"}",
                    onClick = { onNavigateTo("connectivity") }
                )
                MetricTile(
                    modifier = Modifier
                        .weight(1f)
                        .testTag("tile_call_state"),
                    icon = Icons.Rounded.Call,
                    title = "Call State",
                    primaryValue = state.activeCall.state.label,
                    secondaryValue = if (state.pendingCallEventsCount > 0) "${state.pendingCallEventsCount} event(s) queued" else state.activeCall.controls.controlModeLabel.take(28),
                    onClick = { onNavigateTo("calling") }
                )
            }
        }

        // Detailed Telemetry Summary Card
        item {
            TelemetryCard(
                title = "Gateway Identity & Health",
                icon = Icons.Rounded.Hub,
                trailing = {
                    StatusPill(
                        label = "${state.connectivity.batteryPercent}%",
                        tone = if (state.connectivity.batteryPercent >= 20) StatusTone.POSITIVE else StatusTone.WARNING
                    )
                }
            ) {
                KeyValueRow("Device Model", state.deviceModelLabel)
                KeyValueRow("Android OS", state.androidVersionLabel)
                KeyValueRow("Device UUID", state.session?.deviceId ?: "Unpaired", monoValue = true)
                KeyValueRow("Device Type", state.session?.deviceType ?: "master_android (pending)", monoValue = true)
                KeyValueRow("Last Heartbeat", formatTimestamp(state.runtime.lastHeartbeatMs), monoValue = true)
                KeyValueRow("Last Network Sync", formatTimestamp(state.runtime.lastNetworkSyncMs), monoValue = true)
                KeyValueRow("Battery Level", "${state.connectivity.batteryPercent}%")
                KeyValueRow("USB Tethering", if (state.connectivity.usbTetheringActive) "Active (${state.connectivity.usbTetheringInterfaceName})" else "Not Detected")
                KeyValueRow("Wi-Fi Status", if (state.connectivity.wifiConnected) state.connectivity.wifiSsid else if (state.connectivity.wifiEnabled) "Enabled (Disconnected)" else "Disabled")
                KeyValueRow("Audio Capability", audioStatus.apiValue, monoValue = true)
            }
        }

        // Quick Links to Secondary Workspaces
        item {
            TelemetryCard(title = "Gateway Subsystems", icon = Icons.Rounded.Devices) {
                SubsystemLinkRow("SIM Manager", "Inspect SIM 1/2 slots, carrier, signal & roaming") {
                    onNavigateTo("sim_manager")
                }
                SubsystemLinkRow("Audio Bridge Diagnostics", "Inspect Android VOICE_CALL privilege & hardware routes") {
                    onNavigateTo("audio_bridge")
                }
                SubsystemLinkRow("Sanitized Gateway Logs", "${state.logs.size} sanitized entries (zero secrets)") {
                    onNavigateTo("logs")
                }
                SubsystemLinkRow("Gateway Settings & Permissions", "Server URL, auto-start, permissions & logout") {
                    onNavigateTo("settings")
                }
            }
        }
    }
}

@Composable
private fun MetricTile(
    icon: ImageVector,
    title: String,
    primaryValue: String,
    secondaryValue: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Surface(
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.surface,
        tonalElevation = 1.dp,
        border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = modifier.clickable(onClick = onClick)
    ) {
        Column(modifier = Modifier.padding(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(Modifier.width(6.dp))
                Text(
                    text = title,
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            Spacer(Modifier.height(8.dp))
            Text(
                text = primaryValue,
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 1
            )
            Spacer(Modifier.height(2.dp))
            Text(
                text = secondaryValue,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 2
            )
        }
    }
}

@Composable
private fun SubsystemLinkRow(title: String, subtitle: String, onClick: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .clickable(onClick = onClick)
            .padding(vertical = 10.dp, horizontal = 4.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurface)
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Icon(
            imageVector = Icons.Rounded.ChevronRight,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

@Composable
fun SimManagerScreen(
    state: GatewayUiState,
    onRefresh: () -> Unit,
    onSelectPreferredSim: (Int) -> Unit
) {
    val permLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { onRefresh() }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .testTag("sim_manager_screen"),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item {
            TelemetryCard(
                title = "Cellular & Multi-SIM Overview",
                icon = Icons.Rounded.CellTower,
                trailing = {
                    StatusPill(
                        label = "${state.sim.simCount} Active",
                        tone = if (state.sim.simCount > 0) StatusTone.POSITIVE else StatusTone.WARNING
                    )
                }
            ) {
                KeyValueRow("READ_PHONE_STATE", if (state.sim.permissionGranted) "Granted" else "Not Granted")
                KeyValueRow("Default Voice Sub ID", state.sim.defaultVoiceSubscriptionId.toString(), monoValue = true)
                KeyValueRow("Primary SIM State", state.sim.primarySimState)
                KeyValueRow("Primary Network", state.sim.activeNetworkType)
                Spacer(Modifier.height(10.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (!state.sim.permissionGranted) {
                        Button(
                            onClick = {
                                permLauncher.launch(
                                    arrayOf(
                                        Manifest.permission.READ_PHONE_STATE,
                                        Manifest.permission.READ_PHONE_NUMBERS
                                    )
                                )
                            },
                            modifier = Modifier.testTag("grant_sim_permission_button")
                        ) {
                            Text("Grant Phone State Permission")
                        }
                    }
                    OutlinedButton(
                        onClick = onRefresh,
                        modifier = Modifier.testTag("refresh_sim_button")
                    ) {
                        Icon(Icons.Rounded.Refresh, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Refresh SIMs")
                    }
                }
            }
        }

        if (!state.sim.permissionGranted) {
            item {
                NoticeCallout(
                    title = "Telephony Permission Required",
                    body = "Android requires READ_PHONE_STATE to enumerate SIM 1/SIM 2 subscriptions, carrier names, mobile network types, and roaming state.",
                    tone = StatusTone.WARNING
                )
            }
        } else if (state.sim.sims.isEmpty()) {
            item {
                NoticeCallout(
                    title = "No Active SIM Detected",
                    body = "SubscriptionManager returned zero active SIM cards. Insert a SIM card or unlock SIM PIN to inspect slot details.",
                    tone = StatusTone.WARNING
                )
            }
        } else {
            items(state.sim.sims, key = { it.subscriptionId }) { sim ->
                val isSelected = state.selectedSimSlot == sim.slotIndex
                TelemetryCard(
                    title = "SIM ${sim.slotIndex + 1} • ${sim.displayName}",
                    icon = Icons.Rounded.SimCard,
                    trailing = {
                        StatusPill(
                            label = if (sim.isActiveVoiceDefault) "OS Default" else sim.simStateLabel,
                            tone = if (sim.simStateLabel == "Ready") StatusTone.POSITIVE else StatusTone.WARNING
                        )
                    }
                ) {
                    KeyValueRow("Carrier", sim.carrierName)
                    KeyValueRow("SIM State", sim.simStateLabel)
                    KeyValueRow("Subscription ID", sim.subscriptionId.toString(), monoValue = true)
                    KeyValueRow("Network Type", sim.networkTypeLabel)
                    KeyValueRow("Roaming", if (sim.isRoaming) "Roaming" else "Home Network")
                    KeyValueRow(
                        "Signal Strength",
                        when {
                            sim.signalDbm != null && sim.signalLevel != null -> "${sim.signalDbm} dBm (Level ${sim.signalLevel}/4)"
                            sim.signalLevel != null -> "Level ${sim.signalLevel}/4"
                            else -> "Unavailable on current API / permissions"
                        }
                    )
                    Spacer(Modifier.height(10.dp))
                    FilledTonalButton(
                        onClick = { onSelectPreferredSim(sim.slotIndex) },
                        enabled = !isSelected,
                        modifier = Modifier.testTag("select_sim_${sim.slotIndex}_button")
                    ) {
                        Text(if (isSelected) "Selected for Outgoing Dialer" else "Use SIM ${sim.slotIndex + 1} for Dialing")
                    }
                }
            }
        }
    }
}
