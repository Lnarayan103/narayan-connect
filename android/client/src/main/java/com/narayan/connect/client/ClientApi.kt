package com.narayan.connect.client

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.TimeUnit

data class MasterState(val id: String, val name: String, val online: Boolean, val ready: Boolean, val reason: String)
data class DialResult(val callId: String, val status: String, val message: String)
data class IncomingCall(val id: String, val status: String, val direction: String)
data class ClientCallState(val id: String, val status: String, val direction: String)
data class GatewayCallRecord(val id: String, val number: String, val status: String, val direction: String, val contactName: String)

class ClientApi {
    private val http = OkHttpClient.Builder().connectTimeout(12, TimeUnit.SECONDS).readTimeout(20, TimeUnit.SECONDS).build()
    private val jsonType = "application/json; charset=utf-8".toMediaType()

    private suspend fun request(base: String, path: String, token: String? = null, body: JSONObject? = null): JSONObject = withContext(Dispatchers.IO) {
        val url = base.trimEnd('/') + "/" + path.trimStart('/')
        val builder = Request.Builder().url(url).header("Accept", "application/json")
        if (token != null) builder.header("Authorization", "Bearer $token")
        if (body != null) builder.post(body.toString().toRequestBody(jsonType))
        val response = http.newCall(builder.build()).execute()
        val text = response.body?.string().orEmpty()
        if (!response.isSuccessful) {
            val message = runCatching { JSONObject(text).optString("error", "HTTP ${response.code}") }.getOrDefault("HTTP ${response.code}")
            throw IllegalStateException(message)
        }
        JSONObject(text)
    }


    suspend fun login(username: String, password: String, deviceName: String, model: String): ClientSession {
        val base = "https://api.sntrades.in/api/v1"
        require(username.trim().length >= 3 && password.length >= 10) { "Enter valid username and password." }
        val body = JSONObject().put("username", username.trim()).put("password", password)
            .put("deviceName", deviceName).put("deviceType", "client_android")
            .put("platform", "Android").put("model", model).put("appVersion", "0.2.1")
        val response = request(base, "auth/login", body = body)
        val device = response.optJSONObject("device") ?: throw IllegalStateException("Login response missing device.")
        val accessToken = response.optString("accessToken")
        val deviceId = device.optString("id")
        if (accessToken.isBlank() || deviceId.isBlank()) throw IllegalStateException("Login response missing access token or device ID.")
        return ClientSession(base, deviceId, accessToken, device.optString("name", deviceName))
    }

    suspend fun heartbeat(session: ClientSession, batteryPercent: Int, connection: String) {
        val body = JSONObject()
            .put("appVersion", "0.2.1")
            .put("batteryPercent", batteryPercent.coerceIn(0, 100))
            .put("connection", connection)
        request(session.baseUrl, "devices/${session.deviceId}/heartbeat", session.accessToken, body)
    }

    suspend fun reportNetwork(session: ClientSession, interfaceName: String?, kind: String, address: String?, connected: Boolean) {
        val interfaces = JSONArray()
        if (!interfaceName.isNullOrBlank()) {
            interfaces.put(
                JSONObject()
                    .put("name", interfaceName)
                    .put("kind", kind)
                    .put("address", address ?: "")
                    .put("state", if (connected) "up" else "down")
                    .put("isDefault", true)
            )
        }
        val body = JSONObject()
            .put("interfaces", interfaces)
            .put("internet", if (connected) "online" else "offline")
            .put("hotspot", "unknown")
        request(session.baseUrl, "network/report", session.accessToken, body)
    }

