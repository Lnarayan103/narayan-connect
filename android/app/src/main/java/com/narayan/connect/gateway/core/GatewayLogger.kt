package com.narayan.connect.gateway.core

import android.util.Log
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/**
 * Redacts secrets, tokens, private keys, and full phone numbers before any text
 * is written to Logcat or local Gateway Logs storage.
 */
object LogSanitizer {
    private val bearerRegex = Regex("(?i)(Bearer\\s+)[A-Za-z0-9._~+/=-]+")
    private val jwtRegex = Regex("\\beyJ[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}\\b")
    private val secretKeyValueRegex = Regex(
        "(?i)(\"?(?:access[_-]?token|refresh[_-]?token|pairing[_-]?token|token|authorization|private[_-]?key|secret|password)\"?\\s*[:=]\\s*\"?)([^\"\\s,}]+)"
    )
    private val pemBlockRegex = Regex("-----BEGIN [A-Z ]*PRIVATE KEY-----[\\s\\S]*?-----END [A-Z ]*PRIVATE KEY-----")
    private val phoneNumberRegex = Regex("(?<!\\d)(\\+?\\d[\\d\\s().-]{6,}\\d)(?!\\d)")

    fun sanitize(raw: String): String {
        var result = raw
        result = pemBlockRegex.replace(result, "[REDACTED_PRIVATE_KEY]")
        result = bearerRegex.replace(result) { "${it.groupValues[1]}[REDACTED_TOKEN]" }
        result = jwtRegex.replace(result, "[REDACTED_JWT]")
        result = secretKeyValueRegex.replace(result) { "${it.groupValues[1]}[REDACTED]" }
        result = phoneNumberRegex.replace(result) { match ->
            val digits = match.value.filter { it.isDigit() }
            if (digits.length >= 7) {
                val lastTwo = digits.takeLast(2)
                "[PHONE_***$lastTwo]"
            } else {
                match.value
            }
        }
        return result
    }

    fun maskPhoneForDisplay(number: String?): String {
        if (number.isNullOrBlank()) return "Unknown"
        val clean = number.trim()
        val digits = clean.filter { it.isDigit() }
        if (digits.length <= 4) return "****"
        val prefix = if (clean.startsWith("+")) clean.take(3) else ""
        return "$prefix••••${digits.takeLast(4)}"
    }
}

enum class LogLevel {
    DEBUG,
    INFO,
    WARN,
    ERROR
}

interface GatewayLogSink {
    suspend fun record(level: LogLevel, tag: String, sanitizedMessage: String, timestampMs: Long)
}

class GatewayLogger(
    private val sink: GatewayLogSink? = null
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    fun d(tag: String, message: String) = log(LogLevel.DEBUG, tag, message)
    fun i(tag: String, message: String) = log(LogLevel.INFO, tag, message)
    fun w(tag: String, message: String) = log(LogLevel.WARN, tag, message)
    fun e(tag: String, message: String, throwable: Throwable? = null) {
        val full = if (throwable != null) {
            "$message [${throwable.javaClass.simpleName}: ${throwable.message ?: "no detail"}]"
        } else {
            message
        }
        log(LogLevel.ERROR, tag, full)
    }

    private fun log(level: LogLevel, tag: String, rawMessage: String) {
        val safeMessage = LogSanitizer.sanitize(rawMessage)
        val safeTag = "NCG/$tag".take(23)
        try {
            when (level) {
                LogLevel.DEBUG -> Log.d(safeTag, safeMessage)
                LogLevel.INFO -> Log.i(safeTag, safeMessage)
                LogLevel.WARN -> Log.w(safeTag, safeMessage)
                LogLevel.ERROR -> Log.e(safeTag, safeMessage)
            }
        } catch (_: RuntimeException) {
            // Ignored on pure JVM unit tests where android.util.Log is unmocked.
        }
        val activeSink = sink ?: return
        val now = System.currentTimeMillis()
        scope.launch {
            runCatching { activeSink.record(level, tag, safeMessage, now) }
        }
    }
}
