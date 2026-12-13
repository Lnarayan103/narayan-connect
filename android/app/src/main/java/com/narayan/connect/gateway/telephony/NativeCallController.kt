package com.narayan.connect.gateway.telephony

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.telecom.PhoneAccountHandle
import android.telecom.TelecomManager
import android.telephony.PhoneStateListener
import android.telephony.TelephonyCallback
import android.telephony.TelephonyManager
import androidx.annotation.RequiresApi
import com.narayan.connect.gateway.core.GatewayError
import com.narayan.connect.gateway.core.GatewayLogger
import com.narayan.connect.gateway.security.PermissionManager
import java.util.UUID
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

sealed class CallActionResult {
    data class Executed(val message: String) : CallActionResult()
    data class Failed(val error: GatewayError) : CallActionResult()
}

/**
 * Coordinates native cellular call monitoring, outgoing dial initiation, and supported
 * Telecom controls. Never places calls silently and never advertises unsupported controls.
 */
class NativeCallController(
    private val context: Context,
    private val permissionManager: PermissionManager,
    private val eventSynchronizer: CallEventSynchronizer,
    private val logger: GatewayLogger
) {
    private val telecomManager = context.getSystemService(TelecomManager::class.java)
    private val telephonyManager = context.getSystemService(TelephonyManager::class.java)
    private val audioManager = context.getSystemService(AudioManager::class.java)

    private val _activeCall = MutableStateFlow(ActiveCallSession())
    val activeCall: StateFlow<ActiveCallSession> = _activeCall.asStateFlow()

    private var monitoringStarted = false
    @Volatile private var nextRemoteCallId: String? = null
    private var api31CallStateCallback: Any? = null
    @Suppress("DEPRECATION")
    private var legacyPhoneStateListener: PhoneStateListener? = null
    private var fallbackCallSessionId: String = ""
    private var fallbackLastState: GatewayCallState = GatewayCallState.IDLE

    @Synchronized
    fun prepareRemoteCall(gatewayCallId: String) {
        nextRemoteCallId = gatewayCallId.takeIf { it.isNotBlank() }
    }

    @Synchronized
    fun consumeRemoteCallId(): String? {
        val value = nextRemoteCallId
        nextRemoteCallId = null
        return value
    }

    @Synchronized
    fun clearRemoteCallId(gatewayCallId: String) {
        if (nextRemoteCallId == gatewayCallId) nextRemoteCallId = null
    }

    fun refreshSupportedControls() {
        val current = _activeCall.value
        val bound = GatewayInCallService.current() != null
        _activeCall.value = current.copy(
            isInCallServiceBound = bound,
            controls = computeSupportedControls(bound, current.state)
        )
    }

    @SuppressLint("MissingPermission")
    fun startMonitoring() {
        if (monitoringStarted) return
        val perms = permissionManager.snapshot()
        if (!perms.readPhoneState) {
            logger.w("Telephony", "Cannot register call state listener without READ_PHONE_STATE.")
            return
        }
        val tm = telephonyManager ?: return

        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                registerApi31CallStateCallback(tm)
            } else {
                registerLegacyCallStateListener(tm)
            }
            monitoringStarted = true
            logger.i("Telephony", "Native cellular call-state monitoring started.")
        }.onFailure {
            logger.e("Telephony", "Failed to start call-state monitoring", it)
        }
        refreshSupportedControls()
    }

    fun stopMonitoring() {
        if (!monitoringStarted) return
        val tm = telephonyManager ?: return
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                (api31CallStateCallback as? TelephonyCallback)?.let { tm.unregisterTelephonyCallback(it) }
                api31CallStateCallback = null
            } else {
                @Suppress("DEPRECATION")
                legacyPhoneStateListener?.let { tm.listen(it, PhoneStateListener.LISTEN_NONE) }
                legacyPhoneStateListener = null
            }
        }
        monitoringStarted = false
    }

    @RequiresApi(Build.VERSION_CODES.S)
    private fun registerApi31CallStateCallback(tm: TelephonyManager) {
        val callback = object : TelephonyCallback(), TelephonyCallback.CallStateListener {
            override fun onCallStateChanged(state: Int) {
                handleTelephonyCallState(state)
            }
        }
        tm.registerTelephonyCallback(context.mainExecutor, callback)
        api31CallStateCallback = callback
    }

    @Suppress("DEPRECATION")
    private fun registerLegacyCallStateListener(tm: TelephonyManager) {
        val listener = object : PhoneStateListener() {
            @Deprecated("Deprecated in Java")
            override fun onCallStateChanged(state: Int, phoneNumber: String?) {
                handleTelephonyCallState(state)
            }
        }
        tm.listen(listener, PhoneStateListener.LISTEN_CALL_STATE)
        legacyPhoneStateListener = listener
    }

    private fun handleTelephonyCallState(telephonyState: Int) {
        // When GatewayInCallService is bound as Default Dialer, it supplies richer state details.
        if (GatewayInCallService.current() != null) return

        val next = when (telephonyState) {
            TelephonyManager.CALL_STATE_RINGING -> GatewayCallState.RINGING
            TelephonyManager.CALL_STATE_OFFHOOK -> GatewayCallState.ACTIVE
            else -> if (fallbackLastState != GatewayCallState.IDLE) GatewayCallState.DISCONNECTED else GatewayCallState.IDLE
        }

        val previous = fallbackLastState
        if (previous == GatewayCallState.IDLE && (next == GatewayCallState.RINGING || next == GatewayCallState.ACTIVE)) {
            fallbackCallSessionId = consumeRemoteCallId() ?: "telephony-${UUID.randomUUID()}"
        }
        fallbackLastState = if (next == GatewayCallState.DISCONNECTED) GatewayCallState.IDLE else next

        val sessionId = fallbackCallSessionId.ifBlank { "telephony-${UUID.randomUUID()}" }
        val direction = when {
            next == GatewayCallState.RINGING -> CallDirection.INCOMING
            previous == GatewayCallState.RINGING && next == GatewayCallState.ACTIVE -> CallDirection.INCOMING
            previous == GatewayCallState.IDLE && next == GatewayCallState.ACTIVE -> CallDirection.OUTGOING
            else -> _activeCall.value.direction
        }

        _activeCall.value = ActiveCallSession(
            gatewayCallId = if (next == GatewayCallState.IDLE) "" else sessionId,
            state = next,
            direction = direction,
            maskedRemoteParty = if (next == GatewayCallState.IDLE) "" else "Protected (Default Dialer not active)",
            isMuted = audioManager?.isMicrophoneMute == true,
            isSpeakerOn = isSpeakerCurrentlyOn(),
            startedAtMs = if (next == GatewayCallState.ACTIVE) System.currentTimeMillis() else _activeCall.value.startedAtMs,
            isInCallServiceBound = false,
            controls = computeSupportedControls(inCallServiceBound = false, state = next)
        )

        val backendEvent = CallStateTransitionMapper.toBackendEventName(previous, next)
        if (backendEvent != null) {
            eventSynchronizer.enqueueAndSync(
                event = backendEvent,
                gatewayCallId = sessionId,
                rawNumber = null,
                reason = null
            )
        }
        if (next == GatewayCallState.DISCONNECTED) {
            fallbackCallSessionId = ""
        }
    }

    internal fun onInCallServiceBoundChanged(bound: Boolean) {
        logger.i("Telecom", "GatewayInCallService bound=$bound")
        refreshSupportedControls()
    }

    internal fun onInCallStateUpdate(
        gatewayCallId: String,
        previousState: GatewayCallState,
        newState: GatewayCallState,
        direction: CallDirection,
        maskedNumber: String,
        rawNumberForSync: String?,
        reason: String?
    ) {
        _activeCall.value = ActiveCallSession(
            gatewayCallId = gatewayCallId,
            state = newState,
            direction = direction,
            maskedRemoteParty = maskedNumber,
            isMuted = _activeCall.value.isMuted,
            isSpeakerOn = _activeCall.value.isSpeakerOn,
            startedAtMs = if (newState == GatewayCallState.ACTIVE && _activeCall.value.startedAtMs == null) {
                System.currentTimeMillis()
            } else if (newState == GatewayCallState.IDLE) {
                null
            } else {
                _activeCall.value.startedAtMs
            },
            disconnectReason = reason,
            isInCallServiceBound = true,
            controls = computeSupportedControls(inCallServiceBound = true, state = newState)
        )

        val backendEvent = CallStateTransitionMapper.toBackendEventName(previousState, newState)
        if (backendEvent != null) {
            eventSynchronizer.enqueueAndSync(
                event = backendEvent,
                gatewayCallId = gatewayCallId,
                rawNumber = rawNumberForSync,
                reason = reason
            )
        }
    }

    internal fun onInCallSessionEnded(gatewayCallId: String) {
        if (_activeCall.value.gatewayCallId == gatewayCallId) {
            _activeCall.value = ActiveCallSession(
                isInCallServiceBound = GatewayInCallService.current() != null,
                controls = computeSupportedControls(GatewayInCallService.current() != null, GatewayCallState.IDLE)
            )
        }
    }

    internal fun onAudioRouteChanged(isMuted: Boolean, isSpeakerOn: Boolean) {
        _activeCall.value = _activeCall.value.copy(
            isMuted = isMuted,
            isSpeakerOn = isSpeakerOn
        )
    }

    /**
     * Initiates a native cellular call ONLY upon explicit user action.
     * Supports dual-SIM selection via PhoneAccountHandle when available.
     */
    @SuppressLint("MissingPermission")
    fun placeNativeOutgoingCall(rawNumber: String, selectedSlotIndex: Int?): CallActionResult {
        val cleaned = rawNumber.trim().filter { it.isDigit() || it in setOf('+', '*', '#') }
        if (cleaned.length < 2) {
            return CallActionResult.Failed(GatewayError.ValidationError("Enter a valid phone number."))
        }
        val uri = Uri.fromParts("tel", cleaned, null)
        val perms = permissionManager.snapshot()

        if (perms.callPhone && telecomManager != null) {
            val extras = Bundle()
            if (selectedSlotIndex != null && perms.readPhoneState) {
                val handles: List<PhoneAccountHandle> = runCatching {
                    telecomManager.callCapablePhoneAccounts
                }.getOrDefault(emptyList())
                handles.getOrNull(selectedSlotIndex)?.let { handle ->
                    extras.putParcelable(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, handle)
                }
            }
            return runCatching {
                telecomManager.placeCall(uri, extras)
                logger.i("Telephony", "Placed native outgoing call via TelecomManager (SIM index=${selectedSlotIndex ?: "default"}).")
                CallActionResult.Executed("Native outgoing call initiated via Android Telecom.")
            }.getOrElse {
                logger.e("Telephony", "TelecomManager.placeCall failed", it)
                CallActionResult.Failed(GatewayError.UnsupportedTelecom("Could not place call: ${it.message}"))
            }
        }

        // Safe fallback: open system dialer UI (never silently dials without CALL_PHONE)
        return runCatching {
            val intent = Intent(Intent.ACTION_DIAL, uri).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            CallActionResult.Executed("Opened system dialer (grant CALL_PHONE for direct TelecomManager initiation).")
        }.getOrElse {
            CallActionResult.Failed(GatewayError.PermissionDenied("CALL_PHONE"))
        }
    }

    @SuppressLint("MissingPermission")
    fun answerIncomingCall(): CallActionResult {
        GatewayInCallService.current()?.let { service ->
            if (service.answerActiveCall()) {
                return CallActionResult.Executed("Answered call via GatewayInCallService.")
            }
        }
        val perms = permissionManager.snapshot()
        if (perms.answerPhoneCalls && telecomManager != null) {
            return runCatching {
                @Suppress("DEPRECATION")
                telecomManager.acceptRingingCall()
                CallActionResult.Executed("Answered call via TelecomManager.")
            }.getOrElse {
                CallActionResult.Failed(GatewayError.UnsupportedTelecom("Failed to answer call: ${it.message}"))
            }
        }
        return CallActionResult.Failed(
            GatewayError.UnsupportedTelecom("Grant Default Dialer role or ANSWER_PHONE_CALLS to answer calls.")
        )
    }

    @SuppressLint("MissingPermission")
    fun rejectIncomingCall(): CallActionResult {
        GatewayInCallService.current()?.let { service ->
            if (service.rejectActiveCall()) {
                return CallActionResult.Executed("Rejected incoming call via GatewayInCallService.")
            }
        }
        return endActiveCall()
    }

    @SuppressLint("MissingPermission")
    fun endActiveCall(): CallActionResult {
        GatewayInCallService.current()?.let { service ->
            if (service.disconnectActiveCall()) {
                return CallActionResult.Executed("Disconnected call via GatewayInCallService.")
            }
        }
        val perms = permissionManager.snapshot()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && perms.answerPhoneCalls && telecomManager != null) {
            return runCatching {
                @Suppress("DEPRECATION")
                val ended = telecomManager.endCall()
                if (ended) CallActionResult.Executed("Ended call via TelecomManager.")
                else CallActionResult.Failed(GatewayError.UnsupportedTelecom("No active call could be disconnected."))
            }.getOrElse {
                CallActionResult.Failed(GatewayError.UnsupportedTelecom("End call failed: ${it.message}"))
            }
        }
        return CallActionResult.Failed(
            GatewayError.UnsupportedTelecom("Grant Default Dialer role or ANSWER_PHONE_CALLS to disconnect calls.")
        )
    }

    fun toggleMute(): CallActionResult {
        val nextMuted = !_activeCall.value.isMuted
        GatewayInCallService.current()?.let { service ->
            if (service.setCallMuted(nextMuted)) {
                _activeCall.value = _activeCall.value.copy(isMuted = nextMuted)
                return CallActionResult.Executed(if (nextMuted) "Microphone muted" else "Microphone unmuted")
            }
        }
        return CallActionResult.Failed(
            GatewayError.UnsupportedTelecom("Mute control requires Narayan Connect Gateway to be the active Default Dialer.")
        )
    }

    fun toggleSpeaker(): CallActionResult {
        val nextSpeaker = !_activeCall.value.isSpeakerOn
        GatewayInCallService.current()?.let { service ->
            if (service.setSpeakerRouting(nextSpeaker)) {
                _activeCall.value = _activeCall.value.copy(isSpeakerOn = nextSpeaker)
                return CallActionResult.Executed(if (nextSpeaker) "Speakerphone enabled" else "Earpiece routing enabled")
            }
        }
        return CallActionResult.Failed(
            GatewayError.UnsupportedTelecom("In-call speaker routing control requires the Default Dialer role.")
        )
    }

    private fun computeSupportedControls(
        inCallServiceBound: Boolean,
        state: GatewayCallState
    ): SupportedCallControls {
        val perms = permissionManager.snapshot()
        val isRinging = state == GatewayCallState.RINGING || state == GatewayCallState.INCOMING
        val isLive = state == GatewayCallState.ACTIVE || state == GatewayCallState.DIALING || state == GatewayCallState.HOLDING

        return when {
            inCallServiceBound -> SupportedCallControls(
                canAnswer = isRinging,
                canReject = isRinging,
                canDisconnect = isLive || isRinging,
                canMute = isLive,
                canSpeaker = isLive || isRinging,
                controlModeLabel = "Full Native Telecom (Default Dialer InCallService)"
            )
            perms.answerPhoneCalls -> SupportedCallControls(
                canAnswer = isRinging,
                canReject = isRinging,
                canDisconnect = isLive || isRinging,
                canMute = false,
                canSpeaker = false,
                controlModeLabel = "Limited Telecom (ANSWER_PHONE_CALLS — Answer/End only)"
            )
            else -> SupportedCallControls(
                canAnswer = false,
                canReject = false,
                canDisconnect = false,
                canMute = false,
                canSpeaker = false,
                controlModeLabel = "Read-Only Call State Monitor (Set Default Dialer for full controls)"
            )
        }
    }

    private fun isSpeakerCurrentlyOn(): Boolean {
        val am = audioManager ?: return false
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            am.communicationDevice?.type == android.media.AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
        } else {
            @Suppress("DEPRECATION")
            am.isSpeakerphoneOn
        }
    }
}
