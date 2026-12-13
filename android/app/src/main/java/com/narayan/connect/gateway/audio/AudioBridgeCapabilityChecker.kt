package com.narayan.connect.gateway.audio

import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import com.narayan.connect.gateway.security.PermissionManager

enum class AudioBridgeStatus(val apiValue: String, val label: String) {
    SUPPORTED("supported", "Supported"),
    UNSUPPORTED("unsupported", "Unsupported"),
    PERMISSION_REQUIRED("permission_required", "Permission Required"),
    PRIVILEGED_ACCESS_REQUIRED("privileged_access_required", "Privileged System Access Required"),
    HARDWARE_REQUIRED("hardware_required", "External Audio Hardware Required"),
    TESTING_REQUIRED("testing_required", "Hardware Attached — Physical Testing Required"),
    ERROR("error", "Inspection Error")
}

data class AudioDeviceSummary(
    val id: Int,
    val productName: String,
    val typeLabel: String,
    val isSource: Boolean,
    val isSink: Boolean
)

data class AudioBridgeCapabilityReport(
    val androidVersionLabel: String,
    val sdkInt: Int,
    val manufacturer: String,
    val model: String,
    val recordAudioGranted: Boolean,
    val captureAudioOutputGranted: Boolean,
    val isDefaultDialer: Boolean,
    val microphoneAvailable: Boolean,
    val speakerAvailable: Boolean,
    val externalUsbAudioDetected: Boolean,
    val activeAudioModeLabel: String,
    val currentRouteSummary: String,
    val inputDevices: List<AudioDeviceSummary>,
    val outputDevices: List<AudioDeviceSummary>,
    val availableSourcesReport: List<String>,
    val status: AudioBridgeStatus,
    val providerName: String,
    val detailedExplanation: String,
    val hardwareRequirementNote: String
)

/**
 * Inspects real Android OS audio devices, permissions, and privilege boundaries to
 * truthfully report whether bidirectional cellular call-audio bridging is possible.
 * Never fabricates support or fake PCM streams.
 */