    suspend fun pair(baseUrl: String, pairingToken: String, deviceName: String, model: String): ClientSession {
        val base = baseUrl.trimEnd('/')
        require(base.startsWith("https://")) { "Secure HTTPS backend URL required." }
        val body = JSONObject().put("token", pairingToken.trim()).put("name", deviceName)
            .put("deviceType", "client_android").put("platform", "Android").put("model", model).put("appVersion", "0.1.0")
        val response = request(base, "pairing/complete", body = body)
        val device = response.optJSONObject("device") ?: throw IllegalStateException("Pairing response missing device.")
        val accessToken = response.optString("accessToken")
        val deviceId = device.optString("id")
        if (accessToken.isBlank() || deviceId.isBlank()) throw IllegalStateException("Pairing response missing access token or device ID.")
        return ClientSession(base, deviceId, accessToken, device.optString("name", deviceName))
    }

    suspend fun masterState(session: ClientSession): MasterState {
        val response = request(session.baseUrl, "calling/status", session.accessToken)
        val master = response.optJSONObject("masterGateway")
        val id = master?.optString("id").orEmpty()
        val online = master?.optBoolean("online", false) ?: false
        val ready = response.optBoolean("remoteCommandDispatch", false)
        return MasterState(id, master?.optString("name", "OnePlus Master") ?: "OnePlus Master", online, ready, response.optString("reason", "Master gateway unavailable."))
    }

    suspend fun dial(session: ClientSession, gatewayId: String, number: String): DialResult {
        require(number.matches(Regex("^\\+?[0-9]{7,15}$"))) { "Enter a valid phone number." }
        val body = JSONObject().put("number", number).put("gatewayId", gatewayId).put("clientRequestId", UUID.randomUUID().toString())
        val response = request(session.baseUrl, "calling/dial", session.accessToken, body)
        return DialResult(response.optString("callId"), response.optString("status", "queued"),
            "Request accepted by backend. This does not confirm that the cellular call has started.")
    }

    suspend fun incomingCalls(session: ClientSession): List<IncomingCall> {
        val response = request(session.baseUrl, "calling/history", session.accessToken)
        val rows = response.optJSONArray("calls") ?: return emptyList()
        return buildList {
            for (i in 0 until rows.length()) {
                val row = rows.optJSONObject(i) ?: continue
                val call = IncomingCall(
                    id = row.optString("id"),
                    status = row.optString("status"),
                    direction = row.optString("direction")
                )
                if (call.direction == "incoming" && call.status == "ringing" && call.id.isNotBlank()) add(call)
            }
        }
    }

    suspend fun answer(session: ClientSession, callId: String) {
        request(session.baseUrl, "calling/$callId/answer", session.accessToken, JSONObject())
    }

    suspend fun reject(session: ClientSession, callId: String) {
        request(session.baseUrl, "calling/$callId/reject", session.accessToken, JSONObject())
    }

    suspend fun hangup(session: ClientSession, callId: String) {
        request(session.baseUrl, "calling/$callId/hangup", session.accessToken, JSONObject())
    }

    suspend fun callHistory(session: ClientSession): List<GatewayCallRecord> {
        val response = request(session.baseUrl, "calling/history", session.accessToken)
        val rows = response.optJSONArray("calls") ?: return emptyList()
        return buildList {
            for (i in 0 until rows.length()) {
                val row = rows.optJSONObject(i) ?: continue
                val number = row.optString("number")
                if (number.isBlank()) continue
                add(GatewayCallRecord(
                    id = row.optString("id"),
                    number = number,
                    status = row.optString("status", "unknown"),
                    direction = row.optString("direction", "outgoing"),
                    contactName = row.optString("contactName").ifBlank { number }
                ))
            }
        }
    }

    suspend fun currentCall(session: ClientSession): ClientCallState? {
        val response = request(session.baseUrl, "calling/history", session.accessToken)
        val rows = response.optJSONArray("calls") ?: return null
        for (i in 0 until rows.length()) {
            val row = rows.optJSONObject(i) ?: continue
            val status = row.optString("status")
            val direction = row.optString("direction")
            // The history endpoint is newest-first. Return the latest call even when it
            // has ended/failed so the Client UI can show the final outcome, not just "queued".
            val id = row.optString("id")
            if (id.isNotBlank()) return ClientCallState(id, status.ifBlank { "unknown" }, direction)
        }
        return null
    }
}
