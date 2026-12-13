package com.narayan.connect.gateway.core

import java.io.IOException
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import javax.net.ssl.SSLException
import javax.net.ssl.SSLHandshakeException
import javax.net.ssl.SSLPeerUnverifiedException
import retrofit2.HttpException

/**
 * Centralized error model for Narayan Connect Gateway covering all network,
 * security, telephony, audio, and connectivity failure modes.
 */
sealed class GatewayError(
    val code: String,
    val userMessage: String,
    val recoverable: Boolean = true
) {
    data class ApiUnavailable(val detail: String = "Backend server could not be reached.") :
        GatewayError("API_UNAVAILABLE", detail, recoverable = true)

    data class Unauthorized(val detail: String = "Authentication expired or rejected (HTTP 401).") :
        GatewayError("HTTP_401", detail, recoverable = false)

    data class Forbidden(val detail: String = "Device lacks permission for this action (HTTP 403).") :
        GatewayError("HTTP_403", detail, recoverable = false)

    data class NotFound(val detail: String = "Requested backend resource was not found (HTTP 404).") :
        GatewayError("HTTP_404", detail, recoverable = false)

    data class Conflict(val detail: String = "Resource conflict or already paired (HTTP 409).") :
        GatewayError("HTTP_409", detail, recoverable = false)

    data class PayloadTooLarge(val detail: String = "Request payload exceeded server limit (HTTP 413).") :
        GatewayError("HTTP_413", detail, recoverable = false)

    data class RateLimited(
        val retryAfterSeconds: Long? = null,
        val detail: String = "Too many requests sent to backend (HTTP 429). Backing off."
    ) : GatewayError("HTTP_429", detail, recoverable = true)

    /**
     * Truthful representation of HTTP 501 Not Implemented from narayan-connect-backend v1.0.0.
     * Never converted into a success result.
     */
    data class NotImplemented(
        val endpoint: String,
        val detail: String = "Backend v1.0.0 does not yet implement this capability (HTTP 501)."
    ) : GatewayError("HTTP_501", detail, recoverable = false)

    data class TlsCertificateFailure(
        val detail: String = "TLS certificate validation failed. Install a trusted CA certificate on this phone; insecure trust-all bypasses are disabled."
    ) : GatewayError("TLS_CERT_FAILURE", detail, recoverable = false)

    data class SocketDisconnected(val detail: String = "Realtime Socket.IO connection closed.") :
        GatewayError("SOCKET_DISCONNECTED", detail, recoverable = true)

    data class PairingExpired(val detail: String = "Pairing token has expired. Generate a new token on the Windows PC.") :
        GatewayError("PAIRING_EXPIRED", detail, recoverable = true)

    data class DeviceRevoked(val detail: String = "This gateway device has been revoked by the Windows owner PC. Re-pairing is required.") :
        GatewayError("DEVICE_REVOKED", detail, recoverable = false)

    data class SimUnavailable(val detail: String = "No active SIM card detected or SIM is locked.") :
        GatewayError("SIM_UNAVAILABLE", detail, recoverable = true)

    data class PermissionDenied(val permissionName: String) :
        GatewayError("PERMISSION_DENIED", "Permission required: $permissionName", recoverable = true)

    data class UnsupportedTelecom(val detail: String = "Full call control requires the Default Dialer role or ANSWER_PHONE_CALLS permission.") :
        GatewayError("UNSUPPORTED_TELECOM", detail, recoverable = true)

    data class AudioBridgeUnsupported(val detail: String) :
        GatewayError("AUDIO_BRIDGE_UNSUPPORTED", detail, recoverable = false)

    data class UsbUnavailable(val detail: String = "No USB data or tethering connection detected.") :
        GatewayError("USB_UNAVAILABLE", detail, recoverable = true)

    data class WifiUnavailable(val detail: String = "Wi-Fi is disabled or disconnected from the LAN.") :
        GatewayError("WIFI_UNAVAILABLE", detail, recoverable = true)

    data class ValidationError(val detail: String) :
        GatewayError("VALIDATION_ERROR", detail, recoverable = true)

    data class Unexpected(val detail: String) :
        GatewayError("UNEXPECTED", detail, recoverable = true)
}

object GatewayErrorMapper {

    fun fromHttpCode(code: Int, endpoint: String = "", serverMessage: String? = null): GatewayError {
        val suffix = serverMessage?.takeIf { it.isNotBlank() }?.let { " ($it)" } ?: ""
        return when (code) {
            401 -> {
                if (serverMessage?.contains("revok", ignoreCase = true) == true) {
                    GatewayError.DeviceRevoked("Device token was revoked$suffix")
                } else if (endpoint.contains("pairing", ignoreCase = true) &&
                    serverMessage?.contains("expir", ignoreCase = true) == true
                ) {
                    GatewayError.PairingExpired("Pairing token expired$suffix")
                } else {
                    GatewayError.Unauthorized("Authentication failed (HTTP 401)$suffix")
                }
            }
            403 -> GatewayError.Forbidden("Access forbidden (HTTP 403)$suffix")
            404 -> GatewayError.NotFound("Endpoint or resource not found (HTTP 404)$suffix")
            409 -> GatewayError.Conflict("Conflict detected (HTTP 409)$suffix")
            410 -> GatewayError.PairingExpired("Pairing token expired or already consumed (HTTP 410)$suffix")
            413 -> GatewayError.PayloadTooLarge("Payload too large (HTTP 413)$suffix")
            429 -> GatewayError.RateLimited(detail = "Rate limit exceeded (HTTP 429)$suffix")
            501 -> GatewayError.NotImplemented(
                endpoint = endpoint,
                detail = "Not implemented on backend v1.0.0 for $endpoint (HTTP 501)$suffix"
            )
            in 500..599 -> GatewayError.ApiUnavailable("Backend server error (HTTP $code)$suffix")
            else -> GatewayError.Unexpected("HTTP $code error$suffix")
        }
    }

    fun fromThrowable(throwable: Throwable, endpoint: String = ""): GatewayError {
        return when (throwable) {
            is HttpException -> fromHttpCode(throwable.code(), endpoint)
            is SSLHandshakeException, is SSLPeerUnverifiedException, is SSLException ->
                GatewayError.TlsCertificateFailure(
                    "TLS validation failed (${throwable.javaClass.simpleName}). Ensure the PC uses a valid certificate trusted by Android."
                )
            is UnknownHostException ->
                GatewayError.ApiUnavailable("Host could not be resolved. Check the Windows PC LAN address.")
            is ConnectException ->
                GatewayError.ApiUnavailable("Connection refused by PC backend. Confirm port 8765 is listening on LAN.")
            is SocketTimeoutException ->
                GatewayError.ApiUnavailable("Connection timed out reaching PC backend.")
            is IOException ->
                GatewayError.ApiUnavailable("Network I/O error: ${throwable.message ?: "connection interrupted"}")
            else ->
                GatewayError.Unexpected(throwable.message ?: throwable.javaClass.simpleName)
        }
    }
}
