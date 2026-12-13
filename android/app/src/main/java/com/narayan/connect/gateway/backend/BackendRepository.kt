package com.narayan.connect.gateway.backend

import com.narayan.connect.gateway.core.GatewayError
import com.narayan.connect.gateway.core.GatewayErrorMapper
import com.narayan.connect.gateway.core.GatewayLogger
import com.narayan.connect.gateway.security.AuthSession
import com.narayan.connect.gateway.security.CryptoEngine
import com.narayan.connect.gateway.security.SecureTokenStore
import com.narayan.connect.gateway.security.TlsUrlValidator
import com.narayan.connect.gateway.security.UrlValidationResult
import com.squareup.moshi.Moshi
import com.squareup.moshi.Types
import java.util.UUID
import retrofit2.Response

sealed class GatewayResult<out T> {
    data class Success<T>(val data: T) : GatewayResult<T>()
    data class Failure(val error: GatewayError) : GatewayResult<Nothing>()
}

/**
 * Coordinates all REST communication with narayan-connect-backend v1.0.0.
 * Enforces HTTPS validation, parses responses truthfully, and never turns HTTP 501 into success.
 */
class BackendRepository(
    private val clientFactory: BackendClientFactory,
    private val tokenStore: SecureTokenStore,
    private val cryptoEngine: CryptoEngine,
    private val logger: GatewayLogger
) {
    private fun createServiceForUrl(
        serverUrl: String,
        allowLoopbackHttpForDev: Boolean,
        includeBearerAuth: Boolean = true
    ): Pair<NarayanApiService?, GatewayError?> {
        return when (val validation = TlsUrlValidator.validate(serverUrl, allowLoopbackHttpForDev)) {
            is UrlValidationResult.Invalid -> null to GatewayError.ValidationError(validation.reason)
            is UrlValidationResult.Valid -> {
                clientFactory.createApiService(validation.apiBaseUrl, includeBearerAuth) to null
            }
        }
    }


    suspend fun login(
        username: String,
        password: String,
        deviceName: String,
        deviceModel: String,
        appVersion: String
    ): GatewayResult<AuthSession> {
        if (username.trim().length < 3 || password.length < 10) {
            return GatewayResult.Failure(GatewayError.ValidationError("Enter a valid Master username and password."))
        }
        val serverUrl = "https://api.sntrades.in"
        val validation = TlsUrlValidator.validate(serverUrl, allowLoopbackHttpForDev = false)
        if (validation is UrlValidationResult.Invalid) return GatewayResult.Failure(GatewayError.ValidationError(validation.reason))
        val validUrl = validation as UrlValidationResult.Valid
        val api = clientFactory.createApiService(validUrl.apiBaseUrl, includeBearerAuth = false)
        val request = LoginRequest(
            username = username.trim(), password = password, deviceName = deviceName,
            deviceType = "master_android", platform = "Android", model = deviceModel, appVersion = appVersion
        )
        return executeRaw("auth/login") { api.login(request) }.let { result ->
            when (result) {
                is GatewayResult.Failure -> result
                is GatewayResult.Success -> {
                    val parsed = PairingResponseParser.parsePairingComplete(result.data, request.deviceName)
                    if (parsed == null || parsed.role != "master" || parsed.deviceType != "master_android") {
                        GatewayResult.Failure(GatewayError.Unauthorized("This account is not authorized for the Master app."))
                    } else {
                        val session = AuthSession(
                            deviceId = parsed.deviceId, deviceName = parsed.deviceName,
                            deviceType = parsed.deviceType, role = parsed.role,
                            accessToken = parsed.accessToken, refreshToken = parsed.refreshToken,
                            expiresAtIso = parsed.expiresAtIso, serverUrl = validUrl.originUrl, isRevoked = false
                        )
                        tokenStore.saveSession(session)
                        // The endpoint remains in the encrypted device session; never expose it in UI.
                        logger.i("Auth", "Master account signed in; device session stored securely.")
                        GatewayResult.Success(session)
                    }
                }
            }
        }
    }

    suspend fun completePairing(
        serverUrl: String,
        pairingToken: String,
        deviceName: String,
        deviceModel: String,
        appVersion: String,
        allowLoopbackHttpForDev: Boolean
    ): GatewayResult<AuthSession> {
        val cleanToken = pairingToken.trim()
        if (cleanToken.isEmpty()) {
            return GatewayResult.Failure(GatewayError.ValidationError("Pairing token cannot be empty."))
        }
        val validation = TlsUrlValidator.validate(serverUrl, allowLoopbackHttpForDev)
        if (validation is UrlValidationResult.Invalid) {
            return GatewayResult.Failure(GatewayError.ValidationError(validation.reason))
        }
        val validUrl = validation as UrlValidationResult.Valid
        val api = clientFactory.createApiService(validUrl.apiBaseUrl, includeBearerAuth = false)

        val publicKey = cryptoEngine.getOrCreateDevicePublicKeyBase64()
        val request = PairingCompleteRequest(
            token = cleanToken,
            name = deviceName.ifBlank { "Narayan Android Gateway" },
            deviceType = "master_android",
            platform = "Android",
            model = deviceModel,
            appVersion = appVersion,
            publicKey = publicKey
        )

        return executeRaw("pairing/complete") { api.completePairing(request) }.let { result ->
            when (result) {
                is GatewayResult.Failure -> result
                is GatewayResult.Success -> {
                    val parsed = PairingResponseParser.parsePairingComplete(result.data, request.name)
                    if (parsed == null) {
                        logger.e("Pairing", "Pairing response did not contain required device ID and access token fields.")
                        GatewayResult.Failure(
                            GatewayError.Unexpected("Backend pairing response was missing device ID or access token.")
                        )
                    } else {
                        val session = AuthSession(
                            deviceId = parsed.deviceId,
                            deviceName = parsed.deviceName,
                            deviceType = parsed.deviceType,
                            role = parsed.role,
                            accessToken = parsed.accessToken,
                            refreshToken = parsed.refreshToken,
                            expiresAtIso = parsed.expiresAtIso,
                            serverUrl = validUrl.originUrl,
                            isRevoked = false
                        )
                        tokenStore.saveSession(session)
                        logger.i("Pairing", "Paired successfully as ${session.deviceType} (${session.deviceId}).")
                        GatewayResult.Success(session)
                    }
                }
            }
        }
    }

    suspend fun refreshSessionIfSupported(allowLoopbackHttpForDev: Boolean): GatewayResult<AuthSession> {
        val session = tokenStore.currentSession
            ?: return GatewayResult.Failure(GatewayError.Unauthorized("Device is not paired."))
        val refreshToken = session.refreshToken
            ?: return GatewayResult.Failure(
                GatewayError.Unauthorized("Backend did not issue a refresh token; re-pair this device to renew access.")
            )
        val (api, err) = createServiceForUrl(session.serverUrl, allowLoopbackHttpForDev, includeBearerAuth = false)
        if (api == null) return GatewayResult.Failure(err!!)

        return when (val res = executeRaw("auth/refresh") { api.refreshToken(RefreshTokenRequest(refreshToken)) }) {
            is GatewayResult.Failure -> {
                if (res.error is GatewayError.DeviceRevoked) {
                    tokenStore.markRevoked()
                }
                res
            }
            is GatewayResult.Success -> {
                val parsed = PairingResponseParser.parseRefresh(res.data)
                if (parsed == null) {
                    GatewayResult.Failure(GatewayError.Unexpected("Refresh response did not include an access token."))
                } else {
                    tokenStore.updateTokens(parsed.accessToken, parsed.refreshToken, parsed.expiresAtIso)
                    GatewayResult.Success(tokenStore.currentSession!!)
                }
            }
        }
    }

    suspend fun logout(allowLoopbackHttpForDev: Boolean): GatewayResult<Unit> {
        val session = tokenStore.currentSession
        if (session != null) {
            val (api, _) = createServiceForUrl(session.serverUrl, allowLoopbackHttpForDev)
            if (api != null) {
                executeRaw("auth/logout") { api.logout() }
            }
        }
        tokenStore.clearSession()
        logger.i("Auth", "Logged out and cleared encrypted gateway session.")
        return GatewayResult.Success(Unit)
    }

    suspend fun sendHeartbeat(
        appVersion: String,
        batteryPercent: Int,
        connection: String,
        allowLoopbackHttpForDev: Boolean
    ): GatewayResult<Unit> {
        val session = tokenStore.currentSession
            ?: return GatewayResult.Failure(GatewayError.Unauthorized("Not paired."))
        if (session.isRevoked) {
            return GatewayResult.Failure(GatewayError.DeviceRevoked())
        }
        val (api, err) = createServiceForUrl(session.serverUrl, allowLoopbackHttpForDev)
        if (api == null) return GatewayResult.Failure(err!!)

        val payload = HeartbeatRequest(
            appVersion = appVersion,
            batteryPercent = batteryPercent.coerceIn(0, 100),
            connection = connection
        )
        return when (val res = executeRaw("devices/${session.deviceId}/heartbeat") {
            api.sendHeartbeat(session.deviceId, payload)
        }) {
            is GatewayResult.Success -> GatewayResult.Success(Unit)
            is GatewayResult.Failure -> res
        }
    }

    suspend fun fetchDevices(allowLoopbackHttpForDev: Boolean): GatewayResult<List<DeviceSummary>> {
        val session = tokenStore.currentSession
            ?: return GatewayResult.Failure(GatewayError.Unauthorized("Not paired."))
        val (api, err) = createServiceForUrl(session.serverUrl, allowLoopbackHttpForDev)
        if (api == null) return GatewayResult.Failure(err!!)

        return when (val res = executeRaw("devices") { api.getDevices() }) {
            is GatewayResult.Failure -> res
            is GatewayResult.Success -> {
                @Suppress("UNCHECKED_CAST")
                val rawList = (res.data["devices"] as? List<Map<String, Any?>>)
                    ?: (res.data["data"] as? List<Map<String, Any?>>)
                    ?: emptyList()
                val devices = rawList.mapNotNull { item ->
                    val id = (item["id"] as? String) ?: return@mapNotNull null
                    DeviceSummary(
                        id = id,
                        name = (item["name"] as? String) ?: "Unknown",
                        deviceType = (item["deviceType"] as? String) ?: "unknown",
                        role = (item["role"] as? String) ?: "client",
                        online = (item["online"] as? Boolean) ?: (item["status"] == "online"),
                        lastHeartbeat = item["lastHeartbeat"] as? String ?: item["lastSeenAt"] as? String
                    )
                }
                GatewayResult.Success(devices)
            }
        }
    }

    suspend fun fetchNetworkStatus(allowLoopbackHttpForDev: Boolean): GatewayResult<BackendNetworkStatus> {
        val session = tokenStore.currentSession
            ?: return GatewayResult.Failure(GatewayError.Unauthorized("Not paired."))
        val (api, err) = createServiceForUrl(session.serverUrl, allowLoopbackHttpForDev)
        if (api == null) return GatewayResult.Failure(err!!)

        return when (val res = executeRaw("network/status") { api.getNetworkStatus() }) {
            is GatewayResult.Failure -> res
            is GatewayResult.Success -> {
                @Suppress("UNCHECKED_CAST")
                val node = (res.data["data"] as? Map<String, Any?>) ?: res.data
                val internetNode = node["internet"] as? Map<String, Any?>
                val hotspotNode = node["hotspot"] as? Map<String, Any?>
                // Backend v1 returns structured status objects, not plain strings.
                // Keep compatibility with older flat responses while parsing the live contract.
                val internet = (internetNode?.get("status") as? String)
                    ?: (node["internet"] as? String)
                    ?: if (internetNode?.get("connected") == true) "online"
                    else if (internetNode?.get("connected") == false) "offline" else "unknown"
                val hotspot = (hotspotNode?.get("status") as? String)
                    ?: (node["hotspot"] as? String)
                    ?: if (hotspotNode?.get("active") == true) "on"
                    else if (hotspotNode?.get("supported") == false) "unsupported" else "unknown"
                val clients = (node["connectedClients"] as? Number)?.toInt()
                    ?: (node["clientCount"] as? Number)?.toInt()
                GatewayResult.Success(
                    BackendNetworkStatus(
                        internet = internet,
                        hotspot = hotspot,
                        connectedClientCount = clients,
                        rawSummary = "Internet: $internet | Hotspot: $hotspot"
                    )
                )
            }
        }
    }

    suspend fun reportNetwork(
        report: NetworkReportRequest,
        allowLoopbackHttpForDev: Boolean
    ): GatewayResult<Unit> {
        val session = tokenStore.currentSession
            ?: return GatewayResult.Failure(GatewayError.Unauthorized("Not paired."))
        val (api, err) = createServiceForUrl(session.serverUrl, allowLoopbackHttpForDev)
        if (api == null) return GatewayResult.Failure(err!!)
        return when (val res = executeRaw("network/report") { api.reportNetwork(report) }) {
            is GatewayResult.Success -> GatewayResult.Success(Unit)
            is GatewayResult.Failure -> res
        }
    }

    suspend fun fetchCallingStatus(allowLoopbackHttpForDev: Boolean): GatewayResult<BackendCallingStatus> {
        val session = tokenStore.currentSession
            ?: return GatewayResult.Failure(GatewayError.Unauthorized("Not paired."))
        val (api, err) = createServiceForUrl(session.serverUrl, allowLoopbackHttpForDev)
        if (api == null) return GatewayResult.Failure(err!!)

        return when (val res = executeRaw("calling/status") { api.getCallingStatus() }) {
            is GatewayResult.Failure -> res
            is GatewayResult.Success -> {
                @Suppress("UNCHECKED_CAST")
                val node = (res.data["data"] as? Map<String, Any?>) ?: res.data
                // The backend deliberately separates command-transport readiness from real
                // cellular call control and two-way audio capability.
                val cellularAvailable = (node["cellularCallControl"] as? Boolean)
                    ?: (node["available"] as? Boolean)
                    ?: (node["adapterAvailable"] as? Boolean)
                    ?: false
                val commandDispatchReady = node["remoteCommandDispatch"] as? Boolean ?: false
                val message = (node["reason"] as? String)
                    ?: (node["message"] as? String)
                    ?: (node["status"] as? String)
                    ?: if (commandDispatchReady) "Gateway command transport ready; cellular calling is not verified."
                    else "Master gateway command transport is not ready."
                GatewayResult.Success(
                    BackendCallingStatus(
                        adapterAvailable = cellularAvailable,
                        statusText = message,
                        remoteCommandsSupported = commandDispatchReady
                    )
                )
            }
        }
    }

    suspend fun fetchCallingHistory(allowLoopbackHttpForDev: Boolean): GatewayResult<List<CallHistoryItem>> {
        val session = tokenStore.currentSession
            ?: return GatewayResult.Failure(GatewayError.Unauthorized("Not paired."))
        val (api, err) = createServiceForUrl(session.serverUrl, allowLoopbackHttpForDev)
        if (api == null) return GatewayResult.Failure(err!!)

        return when (val res = executeRaw("calling/history") { api.getCallingHistory() }) {
            is GatewayResult.Failure -> res
            is GatewayResult.Success -> {
                @Suppress("UNCHECKED_CAST")
                val list = (res.data["history"] as? List<Map<String, Any?>>)
                    ?: (res.data["calls"] as? List<Map<String, Any?>>)
                    ?: (res.data["data"] as? List<Map<String, Any?>>)
                    ?: emptyList()
                val items = list.mapIndexed { idx, row ->
                    CallHistoryItem(
                        id = (row["id"] as? String) ?: "call-$idx",
                        direction = (row["direction"] as? String) ?: "unknown",
                        state = (row["state"] as? String) ?: (row["status"] as? String) ?: "recorded",
                        numberMasked = (row["numberMasked"] as? String)
                            ?: (row["numberHash"] as? String)?.take(10)?.let { "Hash:$it…" }
                            ?: "Protected",
                        timestamp = (row["createdAt"] as? String) ?: (row["timestamp"] as? String) ?: ""
                    )
                }
                GatewayResult.Success(items)
            }
        }
    }


    suspend fun reportGatewayReady(
        allowLoopbackHttpForDev: Boolean,
        capabilities: Map<String, Boolean>
    ): GatewayResult<Unit> {
        val session = tokenStore.currentSession
            ?: return GatewayResult.Failure(GatewayError.Unauthorized("Not paired."))
        val (api, err) = createServiceForUrl(session.serverUrl, allowLoopbackHttpForDev)
        if (api == null) return GatewayResult.Failure(err!!)
        val request = GatewayStatusRequest(
            adapter = "android_telecom",
            state = "ready",
            capabilities = capabilities
        )
        return when (val result = executeRaw("calling/gateway-status") { api.reportGatewayStatus(request) }) {
            is GatewayResult.Success -> GatewayResult.Success(Unit)
            is GatewayResult.Failure -> result
        }
    }

    suspend fun fetchPendingGatewayCommands(
        allowLoopbackHttpForDev: Boolean
    ): GatewayResult<List<GatewayCommand>> {
        val session = tokenStore.currentSession
            ?: return GatewayResult.Failure(GatewayError.Unauthorized("Not paired."))
        val (api, err) = createServiceForUrl(session.serverUrl, allowLoopbackHttpForDev)
        if (api == null) return GatewayResult.Failure(err!!)
        return when (val result = executeRaw("calling/commands/pending") { api.getPendingGatewayCommands() }) {
            is GatewayResult.Failure -> result
            is GatewayResult.Success -> {
                val rows = result.data["commands"] as? List<Map<String, Any?>> ?: emptyList()
                GatewayResult.Success(rows.mapNotNull { row ->
                    val id = row["commandId"] as? String ?: return@mapNotNull null
                    val callId = row["callId"] as? String ?: return@mapNotNull null
                    val type = row["type"] as? String ?: return@mapNotNull null
                    val payload = row["payload"] as? Map<String, Any?> ?: emptyMap()
                    GatewayCommand(id, callId, type, payload, row["createdAt"] as? String, row["expiresAt"] as? String)
                })
            }
        }
    }

    suspend fun acknowledgeGatewayCommand(
        commandId: String,
        request: GatewayCommandAckRequest,
        allowLoopbackHttpForDev: Boolean
    ): GatewayResult<Unit> {
        val session = tokenStore.currentSession
            ?: return GatewayResult.Failure(GatewayError.Unauthorized("Not paired."))
        val (api, err) = createServiceForUrl(session.serverUrl, allowLoopbackHttpForDev)
        if (api == null) return GatewayResult.Failure(err!!)
        return when (val result = executeRaw("calling/commands/$commandId/ack") {
            api.acknowledgeGatewayCommand(commandId, request)
        }) {
            is GatewayResult.Success -> GatewayResult.Success(Unit)
            is GatewayResult.Failure -> result
        }
    }

    /**
     * Tests remote dial endpoint truthfully. On backend v1.0.0 this returns HTTP 501,
     * which is surfaced explicitly as GatewayError.NotImplemented (never fake success).
     */
    suspend fun requestRemoteDialProbe(
        number: String,
        allowLoopbackHttpForDev: Boolean
    ): GatewayResult<Unit> {
        val session = tokenStore.currentSession
            ?: return GatewayResult.Failure(GatewayError.Unauthorized("Not paired."))
        val (api, err) = createServiceForUrl(session.serverUrl, allowLoopbackHttpForDev)
        if (api == null) return GatewayResult.Failure(err!!)

        val request = DialRequest(
            number = number,
            gatewayId = session.deviceId,
            clientRequestId = UUID.randomUUID().toString()
        )
        return when (val res = executeRaw("calling/dial") { api.requestRemoteDial(request) }) {
            is GatewayResult.Success -> GatewayResult.Success(Unit)
            is GatewayResult.Failure -> res
        }
    }

    suspend fun reportGatewayCallEvent(
        request: GatewayCallEventRequest,
        allowLoopbackHttpForDev: Boolean
    ): GatewayResult<Unit> {
        val session = tokenStore.currentSession
            ?: return GatewayResult.Failure(GatewayError.Unauthorized("Not paired."))
        if (session.isRevoked) {
            return GatewayResult.Failure(GatewayError.DeviceRevoked())
        }
        val (api, err) = createServiceForUrl(session.serverUrl, allowLoopbackHttpForDev)
        if (api == null) return GatewayResult.Failure(err!!)

        return when (val res = executeRaw("calling/gateway-events") { api.reportGatewayCallEvent(request) }) {
            is GatewayResult.Success -> GatewayResult.Success(Unit)
            is GatewayResult.Failure -> res
        }
    }

    suspend fun checkReachability(
        serverUrl: String,
        allowLoopbackHttpForDev: Boolean
    ): GatewayResult<String> {
        val (api, err) = createServiceForUrl(serverUrl, allowLoopbackHttpForDev)
        if (api == null) return GatewayResult.Failure(err!!)
        val session = tokenStore.currentSession
        return if (session != null) {
            when (val res = executeRaw("devices/${session.deviceId}") { api.getDevice(session.deviceId) }) {
                is GatewayResult.Success -> GatewayResult.Success("Authenticated & reachable")
                is GatewayResult.Failure -> res
            }
        } else {
            when (val res = executeRaw("network/status") { api.getNetworkStatus() }) {
                is GatewayResult.Success -> GatewayResult.Success("Reachable")
                is GatewayResult.Failure -> {
                    // HTTP 401 when unpaired still proves the HTTPS backend origin is reachable!
                    if (res.error is GatewayError.Unauthorized) {
                        GatewayResult.Success("Reachable (authentication required — ready to pair)")
                    } else {
                        res
                    }
                }
            }
        }
    }

    private suspend fun executeRaw(
        endpoint: String,
        call: suspend () -> Response<Map<String, Any?>>
    ): GatewayResult<Map<String, Any?>> {
        return try {
            val response = call()
            if (response.isSuccessful) {
                GatewayResult.Success(response.body().orEmpty())
            } else {
                val errBody = runCatching { response.errorBody()?.string() }.getOrNull()
                val serverMessage = extractServerMessage(errBody)
                val mapped = GatewayErrorMapper.fromHttpCode(response.code(), endpoint, serverMessage)
                if (mapped is GatewayError.DeviceRevoked) {
                    tokenStore.markRevoked()
                }
                logger.w("API", "Endpoint $endpoint returned HTTP ${response.code()} -> ${mapped.code}")
                GatewayResult.Failure(mapped)
            }
        } catch (t: Throwable) {
            val mapped = GatewayErrorMapper.fromThrowable(t, endpoint)
            logger.e("API", "Endpoint $endpoint failed: ${mapped.code}", t)
            GatewayResult.Failure(mapped)
        }
    }

    private val errorMapAdapter = Moshi.Builder().build().adapter<Map<String, Any?>>(
        Types.newParameterizedType(Map::class.java, String::class.java, Any::class.java)
    )

    private fun extractServerMessage(errorBody: String?): String? {
        if (errorBody.isNullOrBlank()) return null
        return runCatching {
            val map = errorMapAdapter.fromJson(errorBody) ?: return@runCatching null
            listOf("message", "error", "detail")
                .firstNotNullOfOrNull { key -> (map[key] as? String)?.trim()?.takeIf { it.isNotEmpty() } }
        }.getOrNull()
    }
}
