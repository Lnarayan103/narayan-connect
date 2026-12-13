package com.narayan.connect.gateway.telephony

enum class GatewayCallState(val label: String) {
    IDLE("Idle"),
    INCOMING("Incoming"),
    RINGING("Ringing"),
    DIALING("Dialing"),
    ACTIVE("Active"),
    HOLDING("On Hold"),
    REJECTED("Rejected"),
    DISCONNECTED("Disconnected"),
    MISSED("Missed"),
    FAILED("Failed")
}

enum class CallDirection {
    INCOMING,
    OUTGOING,
    UNKNOWN
}

data class SupportedCallControls(
    val canAnswer: Boolean,
    val canReject: Boolean,
    val canDisconnect: Boolean,
    val canMute: Boolean,
    val canSpeaker: Boolean,
    val controlModeLabel: String
)

data class ActiveCallSession(
    val gatewayCallId: String = "",
    val state: GatewayCallState = GatewayCallState.IDLE,
    val direction: CallDirection = CallDirection.UNKNOWN,
    val maskedRemoteParty: String = "",
    val isMuted: Boolean = false,
    val isSpeakerOn: Boolean = false,
    val startedAtMs: Long? = null,
    val disconnectReason: String? = null,
    val isInCallServiceBound: Boolean = false,
    val controls: SupportedCallControls = SupportedCallControls(
        canAnswer = false,
        canReject = false,
        canDisconnect = false,
        canMute = false,
        canSpeaker = false,
        controlModeLabel = "Observation Only"
    )
) {
    val isLiveCall: Boolean
        get() = state == GatewayCallState.INCOMING ||
            state == GatewayCallState.RINGING ||
            state == GatewayCallState.DIALING ||
            state == GatewayCallState.ACTIVE ||
            state == GatewayCallState.HOLDING
}

/**
 * Pure state-transition mapper translating native Android Telecom / Telephony states
 * into the 4 documented backend gateway-event types (incoming, answered, ended, failed).
 */
object CallStateTransitionMapper {

    fun toBackendEventName(previous: GatewayCallState, next: GatewayCallState): String? {
        if (previous == next) return null
        return when (next) {
            GatewayCallState.INCOMING, GatewayCallState.RINGING -> {
                if (previous == GatewayCallState.INCOMING || previous == GatewayCallState.RINGING) null
                else "incoming"
            }
            GatewayCallState.ACTIVE -> "answered"
            GatewayCallState.DISCONNECTED, GatewayCallState.REJECTED, GatewayCallState.MISSED -> "ended"
            GatewayCallState.FAILED -> "failed"
            GatewayCallState.IDLE, GatewayCallState.DIALING, GatewayCallState.HOLDING -> null
        }
    }
}
