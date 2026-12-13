package com.narayan.connect.gateway.security

import java.net.URI

sealed class UrlValidationResult {
    data class Valid(
        val originUrl: String,
        val apiBaseUrl: String,
        val isTls: Boolean,
        val isLoopbackDev: Boolean
    ) : UrlValidationResult()

    data class Invalid(val reason: String) : UrlValidationResult()
}

/**
 * Validates configurable Windows PC backend URLs.
 * Enforces HTTPS for LAN/remote hosts; allows HTTP strictly on loopback (127.0.0.1/localhost)
 * only when developer ADB-reverse mode is explicitly enabled by the user.
 */
object TlsUrlValidator {

    fun validate(rawInput: String, allowLoopbackHttpForDev: Boolean): UrlValidationResult {
        val trimmed = rawInput.trim().trimEnd('/')
        if (trimmed.isEmpty()) {
            return UrlValidationResult.Invalid("Server URL is required (for example, https://192.168.137.1:8765).")
        }
        val uri = runCatching { URI(trimmed) }.getOrNull()
            ?: return UrlValidationResult.Invalid("Malformed server URL.")

        val scheme = uri.scheme?.lowercase()
        val host = uri.host?.lowercase()
        if (host.isNullOrBlank()) {
            return UrlValidationResult.Invalid("Server URL must include a valid host or LAN IP address.")
        }

        val isLoopback = host == "127.0.0.1" || host == "localhost"
        when (scheme) {
            "https" -> Unit
            "http" -> {
                if (!isLoopback) {
                    return UrlValidationResult.Invalid(
                        "Plaintext HTTP over LAN is blocked for security. Configure HTTPS with a trusted certificate on your Windows PC."
                    )
                }
                if (!allowLoopbackHttpForDev) {
                    return UrlValidationResult.Invalid(
                        "HTTP on 127.0.0.1 is only allowed for temporary ADB-reverse dev testing. Enable Dev Loopback HTTP in Settings or use HTTPS."
                    )
                }
            }
            else -> return UrlValidationResult.Invalid("Only https:// URLs are supported.")
        }

        val portPart = if (uri.port != -1) ":${uri.port}" else ""
        val origin = "$scheme://$host$portPart"
        val apiBase = "$origin/api/v1/"
        return UrlValidationResult.Valid(
            originUrl = origin,
            apiBaseUrl = apiBase,
            isTls = scheme == "https",
            isLoopbackDev = isLoopback
        )
    }
}
