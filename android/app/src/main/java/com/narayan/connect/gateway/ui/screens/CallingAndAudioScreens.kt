package com.narayan.connect.gateway.ui.screens

import android.Manifest
import android.content.Intent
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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Backspace
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.rounded.Call
import androidx.compose.material.icons.rounded.CallEnd
import androidx.compose.material.icons.rounded.GraphicEq
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.MicOff
import androidx.compose.material.icons.rounded.PhoneInTalk
import androidx.compose.material.icons.rounded.Security
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.R
import com.example.ui.theme.JetBrainsMonoFamily
import com.narayan.connect.gateway.audio.AudioBridgeStatus
import com.narayan.connect.gateway.telephony.GatewayCallState
import com.narayan.connect.gateway.ui.GatewayUiState
import com.narayan.connect.gateway.ui.components.KeyValueRow
import com.narayan.connect.gateway.ui.components.NoticeCallout
import com.narayan.connect.gateway.ui.components.StatusPill
import com.narayan.connect.gateway.ui.components.StatusTone
import com.narayan.connect.gateway.ui.components.TelemetryCard

@Composable
fun CallingScreen(
    state: GatewayUiState,
    onDigitPress: (String) -> Unit,
    onBackspace: () -> Unit,
    onNumberChange: (String) -> Unit,
    onSelectSim: (Int) -> Unit,
    onPlaceNativeCall: () -> Unit,
    onTestRemoteDial501: () -> Unit,
    onAnswer: () -> Unit,
    onReject: () -> Unit,
    onEndCall: () -> Unit,
    onToggleMute: () -> Unit,
    onToggleSpeaker: () -> Unit,
    onRequestDefaultDialer: () -> Intent?,
    onPermissionsChanged: () -> Unit
) {
    val callPermLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { onPermissionsChanged() }

    val roleLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { onPermissionsChanged() }

    val activeCall = state.activeCall
    val controls = activeCall.controls

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .testTag("calling_screen"),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        // Backend Remote Calling Status (Truthful HTTP 501 notice)
        item {
            val remoteSupported = state.runtime.backendCallingStatus?.remoteCommandsSupported == true
            NoticeCallout(
                title = if (remoteSupported) "Remote Backend Calling Active" else "Backend Remote Calling Not Implemented (v1.0.0)",
                body = state.runtime.backendCallingStatus?.statusText
                    ?: "narayan-connect-backend v1.0.0 returns HTTP 501 for /calling/dial, /answer, /reject, and /hangup. Use the native dial pad below for local cellular calls; verified call states still sync via POST /calling/gateway-events.",
                tone = if (remoteSupported) StatusTone.POSITIVE else StatusTone.WARNING
            )
        }

        // Telecom Integration Role Banner
        item {
            TelemetryCard(
                title = "Native Telecom Integration",
                icon = Icons.Rounded.PhoneInTalk,
                trailing = {
                    StatusPill(
                        label = activeCall.state.label,
                        tone = if (activeCall.isLiveCall) StatusTone.POSITIVE else StatusTone.NEUTRAL
                    )
                }
            ) {
                KeyValueRow("Control Mode", controls.controlModeLabel)
                KeyValueRow("Default Dialer Role", if (state.permissions?.isDefaultDialer == true) "Held (InCallService active)" else "Not Default Dialer")
                if (activeCall.isLiveCall) {
                    KeyValueRow("Direction", activeCall.direction.name)
                    KeyValueRow("Party (Masked)", activeCall.maskedRemoteParty, monoValue = true)
                    KeyValueRow("Session ID", activeCall.gatewayCallId, monoValue = true)
                }

                Spacer(Modifier.height(10.dp))

                // Render ONLY controls genuinely supported in current call & role state
                if (activeCall.isLiveCall) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        if (controls.canAnswer) {
                            Button(
                                onClick = onAnswer,
                                colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.secondary),
                                modifier = Modifier
                                    .weight(1f)
                                    .testTag("call_answer_button")
                            ) {
                                Icon(Icons.Rounded.Call, contentDescription = stringResource(R.string.cd_answer_call))
                                Spacer(Modifier.width(6.dp))
                                Text("Answer")
                            }
                        }
                        if (controls.canReject) {
                            Button(
                                onClick = onReject,
                                colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                                modifier = Modifier
                                    .weight(1f)
                                    .testTag("call_reject_button")
                            ) {
                                Icon(Icons.Rounded.CallEnd, contentDescription = stringResource(R.string.cd_reject_call))
                                Spacer(Modifier.width(6.dp))
                                Text("Reject")
                            }
                        }
                        if (controls.canDisconnect && !controls.canReject) {
                            Button(
                                onClick = onEndCall,
                                colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                                modifier = Modifier
                                    .weight(1f)
                                    .testTag("call_end_button")
                            ) {
                                Icon(Icons.Rounded.CallEnd, contentDescription = stringResource(R.string.cd_end_call))
                                Spacer(Modifier.width(6.dp))
                                Text("End Call")
                            }
                        }
                    }

                    if (controls.canMute || controls.canSpeaker) {
                        Spacer(Modifier.height(8.dp))
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            if (controls.canMute) {
                                FilledTonalButton(
                                    onClick = onToggleMute,
                                    modifier = Modifier
                                        .weight(1f)
                                        .testTag("call_mute_button")
                                ) {
                                    Icon(
                                        if (activeCall.isMuted) Icons.Rounded.MicOff else Icons.Rounded.Mic,
                                        contentDescription = stringResource(R.string.cd_toggle_mute)
                                    )
                                    Spacer(Modifier.width(6.dp))
                                    Text(if (activeCall.isMuted) "Unmute" else "Mute")
                                }
                            }
                            if (controls.canSpeaker) {
                                FilledTonalButton(
                                    onClick = onToggleSpeaker,
                                    modifier = Modifier
                                        .weight(1f)
                                        .testTag("call_speaker_button")
                                ) {
                                    Icon(
                                        Icons.AutoMirrored.Rounded.VolumeUp,
                                        contentDescription = stringResource(R.string.cd_toggle_speaker)
                                    )
                                    Spacer(Modifier.width(6.dp))
                                    Text(if (activeCall.isSpeakerOn) "Earpiece" else "Speaker")
                                }
                            }
                        }
                    }
                }

                if (state.permissions?.isDefaultDialer != true) {
                    Spacer(Modifier.height(8.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            onClick = {
                                onRequestDefaultDialer()?.let { roleLauncher.launch(it) }
                            },
                            modifier = Modifier.testTag("request_default_dialer_button")
                        ) {
                            Text("Enable Full Controls (Default Dialer)")
                        }
                        if (state.permissions?.callPhone != true || state.permissions.answerPhoneCalls != true) {
                            FilledTonalButton(
                                onClick = {
                                    callPermLauncher.launch(
                                        arrayOf(
                                            Manifest.permission.CALL_PHONE,
                                            Manifest.permission.ANSWER_PHONE_CALLS,
                                            Manifest.permission.READ_PHONE_STATE
                                        )
                                    )
                                },
                                modifier = Modifier.testTag("grant_call_permissions_button")
                            ) {
                                Text("Call Perms")
                            }
                        }
                    }
                }
            }
        }

        // Native Outgoing Dial Pad
        item {
            TelemetryCard(title = "Native Cellular Dial Pad", icon = Icons.Rounded.Call) {
                if (state.sim.sims.size > 1) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        modifier = Modifier.padding(bottom = 10.dp)
                    ) {
                        state.sim.sims.forEach { sim ->
                            FilterChip(
                                selected = state.selectedSimSlot == sim.slotIndex,
                                onClick = { onSelectSim(sim.slotIndex) },
                                label = { Text("SIM ${sim.slotIndex + 1}: ${sim.carrierName}") }
                            )
                        }
                    }
                }

                OutlinedTextField(
                    value = state.dialNumberInput,
                    onValueChange = onNumberChange,
                    label = { Text("Phone Number") },
                    singleLine = true,
                    textStyle = MaterialTheme.typography.titleLarge.copy(fontFamily = JetBrainsMonoFamily),
                    trailingIcon = {
                        IconButton(
                            onClick = onBackspace,
                            modifier = Modifier.testTag("dial_backspace_button")
                        ) {
                            Icon(
                                Icons.AutoMirrored.Rounded.Backspace,
                                contentDescription = stringResource(R.string.cd_backspace)
                            )
                        }
                    },
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("dial_number_input")
                )

                Spacer(Modifier.height(12.dp))

                val dialRows = listOf(
                    listOf("1", "2", "3"),
                    listOf("4", "5", "6"),
                    listOf("7", "8", "9"),
                    listOf("*", "0", "#")
                )
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    dialRows.forEach { rowDigits ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            rowDigits.forEach { d ->
                                Surface(
                                    onClick = { onDigitPress(d) },
                                    shape = RoundedCornerShape(12.dp),
                                    color = MaterialTheme.colorScheme.surfaceVariant,
                                    modifier = Modifier
                                        .weight(1f)
                                        .height(52.dp)
                                        .testTag("dial_key_$d")
                                ) {
                                    Column(
                                        horizontalAlignment = Alignment.CenterHorizontally,
                                        verticalArrangement = Arrangement.Center
                                    ) {
                                        Text(
                                            text = d,
                                            style = MaterialTheme.typography.titleLarge,
                                            fontFamily = JetBrainsMonoFamily,
                                            fontWeight = FontWeight.Bold
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                Spacer(Modifier.height(14.dp))

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Button(
                        onClick = onPlaceNativeCall,
                        enabled = state.dialNumberInput.isNotBlank(),
                        modifier = Modifier
                            .weight(1f)
                            .height(50.dp)
                            .testTag("place_native_call_button")
                    ) {
                        Icon(Icons.Rounded.Call, contentDescription = stringResource(R.string.cd_place_call))
                        Spacer(Modifier.width(8.dp))
                        Text("Place Native Call")
                    }

                    OutlinedButton(
                        onClick = onTestRemoteDial501,
                        enabled = state.session != null,
                        modifier = Modifier
                            .height(50.dp)
                            .testTag("probe_remote_dial_button")
                    ) {
                        Text("Test /dial")
                    }
                }
            }
        }

        // Synced Backend Call History
        item {
            TelemetryCard(title = "Backend Call History", icon = Icons.Rounded.History) {
                if (state.runtime.callHistory.isEmpty()) {
                    Text(
                        text = "No call history records synced from /api/v1/calling/history yet.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                } else {
                    state.runtime.callHistory.take(10).forEach { item ->
                        KeyValueRow(
                            label = "${item.direction.uppercase()} • ${item.state}",
                            value = "${item.numberMasked} (${item.timestamp.take(19)})",
                            monoValue = true
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun AudioBridgeScreen(
    state: GatewayUiState,
    onRunDiagnostic: () -> Unit,
    onRefreshCapabilities: () -> Unit
) {
    val micPermLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { onRefreshCapabilities() }

    val report = state.audioReport
    val status = report?.status ?: AudioBridgeStatus.UNSUPPORTED
    val tone = when (status) {
        AudioBridgeStatus.SUPPORTED -> StatusTone.POSITIVE
        AudioBridgeStatus.TESTING_REQUIRED -> StatusTone.INFO
        AudioBridgeStatus.PERMISSION_REQUIRED -> StatusTone.WARNING
        else -> StatusTone.NEGATIVE
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .testTag("audio_bridge_screen"),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item {
            TelemetryCard(
                title = "Two-Way Cellular Audio Bridge",
                icon = Icons.Rounded.GraphicEq,
                trailing = { StatusPill(label = status.apiValue, tone = tone) }
            ) {
                Text(
                    text = report?.detailedExplanation ?: "Inspecting device audio capabilities...",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Spacer(Modifier.height(10.dp))
                KeyValueRow("Active Provider", state.audioProvider?.displayName ?: "Unsupported")
                KeyValueRow("Device", "${report?.manufacturer} ${report?.model}")
                KeyValueRow("Android Build", report?.androidVersionLabel ?: state.androidVersionLabel)
                KeyValueRow("RECORD_AUDIO", if (report?.recordAudioGranted == true) "Granted" else "Denied")
                KeyValueRow("CAPTURE_AUDIO_OUTPUT (Privileged)", if (report?.captureAudioOutputGranted == true) "Granted (System)" else "Denied (Public App)")
                KeyValueRow("Microphone Hardware", if (report?.microphoneAvailable == true) "Available" else "Not Detected")
                KeyValueRow("Speaker Hardware", if (report?.speakerAvailable == true) "Available" else "Not Detected")
                KeyValueRow("External USB Audio", if (report?.externalUsbAudioDetected == true) "Detected" else "Not Attached")
                KeyValueRow("Audio Mode", report?.activeAudioModeLabel ?: "Unknown", monoValue = true)
                KeyValueRow("Active Audio Route", report?.currentRouteSummary ?: "System Default")
            }
        }

        item {
            NoticeCallout(
                title = "Hardware & Architecture Reality",
                body = report?.hardwareRequirementNote
                    ?: "Standard Android apps cannot capture cellular VOICE_CALL PCM audio without system/privileged access or external audio routing hardware.",
                tone = StatusTone.WARNING
            )
        }

        item {
            TelemetryCard(title = "Audio Sources & Privilege Matrix", icon = Icons.Rounded.Security) {
                report?.availableSourcesReport?.forEach { line ->
                    Text(
                        text = "• $line",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(vertical = 3.dp)
                    )
                }
            }
        }

        item {
            TelemetryCard(title = "Local Audio Hardware Diagnostic", icon = Icons.Rounded.Mic) {
                Text(
                    text = "Runs a short 16kHz local microphone probe in memory only. Audio is never saved or uploaded, and this test does NOT verify cellular VOICE_CALL capture.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Spacer(Modifier.height(10.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (report?.recordAudioGranted != true) {
                        Button(
                            onClick = { micPermLauncher.launch(Manifest.permission.RECORD_AUDIO) },
                            modifier = Modifier.testTag("grant_mic_permission_button")
                        ) {
                            Text("Grant Microphone")
                        }
                    } else {
                        Button(
                            onClick = onRunDiagnostic,
                            enabled = !state.isRunningAudioProbe,
                            modifier = Modifier.testTag("run_audio_diagnostic_button")
                        ) {
                            if (state.isRunningAudioProbe) {
                                CircularProgressIndicator(
                                    modifier = Modifier.size(16.dp),
                                    strokeWidth = 2.dp,
                                    color = MaterialTheme.colorScheme.onPrimary
                                )
                                Spacer(Modifier.width(8.dp))
                                Text("Probing...")
                            } else {
                                Text("Run Local Mic Probe")
                            }
                        }
                    }
                    OutlinedButton(
                        onClick = onRefreshCapabilities,
                        modifier = Modifier.testTag("refresh_audio_capabilities_button")
                    ) {
                        Text("Re-Inspect")
                    }
                }

                state.audioDiagnostic?.let { diag ->
                    Spacer(Modifier.height(12.dp))
                    LinearProgressIndicator(
                        progress = { diag.peakRmsNormalized },
                        modifier = Modifier.fillMaxWidth()
                    )
                    Spacer(Modifier.height(6.dp))
                    Text(
                        text = diag.summary,
                        style = MaterialTheme.typography.bodySmall,
                        color = if (diag.success) MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.error
                    )
                    Text(
                        text = diag.disclaimer,
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        }

        if (report != null && (report.inputDevices.isNotEmpty() || report.outputDevices.isNotEmpty())) {
            item {
                TelemetryCard(title = "Detected Audio Endpoints (${report.inputDevices.size} In / ${report.outputDevices.size} Out)") {
                    report.outputDevices.take(6).forEach { dev ->
                        KeyValueRow("OUT • ${dev.typeLabel}", dev.productName)
                    }
                    report.inputDevices.take(6).forEach { dev ->
                        KeyValueRow("IN • ${dev.typeLabel}", dev.productName)
                    }
                }
            }
        }
    }
}