class AudioBridgeCapabilityChecker(
    private val context: Context,
    private val permissionManager: PermissionManager
) {
    private val audioManager = context.getSystemService(AudioManager::class.java)

    fun inspect(): AudioBridgeCapabilityReport {
        val perms = permissionManager.snapshot()
        val manufacturer = Build.MANUFACTURER.orEmpty().ifBlank { "Unknown" }
        val model = Build.MODEL.orEmpty().ifBlank { "Unknown" }
        val sdkInt = Build.VERSION.SDK_INT
        val androidRelease = Build.VERSION.RELEASE.orEmpty().ifBlank { "API $sdkInt" }

        val allDevices = runCatching {
            audioManager?.getDevices(AudioManager.GET_DEVICES_ALL)?.toList().orEmpty()
        }.getOrDefault(emptyList())

        val inputDevices = allDevices.filter { it.isSource }.map { it.toSummary() }
        val outputDevices = allDevices.filter { it.isSink }.map { it.toSummary() }

        val micAvailable = inputDevices.any {
            it.typeLabel.contains("Mic", ignoreCase = true) ||
                it.typeLabel.contains("USB", ignoreCase = true) ||
                it.typeLabel.contains("Headset", ignoreCase = true)
        }
        val speakerAvailable = outputDevices.any {
            it.typeLabel.contains("Speaker", ignoreCase = true) ||
                it.typeLabel.contains("Earpiece", ignoreCase = true)
        }
        val externalUsbAudio = allDevices.any {
            it.type == AudioDeviceInfo.TYPE_USB_DEVICE ||
                it.type == AudioDeviceInfo.TYPE_USB_HEADSET ||
                it.type == AudioDeviceInfo.TYPE_USB_ACCESSORY
        }

        val modeLabel = when (audioManager?.mode) {
            AudioManager.MODE_IN_CALL -> "MODE_IN_CALL (Cellular)"
            AudioManager.MODE_IN_COMMUNICATION -> "MODE_IN_COMMUNICATION (VoIP)"
            AudioManager.MODE_RINGTONE -> "MODE_RINGTONE"
            AudioManager.MODE_CALL_SCREENING -> "MODE_CALL_SCREENING"
            else -> "MODE_NORMAL"
        }

        val routeSummary = buildRouteSummary(outputDevices)

        val sources = listOf(
            "MIC (Public API — local room audio only, NOT reliable bidirectional cellular PCM)",
            "VOICE_COMMUNICATION (Public API — VoIP mic, does NOT capture remote cellular downlink)",
            "VOICE_CALL (RESTRICTED — requires privileged android.permission.CAPTURE_AUDIO_OUTPUT: ${if (perms.hasPrivilegedCaptureAudioOutput) "GRANTED" else "DENIED"})",
            "VOICE_UPLINK / VOICE_DOWNLINK (RESTRICTED — system/privileged signature permission only)"
        )

        val evaluation = evaluateStatus(
            recordAudioGranted = perms.recordAudio,
            captureAudioOutputGranted = perms.hasPrivilegedCaptureAudioOutput,
            externalUsbAudioDetected = externalUsbAudio,
            manufacturer = manufacturer,
            model = model,
            sdkInt = sdkInt
        )

        return AudioBridgeCapabilityReport(
            androidVersionLabel = "Android $androidRelease (SDK $sdkInt)",
            sdkInt = sdkInt,
            manufacturer = manufacturer,
            model = model,
            recordAudioGranted = perms.recordAudio,
            captureAudioOutputGranted = perms.hasPrivilegedCaptureAudioOutput,
            isDefaultDialer = perms.isDefaultDialer,
            microphoneAvailable = micAvailable,
            speakerAvailable = speakerAvailable,
            externalUsbAudioDetected = externalUsbAudio,
            activeAudioModeLabel = modeLabel,
            currentRouteSummary = routeSummary,
            inputDevices = inputDevices,
            outputDevices = outputDevices,
            availableSourcesReport = sources,
            status = evaluation.status,
            providerName = evaluation.providerName,
            detailedExplanation = evaluation.explanation,
            hardwareRequirementNote = evaluation.hardwareNote
        )
    }

    data class Evaluation(
        val status: AudioBridgeStatus,
        val providerName: String,
        val explanation: String,
        val hardwareNote: String
    )

    companion object {
        fun evaluateStatus(
            recordAudioGranted: Boolean,
            captureAudioOutputGranted: Boolean,
            externalUsbAudioDetected: Boolean,
            manufacturer: String,
            model: String,
            sdkInt: Int
        ): Evaluation = evaluateCapabilityInternal(
            recordAudioGranted,
            captureAudioOutputGranted,
            externalUsbAudioDetected,
            manufacturer,
            model,
            sdkInt
        )

        private fun evaluateCapabilityInternal(
            recordAudioGranted: Boolean,
            captureAudioOutputGranted: Boolean,
            externalUsbAudioDetected: Boolean,
            manufacturer: String,
            model: String,
            sdkInt: Int
        ): Evaluation {
            if (captureAudioOutputGranted) {
                return if (recordAudioGranted) {
                    Evaluation(
                        status = AudioBridgeStatus.TESTING_REQUIRED,
                        providerName = "PrivilegedAudioBridgeProvider",
                        explanation = "Privileged CAPTURE_AUDIO_OUTPUT is granted on $manufacturer $model (API $sdkInt). Full bidirectional VOICE_CALL PCM routing still requires live cellular call verification on hardware.",
                        hardwareNote = "No external audio adapter required if privileged modem PCM route succeeds."
                    )
                } else {
                    Evaluation(
                        status = AudioBridgeStatus.PERMISSION_REQUIRED,
                        providerName = "PrivilegedAudioBridgeProvider",
                        explanation = "Privileged CAPTURE_AUDIO_OUTPUT is present, but runtime RECORD_AUDIO permission must be granted.",
                        hardwareNote = "Grant Microphone permission to initialize privileged audio inspection."
                    )
                }
            }

            if (externalUsbAudioDetected) {
                return if (recordAudioGranted) {
                    Evaluation(
                        status = AudioBridgeStatus.TESTING_REQUIRED,
                        providerName = "ExternalHardwareAudioBridgeProvider",
                        explanation = "External USB audio interface detected on $manufacturer $model (API $sdkInt). Public Android APIs still block internal VOICE_CALL capture, so bidirectional bridging requires routing call audio through the external USB audio interface wired to the Windows PC.",
                        hardwareNote = "Verify USB audio interface routing during a live call and confirm zero echo/loopback."
                    )
                } else {
                    Evaluation(
                        status = AudioBridgeStatus.PERMISSION_REQUIRED,
                        providerName = "ExternalHardwareAudioBridgeProvider",
                        explanation = "External USB audio device detected, but RECORD_AUDIO permission is required to access USB audio capture.",
                        hardwareNote = "Grant Microphone permission to test external USB audio hardware."
                    )
                }
            }

            return Evaluation(
                status = AudioBridgeStatus.PRIVILEGED_ACCESS_REQUIRED,
                providerName = "UnsupportedAudioBridgeProvider",
                explanation = "Android $sdkInt on $manufacturer $model blocks third-party apps (including the Default Dialer) from capturing or injecting cellular call audio (VOICE_CALL requires system-signed CAPTURE_AUDIO_OUTPUT). No OEM call-audio API is available.",
                hardwareNote = "Realistic alternatives: (1) External USB-C/TRRS audio bridge adapter between phone and Windows PC line-in/line-out, (2) Bluetooth HFP Hands-Free gateway on Windows PC, or (3) System-privileged / custom ROM build."
            )
        }
    }

    private fun buildRouteSummary(outputs: List<AudioDeviceSummary>): String {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val comm = runCatching { audioManager?.communicationDevice }.getOrNull()
            if (comm != null) {
                return "${deviceTypeLabel(comm.type)} (${comm.productName})"
            }
        }
        return outputs.firstOrNull()?.typeLabel ?: "System Default"
    }

    private fun AudioDeviceInfo.toSummary(): AudioDeviceSummary = AudioDeviceSummary(
        id = id,
        productName = productName?.toString()?.ifBlank { "System Device" } ?: "System Device",
        typeLabel = deviceTypeLabel(type),
        isSource = isSource,
        isSink = isSink
    )

    private fun deviceTypeLabel(type: Int): String = when (type) {
        AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> "Built-in Earpiece"
        AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> "Built-in Speaker"
        AudioDeviceInfo.TYPE_BUILTIN_MIC -> "Built-in Microphone"
        AudioDeviceInfo.TYPE_WIRED_HEADSET -> "Wired Headset"
        AudioDeviceInfo.TYPE_WIRED_HEADPHONES -> "Wired Headphones"
        AudioDeviceInfo.TYPE_BLUETOOTH_SCO -> "Bluetooth SCO (HFP)"
        AudioDeviceInfo.TYPE_BLUETOOTH_A2DP -> "Bluetooth A2DP"
        AudioDeviceInfo.TYPE_USB_DEVICE -> "USB Audio Device"
        AudioDeviceInfo.TYPE_USB_HEADSET -> "USB Headset"
        AudioDeviceInfo.TYPE_USB_ACCESSORY -> "USB Audio Accessory"
        AudioDeviceInfo.TYPE_TELEPHONY -> "Cellular Telephony Audio"
        AudioDeviceInfo.TYPE_BLE_HEADSET -> "Bluetooth LE Audio"
        else -> "Audio Device (#$type)"
    }
}
