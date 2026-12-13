package com.narayan.connect.gateway.backend

import com.narayan.connect.gateway.core.GatewayError
import com.narayan.connect.gateway.core.GatewayErrorMapper
import com.narayan.connect.gateway.core.GatewayLogger
import com.narayan.connect.gateway.security.SecureTokenStore
import com.narayan.connect.gateway.security.TlsUrlValidator
import com.narayan.connect.gateway.security.UrlValidationResult
import io.socket.client.IO
import io.socket.client.Socket
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import org.json.JSONObject

enum class SocketConnectionState {
    DISCONNECTED,
    CONNECTING,
    CONNECTED,
    READY,
    RECONNECTING,
    AUTH_FAILED,
    REVOKED
}

data class RealtimeGatewayEvent(
    val eventName: String,
    val summary: String,
    val rawPayload: String? = null,
    val timestampMs: Long = System.currentTimeMillis()
)

/**
 * Production Socket.IO client targeting narayan-connect-backend v1.0.0.
 * Uses strict TLS OkHttpClient, bearer auth handshake { auth: { token } },
 * exponential backoff with jitter, and listens to all documented server events.
 */
class GatewaySocketClient(
    private val clientFactory: BackendClientFactory,
    private val tokenStore: SecureTokenStore,
    private val logger: GatewayLogger,
    private val reconnectPolicy: ReconnectPolicy = ReconnectPolicy()
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var socket: Socket? = null
    private var reconnectJob: Job? = null
    private var autoReconnectEnabled: Boolean = true
    private var allowLoopbackDev: Boolean = false
    private var lastOriginUrl: String? = null

    private val _state = MutableStateFlow(SocketConnectionState.DISCONNECTED)
    val state: StateFlow<SocketConnectionState> = _state.asStateFlow()

    private val _lastError = MutableStateFlow<GatewayError?>(null)
    val lastError: StateFlow<GatewayError?> = _lastError.asStateFlow()

    private val _events = MutableSharedFlow<RealtimeGatewayEvent>(extraBufferCapacity = 32)
    val events: SharedFlow<RealtimeGatewayEvent> = _events.asSharedFlow()

    private val _nextRetryAtMs = MutableStateFlow<Long?>(null)
    val nextRetryAtMs: StateFlow<Long?> = _nextRetryAtMs.asStateFlow()

    @Synchronized
    fun connect(autoReconnect: Boolean, allowLoopbackHttpForDev: Boolean) {
        autoReconnectEnabled = autoReconnect
        allowLoopbackDev = allowLoopbackHttpForDev
        val session = tokenStore.currentSession
        if (session == null) {
            _state.value = SocketConnectionState.DISCONNECTED
            _lastError.value = GatewayError.Unauthorized("Pair this device before connecting Socket.IO.")
            return
        }
        if (session.isRevoked) {
            _state.value = SocketConnectionState.REVOKED
            _lastError.value = GatewayError.DeviceRevoked()
            return
        }
        if (session.isExpired()) {
            _state.value = SocketConnectionState.AUTH_FAILED
            _lastError.value = GatewayError.Unauthorized("Access token expired. Re-authenticate or re-pair.")
            return
        }

        val validated = TlsUrlValidator.validate(session.serverUrl, allowLoopbackHttpForDev)
        if (validated is UrlValidationResult.Invalid) {
            _state.value = SocketConnectionState.DISCONNECTED
            _lastError.value = GatewayError.ValidationError(validated.reason)
            return
        }
        val origin = (validated as UrlValidationResult.Valid).originUrl
        lastOriginUrl = origin

        reconnectJob?.cancel()
        teardownSocketLocked()

        _state.value = SocketConnectionState.CONNECTING
        _lastError.value = null
        _nextRetryAtMs.value = null

        val okHttpClient = clientFactory.createOkHttpClient(includeBearerAuth = false)
        val options = IO.Options.builder()
            .setAuth(mapOf("token" to session.accessToken))
            .setReconnection(false) // Managed explicitly via ReconnectPolicy with jitter & revocation guard
            .setTransports(arrayOf("websocket", "polling"))
            .build()
            .apply {
                callFactory = okHttpClient
                webSocketFactory = okHttpClient
            }

        try {
            val newSocket = IO.socket(origin, options)
            registerListeners(newSocket)
            socket = newSocket
            newSocket.connect()
            logger.i("SocketIO", "Initiated Socket.IO connection to $origin")
        } catch (t: Throwable) {
            val mapped = GatewayErrorMapper.fromThrowable(t, "socket.io")
            _lastError.value = mapped
            _state.value = SocketConnectionState.DISCONNECTED
            logger.e("SocketIO", "Failed to initialize Socket.IO client: ${mapped.code}", t)
            scheduleReconnectIfAllowed()
        }
    }

    fun emitClientHeartbeat(appVersion: String): Boolean {
        val active = socket ?: return false
        if (!active.connected()) return false
        val payload = JSONObject().apply {
            put("appVersion", appVersion)
        }
        active.emit(BackendApiContract.SocketEvents.CLIENT_HEARTBEAT, payload)
        logger.d("SocketIO", "Emitted ${BackendApiContract.SocketEvents.CLIENT_HEARTBEAT}")
        return true
    }

    @Synchronized
    fun disconnect(clearReconnect: Boolean = true) {
        if (clearReconnect) {
            reconnectJob?.cancel()
            reconnectPolicy.reset()
            _nextRetryAtMs.value = null
        }
        teardownSocketLocked()
        if (_state.value != SocketConnectionState.REVOKED) {
            _state.value = SocketConnectionState.DISCONNECTED
        }
    }

    private fun registerListeners(s: Socket) {
        s.on(Socket.EVENT_CONNECT) {
            reconnectPolicy.reset()
            _nextRetryAtMs.value = null
            _lastError.value = null
            _state.value = SocketConnectionState.CONNECTED
            logger.i("SocketIO", "Transport connected; awaiting ${BackendApiContract.SocketEvents.SERVER_READY}")
        }

        s.on(Socket.EVENT_DISCONNECT) { args ->
            val reason = args.firstOrNull()?.toString() ?: "unknown"
            logger.w("SocketIO", "Disconnected: $reason")
            if (_state.value != SocketConnectionState.REVOKED && _state.value != SocketConnectionState.AUTH_FAILED) {
                _state.value = SocketConnectionState.DISCONNECTED
                _lastError.value = GatewayError.SocketDisconnected("Socket disconnected ($reason)")
                scheduleReconnectIfAllowed()
            }
        }

        s.on(Socket.EVENT_CONNECT_ERROR) { args ->
            val errObj = args.firstOrNull()
            val errMsg = errObj?.toString().orEmpty()
            logger.w("SocketIO", "Connection error: $errMsg")
            when {
                errMsg.contains("revok", ignoreCase = true) -> {
                    tokenStore.markRevoked()
                    _state.value = SocketConnectionState.REVOKED
                    _lastError.value = GatewayError.DeviceRevoked()
                    disconnect(clearReconnect = true)
                }
                errMsg.contains("401") || errMsg.contains("unauthorized", ignoreCase = true) ||
                    errMsg.contains("expired", ignoreCase = true) -> {
                    _state.value = SocketConnectionState.AUTH_FAILED
                    _lastError.value = GatewayError.Unauthorized("Socket authentication rejected: $errMsg")
                    disconnect(clearReconnect = true)
                }
                errMsg.contains("SSL", ignoreCase = true) || errMsg.contains("Cert", ignoreCase = true) -> {
                    _state.value = SocketConnectionState.DISCONNECTED
                    _lastError.value = GatewayError.TlsCertificateFailure()
                }
                else -> {
                    _state.value = SocketConnectionState.DISCONNECTED
                    _lastError.value = GatewayError.ApiUnavailable("Socket connection failed.")
                    scheduleReconnectIfAllowed()
                }
            }
        }

        // Documented backend v1.0.0 server events sourced from BackendApiContract.SocketEvents
        s.on(BackendApiContract.SocketEvents.SERVER_READY) { args ->
            _state.value = SocketConnectionState.READY
            logger.i("SocketIO", "Received ${BackendApiContract.SocketEvents.SERVER_READY} from Windows backend")
            emitEvent(BackendApiContract.SocketEvents.SERVER_READY, summarizePayload(args))
        }

        s.on(BackendApiContract.SocketEvents.GATEWAY_COMMAND) { args ->
            val raw = args.firstOrNull()?.toString()
            logger.i("SocketIO", "Received gateway.command from backend")
            emitEvent(BackendApiContract.SocketEvents.GATEWAY_COMMAND, summarizePayload(args), raw)
        }

        s.on(BackendApiContract.SocketEvents.DEVICE_REVOKED) { args ->
            logger.e("SocketIO", "Received ${BackendApiContract.SocketEvents.DEVICE_REVOKED} — terminating gateway session")
            tokenStore.markRevoked()
            _state.value = SocketConnectionState.REVOKED
            _lastError.value = GatewayError.DeviceRevoked()
            emitEvent(BackendApiContract.SocketEvents.DEVICE_REVOKED, summarizePayload(args))
            disconnect(clearReconnect = true)
        }

        BackendApiContract.SocketEvents.ALL_SERVER_EVENTS.forEach { eventName ->
            s.on(eventName) { args ->
                logger.i("SocketIO", "Event received: $eventName")
                emitEvent(eventName, summarizePayload(args))
            }
        }
    }

    private fun scheduleReconnectIfAllowed() {
        if (!autoReconnectEnabled) return
        val session = tokenStore.currentSession ?: return
        if (session.isRevoked || session.isExpired()) return
        if (reconnectJob?.isActive == true) return

        val delayMs = reconnectPolicy.nextDelayMs()
        _state.value = SocketConnectionState.RECONNECTING
        _nextRetryAtMs.value = System.currentTimeMillis() + delayMs
        logger.i("SocketIO", "Scheduling reconnect attempt #${reconnectPolicy.currentAttempt} in ${delayMs}ms")

        reconnectJob = scope.launch {
            delay(delayMs)
            connect(autoReconnectEnabled, allowLoopbackDev)
        }
    }

    private fun teardownSocketLocked() {
        socket?.let { existing ->
            runCatching {
                existing.off()
                existing.disconnect()
                existing.close()
            }
        }
        socket = null
    }

    private fun emitEvent(name: String, summary: String, rawPayload: String? = null) {
        _events.tryEmit(RealtimeGatewayEvent(eventName = name, summary = summary, rawPayload = rawPayload))
    }

    private fun summarizePayload(args: Array<Any>): String {
        val raw = args.firstOrNull()?.toString().orEmpty()
        return if (raw.isBlank()) "OK" else raw.take(160)
    }
}
