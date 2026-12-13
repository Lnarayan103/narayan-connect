package com.narayan.connect.gateway.telephony

import android.util.Base64
import com.narayan.connect.gateway.backend.BackendRepository
import com.narayan.connect.gateway.backend.GatewayCallEventRequest
import com.narayan.connect.gateway.backend.GatewayResult
import com.narayan.connect.gateway.core.GatewayError
import com.narayan.connect.gateway.core.GatewayLogger
import com.narayan.connect.gateway.core.PendingCallEventDao
import com.narayan.connect.gateway.core.PendingCallEventEntity
import com.narayan.connect.gateway.security.CryptoEngine
import java.nio.charset.StandardCharsets
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.launch

/**
 * Synchronizes verified cellular call events to POST /calling/gateway-events.
 * - Deduplicates repeated transitions per (gatewayCallId, event).
 * - Persists pending events in Room with Keystore-encrypted phone numbers so
 *   no plaintext phone number is written to SQLite.
 * - Retries safely using unique eventId values.
 */
class CallEventSynchronizer(
    private val pendingDao: PendingCallEventDao,
    private val backendRepository: BackendRepository,
    private val cryptoEngine: CryptoEngine,
    private val logger: GatewayLogger,
    private val allowLoopbackProvider: () -> Boolean
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val emittedKeys = ConcurrentHashMap.newKeySet<String>()

    val pendingCountFlow: Flow<Int> = pendingDao.observePendingCount()

    fun enqueueAndSync(
        event: String,
        gatewayCallId: String,
        rawNumber: String? = null,
        reason: String? = null
    ) {
        if (event !in ALLOWED_EVENTS || gatewayCallId.isBlank()) return
        val dedupeKey = "$gatewayCallId::$event"
        if (!emittedKeys.add(dedupeKey)) {
            logger.d("CallSync", "Deduplicated call event '$event' for session $gatewayCallId")
            return
        }

        val eventId = UUID.randomUUID().toString()
        val encryptedNum = rawNumber?.takeIf { it.isNotBlank() }?.let { encryptSafe(it) }
        val entity = PendingCallEventEntity(
            eventId = eventId,
            eventType = event,
            gatewayCallId = gatewayCallId,
            encryptedNumber = encryptedNum,
            reason = reason,
            createdAtMs = System.currentTimeMillis()
        )

        scope.launch {
            pendingDao.insertIfAbsent(entity)
            logger.i("CallSync", "Queued call event '$event' (eventId=$eventId)")
            flushPendingEvents()
        }
    }

    suspend fun flushPendingEvents(): Int {
        val pending = pendingDao.getAllPending()
        if (pending.isEmpty()) return 0
        var delivered = 0
        val allowLoopback = allowLoopbackProvider()

        for (item in pending) {
            val number = item.encryptedNumber?.let { decryptSafe(it) }
            val request = GatewayCallEventRequest(
                eventId = item.eventId,
                event = item.eventType,
                gatewayCallId = item.gatewayCallId,
                number = number,
                reason = item.reason
            )
            when (val res = backendRepository.reportGatewayCallEvent(request, allowLoopback)) {
                is GatewayResult.Success -> {
                    pendingDao.deleteById(item.eventId)
                    delivered++
                    logger.i("CallSync", "Synced call event '${item.eventType}' (${item.eventId})")
                }
                is GatewayResult.Failure -> {
                    pendingDao.incrementAttempt(item.eventId)
                    when (res.error) {
                        is GatewayError.Conflict -> {
                            // Duplicate eventId already accepted by backend; safe to drop.
                            pendingDao.deleteById(item.eventId)
                        }
                        is GatewayError.DeviceRevoked, is GatewayError.Unauthorized -> {
                            logger.w("CallSync", "Stopping flush due to auth state: ${res.error.code}")
                            break
                        }
                        else -> {
                            logger.w("CallSync", "Deferred call event ${item.eventId}: ${res.error.code}")
                            break
                        }
                    }
                }
            }
        }
        return delivered
    }

    fun clearSessionDedupeCache() {
        emittedKeys.clear()
    }

    private fun encryptSafe(value: String): String? = runCatching {
        Base64.encodeToString(cryptoEngine.encrypt(value.toByteArray(StandardCharsets.UTF_8)), Base64.NO_WRAP)
    }.getOrNull()

    private fun decryptSafe(encoded: String): String? = runCatching {
        val bytes = Base64.decode(encoded, Base64.NO_WRAP)
        String(cryptoEngine.decrypt(bytes), StandardCharsets.UTF_8)
    }.getOrNull()

    companion object {
        private val ALLOWED_EVENTS = setOf("incoming", "answered", "ended", "failed")
    }
}
