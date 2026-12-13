package com.narayan.connect.gateway.gateway

import com.narayan.connect.gateway.backend.BackendCallingStatus
import com.narayan.connect.gateway.backend.BackendNetworkStatus
import com.narayan.connect.gateway.backend.BackendRepository
import com.narayan.connect.gateway.backend.CallHistoryItem
import com.narayan.connect.gateway.backend.DeviceSummary
import com.narayan.connect.gateway.backend.GatewayResult
import com.narayan.connect.gateway.backend.GatewaySocketClient
import com.narayan.connect.gateway.backend.RealtimeGatewayEvent
import com.narayan.connect.gateway.backend.SocketConnectionState
import com.narayan.connect.gateway.connectivity.ConnectivityMonitor
import com.narayan.connect.gateway.core.AppSettingsStore
import com.narayan.connect.gateway.core.GatewayError
import com.narayan.connect.gateway.core.GatewayLogger
import com.narayan.connect.gateway.core.GatewaySettings
import com.narayan.connect.gateway.security.SecureTokenStore
import com.narayan.connect.gateway.telephony.CallEventSynchronizer
import com.narayan.connect.gateway.telephony.NativeCallController
import com.narayan.connect.gateway.telephony.SimInfoProvider
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

data class GatewayRuntimeState(
    val serviceRunning: Boolean = false,
    val socketState: SocketConnectionState = SocketConnectionState.DISCONNECTED,
    val lastHeartbeatMs: Long? = null,
    val lastNetworkSyncMs: Long? = null,
    val reachabilityStatus: String = "Not checked",
    val backendNetworkStatus: BackendNetworkStatus? = null,
    val backendCallingStatus: BackendCallingStatus? = null,
    val pairedDevices: List<DeviceSummary> = emptyList(),
    val callHistory: List<CallHistoryItem> = emptyList(),
    val lastError: GatewayError? = null,
    val recentSocketEvents: List<RealtimeGatewayEvent> = emptyList(),
    val nextReconnectAtMs: Long? = null
)

/**
 * Coordinates the live gateway session: Socket.IO realtime link, periodic REST & socket
 * heartbeats, network telemetry reporting, pending call event flush, and debounced
 * reconnection on connectivity changes.
 */
