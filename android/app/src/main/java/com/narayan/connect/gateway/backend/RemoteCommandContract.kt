package com.narayan.connect.gateway.backend

/**
 * Clean, forward-compatible interfaces for capabilities NOT YET IMPLEMENTED
 * in narayan-connect-backend v1.0.0:
 *  1. Windows hotspot start/stop adapter
 *  2. Windows Internet Connection Sharing (ICS) control
 *  3. Remote command dispatch from backend to master Android gateway
 *  4. Remote Android cellular call-control adapter
 *
 * These interfaces are intentionally decoupled and return truthful unsupported
 * states against backend v1.0.0 so future v2.0 backend updates plug in cleanly
 * without rewriting the Android architecture.
 */
enum class RemoteCommandType {
    DIAL_CALL,
    ANSWER_CALL,
    REJECT_CALL,
    HANGUP_CALL,
    MUTE_CALL,
    SET_SPEAKER,
    REQUEST_TELEMETRY_REFRESH
}

enum class RemoteCommandExecutionStatus {
    ACKNOWLEDGED,
    SUCCEEDED,
    REJECTED_BY_POLICY,
    UNSUPPORTED_BY_OS,
    EXPIRED,
    FAILED
}

data class RemoteGatewayCommand(
    val protocolVersion: String = "2.0",
    val commandId: String,
    val targetGatewayId: String,
    val commandType: RemoteCommandType,
    val payload: Map<String, String>,
    val createdAtIso: String,
    val expiresAtIso: String
)

data class RemoteCommandAck(
    val commandId: String,
    val targetGatewayId: String,
    val status: RemoteCommandExecutionStatus,
    val executedAtIso: String,
    val result: Map<String, String> = emptyMap(),
    val failureReason: String? = null
)

interface RemoteCommandDispatcher {
    val isSupportedByBackend: Boolean
    suspend fun acknowledgeCommand(ack: RemoteCommandAck): GatewayResult<Unit>
}

interface WindowsHostNetworkController {
    val isHotspotControlSupported: Boolean
    val isIcsControlSupported: Boolean
}

class BackendV1UnsupportedCommandDispatcher : RemoteCommandDispatcher, WindowsHostNetworkController {
    override val isSupportedByBackend: Boolean = false
    override val isHotspotControlSupported: Boolean = false
    override val isIcsControlSupported: Boolean = false

    override suspend fun acknowledgeCommand(ack: RemoteCommandAck): GatewayResult<Unit> {
        return GatewayResult.Failure(
            com.narayan.connect.gateway.core.GatewayError.NotImplemented(
                endpoint = "gateway-commands",
                detail = "Remote command dispatch is not implemented in narayan-connect-backend v1.0.0."
            )
        )
    }
}
