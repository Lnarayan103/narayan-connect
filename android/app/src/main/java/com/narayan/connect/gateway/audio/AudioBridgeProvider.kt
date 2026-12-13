package com.narayan.connect.gateway.audio

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import com.narayan.connect.gateway.core.GatewayError
import com.narayan.connect.gateway.core.GatewayLogger
import kotlin.math.sqrt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

data class AudioDiagnosticResult(
    val success: Boolean,
    val summary: String,
    val peakRmsNormalized: Float = 0f,
    val disclaimer: String = "Local microphone hardware check only — does NOT capture or stream cellular call audio."
)

/**
 * Clean abstraction for two-way cellular call audio bridging.
 * Implementations never fake PCM streams or silently record cellular audio.
 */
interface AudioBridgeProvider {
    val providerId: String
    val displayName: String
    val status: AudioBridgeStatus
    val reason: String

    suspend fun startBridgeSession(callId: String, explicitUserConsent: Boolean): Result<Unit>
    suspend fun stopBridgeSession()
}

class PrivilegedAudioBridgeProvider(
    override val status: AudioBridgeStatus,
    override val reason: String
) : AudioBridgeProvider {
    override val providerId: String = "privileged_native"
    override val displayName: String = "Native Privileged Audio Provider"

    override suspend fun startBridgeSession(callId: String, explicitUserConsent: Boolean): Result<Unit> {
        if (!explicitUserConsent) {
            return Result.failure(IllegalStateException("Explicit user consent is required before accessing call audio."))
        }
        return Result.failure(
            UnsupportedOperationException(
                "Privileged VOICE_CALL transport requires Windows backend v2.0 WebRTC/PCM bridge endpoint and physical-device verification."
            )
        )
    }

    override suspend fun stopBridgeSession() = Unit
}

class OemAudioBridgeProvider : AudioBridgeProvider {
    override val providerId: String = "oem_specific"
    override val displayName: String = "OEM-Specific Audio Provider"
    override val status: AudioBridgeStatus = AudioBridgeStatus.UNSUPPORTED
    override val reason: String = "No verified public OEM cellular audio capture API exists for this device."

    override suspend fun startBridgeSession(callId: String, explicitUserConsent: Boolean): Result<Unit> {
        return Result.failure(UnsupportedOperationException(reason))
    }

    override suspend fun stopBridgeSession() = Unit
}

class ExternalHardwareAudioBridgeProvider(
    override val status: AudioBridgeStatus,
    override val reason: String
) : AudioBridgeProvider {
    override val providerId: String = "external_usb_hardware"
    override val displayName: String = "External USB Audio Hardware Provider"

    override suspend fun startBridgeSession(callId: String, explicitUserConsent: Boolean): Result<Unit> {
        if (!explicitUserConsent) {
            return Result.failure(IllegalStateException("Explicit user consent is required."))
        }
        return Result.failure(
            UnsupportedOperationException(
                "External hardware detected. Complete physical call-routing test and enable backend v2.0 audio transport."
            )
        )
    }

    override suspend fun stopBridgeSession() = Unit
}

class UnsupportedAudioBridgeProvider(
    override val status: AudioBridgeStatus = AudioBridgeStatus.PRIVILEGED_ACCESS_REQUIRED,
    override val reason: String
) : AudioBridgeProvider {
    override val providerId: String = "unsupported"
    override val displayName: String = "Unsupported Audio Bridge Provider"

    override suspend fun startBridgeSession(callId: String, explicitUserConsent: Boolean): Result<Unit> {
        return Result.failure(IllegalStateException(GatewayError.AudioBridgeUnsupported(reason).userMessage))
    }

    override suspend fun stopBridgeSession() = Unit
}

object AudioBridgeProviderFactory {
    fun selectProvider(report: AudioBridgeCapabilityReport): AudioBridgeProvider = when (report.providerName) {
        "PrivilegedAudioBridgeProvider" -> PrivilegedAudioBridgeProvider(report.status, report.detailedExplanation)
        "ExternalHardwareAudioBridgeProvider" -> ExternalHardwareAudioBridgeProvider(report.status, report.detailedExplanation)
        else -> UnsupportedAudioBridgeProvider(report.status, report.detailedExplanation)
    }
}

/**
 * Runs a brief, explicit, user-triggered local microphone hardware check using
 * MediaRecorder.AudioSource.MIC. Buffers are discarded immediately in memory;
 * no audio is persisted or uploaded.
 */
class AudioDiagnosticRunner(
    private val logger: GatewayLogger
) {
    @SuppressLint("MissingPermission")
    suspend fun runLocalMicHardwareProbe(recordAudioGranted: Boolean): AudioDiagnosticResult =
        withContext(Dispatchers.IO) {
            if (!recordAudioGranted) {
                return@withContext AudioDiagnosticResult(
                    success = false,
                    summary = "RECORD_AUDIO permission is required to run the local microphone probe."
                )
            }
            val sampleRate = 16_000
            val minBuf = AudioRecord.getMinBufferSize(
                sampleRate,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT
            )
            if (minBuf <= 0) {
                return@withContext AudioDiagnosticResult(
                    success = false,
                    summary = "AudioRecord reported unsupported 16kHz PCM buffer configuration."
                )
            }

            var recorder: AudioRecord? = null
            try {
                recorder = AudioRecord(
                    MediaRecorder.AudioSource.MIC,
                    sampleRate,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    minBuf * 2
                )
                if (recorder.state != AudioRecord.STATE_INITIALIZED) {
                    return@withContext AudioDiagnosticResult(
                        success = false,
                        summary = "Local microphone failed to initialize (possibly busy in another app)."
                    )
                }
                recorder.startRecording()
                val buffer = ShortArray(minBuf / 2)
                var maxRms = 0.0
                repeat(8) {
                    val read = recorder.read(buffer, 0, buffer.size)
                    if (read > 0) {
                        var sumSq = 0.0
                        for (i in 0 until read) {
                            val s = buffer[i].toDouble()
                            sumSq += s * s
                        }
                        val rms = sqrt(sumSq / read) / Short.MAX_VALUE
                        if (rms > maxRms) maxRms = rms
                    }
                }
                val normalized = (maxRms * 4.0).toFloat().coerceIn(0f, 1f)
                logger.i("AudioDiag", "Local mic probe completed (peak=${"%.2f".format(normalized)}). No audio stored.")
                AudioDiagnosticResult(
                    success = true,
                    summary = "Local microphone hardware verified (16kHz PCM, signal level ${(normalized * 100).toInt()}%). Cellular VOICE_CALL capture remains subject to OS privilege status above.",
                    peakRmsNormalized = normalized
                )
            } catch (t: Throwable) {
                logger.w("AudioDiag", "Local mic probe failed: ${t.javaClass.simpleName}")
                AudioDiagnosticResult(
                    success = false,
                    summary = "Microphone probe failed: ${t.message ?: t.javaClass.simpleName}"
                )
            } finally {
                runCatching {
                    recorder?.stop()
                    recorder?.release()
                }
            }
        }
}