class GatewayCoordinator(
    private val appVersion: String,
    private val settingsStore: AppSettingsStore,
    private val tokenStore: SecureTokenStore,
    private val backendRepository: BackendRepository,
    private val socketClient: GatewaySocketClient,
    private val connectivityMonitor: ConnectivityMonitor,
    private val simInfoProvider: SimInfoProvider,
    private val callController: NativeCallController,
    private val callEventSynchronizer: CallEventSynchronizer,
    private val logger: GatewayLogger
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var heartbeatJob: Job? = null
    private var networkChangeDebounceJob: Job? = null
    private var latestSettings: GatewaySettings = GatewaySettings()
    private val processedCommandIds = ConcurrentHashMap.newKeySet<String>()

    private val _runtimeState = MutableStateFlow(GatewayRuntimeState())
    val runtimeState: StateFlow<GatewayRuntimeState> = _runtimeState.asStateFlow()

    init {
        scope.launch {
            settingsStore.settingsFlow.collect { settings ->
                latestSettings = settings
                connectivityMonitor.updateConnectionPreference(settings.connectionPreference)
            }
        }
        scope.launch {
            socketClient.state.collect { st ->
                _runtimeState.update { it.copy(socketState = st) }
            }
        }
        scope.launch {
            socketClient.lastError.collect { err ->
                if (err != null) {
                    _runtimeState.update { it.copy(lastError = err) }
                }
            }
        }
        scope.launch {
            socketClient.nextRetryAtMs.collect { nextRetry ->
                _runtimeState.update { it.copy(nextReconnectAtMs = nextRetry) }
            }
        }
        scope.launch {
            socketClient.events.collect { event ->
                _runtimeState.update { current ->
                    current.copy(recentSocketEvents = (listOf(event) + current.recentSocketEvents).take(25))
                }
                if (event.eventName == "server.ready") {
                    reportGatewayReadiness()
                    syncAllBackendSnapshots()
                    pollGatewayCommands()
                } else if (event.eventName == "gateway.command") {
                    event.rawPayload?.let { raw -> scope.launch { processGatewayCommand(raw) } }
                }
            }
        }
    }

    fun allowLoopbackHttpForDev(): Boolean = latestSettings.allowLoopbackHttpForDev

    fun startGatewaySession() {
        if (_runtimeState.value.serviceRunning) return
        _runtimeState.update { it.copy(serviceRunning = true, lastError = null) }
        logger.i("Gateway", "Starting gateway coordinator session.")

        connectivityMonitor.start(onNetworkChanged = { onConnectivityChanged() })
        simInfoProvider.refresh()
        callController.startMonitoring()

        scope.launch {
            latestSettings = settingsStore.settingsFlow.first()
            val session = tokenStore.currentSession
            if (session != null && !session.isRevoked) {
                socketClient.connect(
                    autoReconnect = latestSettings.autoReconnect,
                    allowLoopbackHttpForDev = latestSettings.allowLoopbackHttpForDev
                )
            }
            startHeartbeatLoop()
        }
    }

    fun stopGatewaySession() {
        logger.i("Gateway", "Stopping gateway coordinator session.")
        heartbeatJob?.cancel()
        heartbeatJob = null
        networkChangeDebounceJob?.cancel()
        socketClient.disconnect(clearReconnect = true)
        _runtimeState.update {
            it.copy(
                serviceRunning = false,
                socketState = SocketConnectionState.DISCONNECTED,
                nextReconnectAtMs = null
            )
        }
    }

    fun reconnectNow() {
        scope.launch {
            latestSettings = settingsStore.settingsFlow.first()
            socketClient.connect(
                autoReconnect = latestSettings.autoReconnect,
                allowLoopbackHttpForDev = latestSettings.allowLoopbackHttpForDev
            )
            sendSingleHeartbeatAndNetworkReport()
        }
    }

    suspend fun probeReachability(serverUrl: String): GatewayResult<String> {
        val result = backendRepository.checkReachability(serverUrl, latestSettings.allowLoopbackHttpForDev)
        when (result) {
            is GatewayResult.Success -> _runtimeState.update {
                it.copy(reachabilityStatus = result.data, lastError = null)
            }
            is GatewayResult.Failure -> _runtimeState.update {
                it.copy(reachabilityStatus = result.error.userMessage, lastError = result.error)
            }
        }
        return result
    }


    private suspend fun reportGatewayReadiness() {
        val controls = callController.activeCall.value.controls
        val capabilities = mapOf(
            "nativeTelecom" to false,
            "outgoingCall" to false,
            "incomingCallState" to true,
            "answerCall" to controls.canAnswer,
            "rejectCall" to controls.canReject,
            "hangupCall" to controls.canDisconnect,
            "muteCall" to controls.canMute,
            "speakerRoute" to controls.canSpeaker,
            "twoWayAudio" to false,
            "usbTethering" to (connectivityMonitor.refresh().activeTransport == "usb")
        )
        when (val result = backendRepository.reportGatewayReady(latestSettings.allowLoopbackHttpForDev, capabilities)) {
            is GatewayResult.Success -> logger.i("Gateway", "Backend gateway readiness registered (v1.0.1).")
            is GatewayResult.Failure -> logger.w("Gateway", "Gateway readiness report failed: ${result.error.code}")
        }
    }

    private suspend fun pollGatewayCommands() {
        if (socketClient.state.value != SocketConnectionState.READY) return
        when (val result = backendRepository.fetchPendingGatewayCommands(latestSettings.allowLoopbackHttpForDev)) {
            is GatewayResult.Success -> result.data.forEach { command ->
                processGatewayCommand(JSONObject().apply {
                    put("commandId", command.commandId)
                    put("callId", command.callId)
                    put("type", command.type)
                    put("payload", JSONObject(command.payload))
                }.toString())
            }
            is GatewayResult.Failure -> logger.w("Gateway", "Command polling deferred: ${result.error.code}")
        }
    }

    private suspend fun processGatewayCommand(raw: String) {
        val json = runCatching { JSONObject(raw) }.getOrNull() ?: return
        val commandId = json.optString("commandId")
        val callId = json.optString("callId")
        val type = json.optString("type")
        if (commandId.isBlank() || callId.isBlank() || type.isBlank()) return
        if (!processedCommandIds.add(commandId)) return
        val allowLoopback = latestSettings.allowLoopbackHttpForDev

        suspend fun ack(status: String, failure: String? = null, gatewayCallId: String? = null, detail: String? = null) {
            val result = detail?.let { mapOf("detail" to it) }
            val request = com.narayan.connect.gateway.backend.GatewayCommandAckRequest(
                status = status,
                gatewayCallId = gatewayCallId,
                failureCode = failure,
                result = result
            )
            backendRepository.acknowledgeGatewayCommand(commandId, request, allowLoopback)
        }

        ack("accepted")
        // Persist the correlation ID before Telecom can emit an answered/ended event.
        ack("executing", gatewayCallId = if (type == "dial") callId else null)
        val payload = json.optJSONObject("payload") ?: JSONObject()
        val outcome = when (type) {
            "dial" -> {
                val number = payload.optString("number")
                val selectedSlot = simInfoProvider.snapshot.value.sims
                    .firstOrNull { it.isActiveVoiceDefault }?.slotIndex
                if (number.isBlank()) null else {
                    // Use the backend call ID as the native telephony correlation ID so
                    // answered/ended/failed events update the exact Client request.
                    callController.prepareRemoteCall(callId)
                    callController.placeNativeOutgoingCall(number, selectedSlot)
                }
            }
            "answer" -> callController.answerIncomingCall()
            "reject" -> callController.rejectIncomingCall()
            "hangup" -> callController.endActiveCall()
            else -> null
        }

        when {
            outcome == null -> {
                if (type == "dial") callController.clearRemoteCallId(callId)
                ack("failed", "UNSUPPORTED_COMMAND", detail = "Unknown command type or missing required payload.")
                logger.w("GatewayCommand", "Rejected unsupported command type=$type")
            }
            outcome is com.narayan.connect.gateway.telephony.CallActionResult.Failed -> {
                if (type == "dial") callController.clearRemoteCallId(callId)
                ack("failed", "NATIVE_CALL_CONTROL_FAILED", detail = outcome.error.userMessage)
                logger.w("GatewayCommand", "Native command failed type=$type")
            }
            outcome is com.narayan.connect.gateway.telephony.CallActionResult.Executed &&
                outcome.message.startsWith("Opened system dialer") -> {
                if (type == "dial") callController.clearRemoteCallId(callId)
                ack("failed", "USER_CONFIRMATION_REQUIRED", detail = "Android opened the dialer; user must confirm the call.")
                logger.w("GatewayCommand", "Dial requires user confirmation; not reported as placed.")
            }
            outcome is com.narayan.connect.gateway.telephony.CallActionResult.Executed -> {
                ack("succeeded", gatewayCallId = if (type == "dial") callId else null, detail = outcome.message)
                logger.i("GatewayCommand", "Command executed type=$type")
            }
        }
    }

    suspend fun syncAllBackendSnapshots() {
        val allowLoopback = latestSettings.allowLoopbackHttpForDev
        if (tokenStore.currentSession == null || tokenStore.currentSession?.isRevoked == true) return

        when (val devices = backendRepository.fetchDevices(allowLoopback)) {
            is GatewayResult.Success -> _runtimeState.update { it.copy(pairedDevices = devices.data) }
            is GatewayResult.Failure -> _runtimeState.update { it.copy(lastError = devices.error) }
        }
        when (val netStatus = backendRepository.fetchNetworkStatus(allowLoopback)) {
            is GatewayResult.Success -> _runtimeState.update { it.copy(backendNetworkStatus = netStatus.data) }
            is GatewayResult.Failure -> Unit
        }
        when (val callStatus = backendRepository.fetchCallingStatus(allowLoopback)) {
            is GatewayResult.Success -> _runtimeState.update { it.copy(backendCallingStatus = callStatus.data) }
            is GatewayResult.Failure -> Unit
        }
        when (val history = backendRepository.fetchCallingHistory(allowLoopback)) {
            is GatewayResult.Success -> _runtimeState.update { it.copy(callHistory = history.data) }
            is GatewayResult.Failure -> Unit
        }
        callEventSynchronizer.flushPendingEvents()
    }

    suspend fun sendSingleHeartbeatAndNetworkReport() {
        val session = tokenStore.currentSession ?: return
        if (session.isRevoked) return
        val allowLoopback = latestSettings.allowLoopbackHttpForDev
        val netSnap = connectivityMonitor.refresh()
        simInfoProvider.refresh()

        socketClient.emitClientHeartbeat(appVersion)

        when (val hb = backendRepository.sendHeartbeat(
            appVersion = appVersion,
            batteryPercent = netSnap.batteryPercent,
            connection = netSnap.activeTransport,
            allowLoopbackHttpForDev = allowLoopback
        )) {
            is GatewayResult.Success -> {
                _runtimeState.update {
                    it.copy(
                        lastHeartbeatMs = System.currentTimeMillis(),
                        reachabilityStatus = "Authenticated & reachable",
                        lastError = null
                    )
                }
            }
            is GatewayResult.Failure -> {
                _runtimeState.update { it.copy(lastError = hb.error) }
                if (hb.error is GatewayError.DeviceRevoked) {
                    socketClient.disconnect(clearReconnect = true)
                    return
                }
            }
        }

        when (val netRep = backendRepository.reportNetwork(netSnap.toNetworkReportRequest(), allowLoopback)) {
            is GatewayResult.Success -> {
                _runtimeState.update { it.copy(lastNetworkSyncMs = System.currentTimeMillis()) }
            }
            is GatewayResult.Failure -> {
                logger.w("Gateway", "Network report deferred: ${netRep.error.code}")
            }
        }

        callEventSynchronizer.flushPendingEvents()
    }

    private fun startHeartbeatLoop() {
        heartbeatJob?.cancel()
        heartbeatJob = scope.launch {
            while (isActive && _runtimeState.value.serviceRunning) {
                if (tokenStore.currentSession != null && tokenStore.currentSession?.isRevoked == false) {
                    sendSingleHeartbeatAndNetworkReport()
                    syncAllBackendSnapshots()
                    pollGatewayCommands()
                }
                delay(HEARTBEAT_INTERVAL_MS)
            }
        }
    }

    private fun onConnectivityChanged() {
        if (!_runtimeState.value.serviceRunning) return
        networkChangeDebounceJob?.cancel()
        networkChangeDebounceJob = scope.launch {
            // Debounce rapid Wi-Fi/USB transitions to avoid spamming the backend.
            delay(2_500L)
            val snap = connectivityMonitor.refresh()
            logger.i("Connectivity", "Network changed -> transport=${snap.activeTransport}, internet=${snap.internetState}")
            val session = tokenStore.currentSession
            if (session != null && !session.isRevoked && snap.internetState != "offline") {
                val state = socketClient.state.value
                if (state == SocketConnectionState.DISCONNECTED || state == SocketConnectionState.RECONNECTING) {
                    if (latestSettings.autoReconnect) {
                        socketClient.connect(true, latestSettings.allowLoopbackHttpForDev)
                    }
                }
                sendSingleHeartbeatAndNetworkReport()
            }
        }
    }

    companion object {
        private const val HEARTBEAT_INTERVAL_MS = 30_000L
    }
}

