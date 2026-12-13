package com.narayan.connect.gateway.telephony

import android.os.Build
import android.telecom.Call
import android.telecom.CallAudioState
import android.telecom.DisconnectCause
import android.telecom.InCallService
import android.telecom.VideoProfile
import com.narayan.connect.gateway.core.LogSanitizer
import com.narayan.connect.gateway.core.NarayanGatewayApplication
import java.lang.ref.WeakReference
import java.util.UUID

/**
 * Native Android Telecom InCallService.
 * Active ONLY when the user explicitly grants the Default Dialer role via RoleManager.ROLE_DIALER.
 * Provides authentic call answer, reject, disconnect, mute, and speaker routing without
 * using Accessibility Services or bypassing Android's Telecom security model.
 */
class GatewayInCallService : InCallService() {

    private var activeCall: Call? = null
    private var activeGatewayCallId: String = ""
    private var lastMappedState: GatewayCallState = GatewayCallState.IDLE

    private val callCallback = object : Call.Callback() {
        override fun onStateChanged(call: Call, state: Int) {
            handleTelecomStateChange(call, state)
        }
    }

    override fun onCreate() {
        super.onCreate()
        activeInstance = WeakReference(this)
        controller()?.onInCallServiceBoundChanged(true)
    }

    override fun onDestroy() {
        activeCall?.unregisterCallback(callCallback)
        activeCall = null
        activeInstance = null
        controller()?.onInCallServiceBoundChanged(false)
        super.onDestroy()
    }

    override fun onCallAdded(call: Call) {
        super.onCallAdded(call)
        activeCall?.unregisterCallback(callCallback)
        activeCall = call
        activeGatewayCallId = controller()?.consumeRemoteCallId() ?: "call-${UUID.randomUUID()}"
        lastMappedState = GatewayCallState.IDLE
        call.registerCallback(callCallback)
        handleTelecomStateChange(call, call.details.state)
    }

    override fun onCallRemoved(call: Call) {
        super.onCallRemoved(call)
        call.unregisterCallback(callCallback)
        if (activeCall == call) {
            activeCall = null
            controller()?.onInCallSessionEnded(activeGatewayCallId)
            activeGatewayCallId = ""
            lastMappedState = GatewayCallState.IDLE
        }
    }

    override fun onCallAudioStateChanged(audioState: CallAudioState) {
        super.onCallAudioStateChanged(audioState)
        val isSpeaker = audioState.route == CallAudioState.ROUTE_SPEAKER
        controller()?.onAudioRouteChanged(isMuted = audioState.isMuted, isSpeakerOn = isSpeaker)
    }

    fun answerActiveCall(): Boolean {
        val call = activeCall ?: return false
        return runCatching {
            call.answer(VideoProfile.STATE_AUDIO_ONLY)
            true
        }.getOrDefault(false)
    }

    fun rejectActiveCall(): Boolean {
        val call = activeCall ?: return false
        return runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                call.reject(Call.REJECT_REASON_DECLINED)
            } else {
                @Suppress("DEPRECATION")
                call.reject(false, null)
            }
            true
        }.getOrDefault(false)
    }

    fun disconnectActiveCall(): Boolean {
        val call = activeCall ?: return false
        return runCatching {
            call.disconnect()
            true
        }.getOrDefault(false)
    }

    fun setCallMuted(muted: Boolean): Boolean {
        return runCatching {
            setMuted(muted)
            true
        }.getOrDefault(false)
    }

    fun setSpeakerRouting(speakerOn: Boolean): Boolean {
        return runCatching {
            @Suppress("DEPRECATION")
            setAudioRoute(
                if (speakerOn) CallAudioState.ROUTE_SPEAKER else CallAudioState.ROUTE_EARPIECE
            )
            true
        }.getOrDefault(false)
    }

    private fun handleTelecomStateChange(call: Call, state: Int) {
        val rawNumber = call.details.handle?.schemeSpecificPart
        val masked = LogSanitizer.maskPhoneForDisplay(rawNumber)
        val direction = when {
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q &&
                call.details.callDirection == Call.Details.DIRECTION_INCOMING -> CallDirection.INCOMING
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q &&
                call.details.callDirection == Call.Details.DIRECTION_OUTGOING -> CallDirection.OUTGOING
            state == Call.STATE_RINGING -> CallDirection.INCOMING
            state == Call.STATE_DIALING || state == Call.STATE_CONNECTING -> CallDirection.OUTGOING
            else -> CallDirection.UNKNOWN
        }

        val disconnectCause = call.details.disconnectCause
        val mappedState = when (state) {
            Call.STATE_RINGING -> GatewayCallState.RINGING
            Call.STATE_DIALING, Call.STATE_CONNECTING -> GatewayCallState.DIALING
            Call.STATE_ACTIVE -> GatewayCallState.ACTIVE
            Call.STATE_HOLDING -> GatewayCallState.HOLDING
            Call.STATE_DISCONNECTED, Call.STATE_DISCONNECTING -> {
                when (disconnectCause?.code) {
                    DisconnectCause.REJECTED -> GatewayCallState.REJECTED
                    DisconnectCause.MISSED -> GatewayCallState.MISSED
                    DisconnectCause.ERROR, DisconnectCause.BUSY, DisconnectCause.RESTRICTED -> GatewayCallState.FAILED
                    else -> GatewayCallState.DISCONNECTED
                }
            }
            else -> GatewayCallState.IDLE
        }

        val previous = lastMappedState
        lastMappedState = mappedState

        val reason = disconnectCause?.let { cause ->
            when (cause.code) {
                DisconnectCause.REJECTED -> "CALL_REJECTED"
                DisconnectCause.MISSED -> "CALL_MISSED"
                DisconnectCause.BUSY -> "LINE_BUSY"
                DisconnectCause.ERROR -> "CALL_FAILED"
                DisconnectCause.LOCAL -> "LOCAL_HANGUP"
                DisconnectCause.REMOTE -> "REMOTE_HANGUP"
                else -> cause.label?.toString()
            }
        }

        controller()?.onInCallStateUpdate(
            gatewayCallId = activeGatewayCallId,
            previousState = previous,
            newState = mappedState,
            direction = direction,
            maskedNumber = masked,
            rawNumberForSync = rawNumber,
            reason = reason
        )
    }

    private fun controller(): NativeCallController? {
        return (application as? NarayanGatewayApplication)?.container?.callController
    }

    companion object {
        @Volatile
        private var activeInstance: WeakReference<GatewayInCallService>? = null

        fun current(): GatewayInCallService? = activeInstance?.get()
    }
}
