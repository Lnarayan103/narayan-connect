package com.narayan.connect.gateway.backend

import kotlin.math.min
import kotlin.math.pow
import kotlin.random.Random

/**
 * Exponential backoff with jitter for safe Socket.IO and REST reconnection.
 * Prevents thundering-herd retries against the Windows PC backend.
 */
class ReconnectPolicy(
    private val initialDelayMs: Long = 1_500L,
    private val maxDelayMs: Long = 60_000L,
    private val multiplier: Double = 2.0,
    private val jitterFraction: Double = 0.25,
    private val random: Random = Random.Default
) {
    private var attempt: Int = 0

    val currentAttempt: Int
        get() = attempt

    fun nextDelayMs(): Long {
        val rawDelay = initialDelayMs * multiplier.pow(attempt.toDouble())
        val capped = min(rawDelay.toLong().coerceAtLeast(initialDelayMs), maxDelayMs)
        val jitterRange = (capped * jitterFraction).toLong().coerceAtLeast(1L)
        val jitter = random.nextLong(-jitterRange, jitterRange + 1L)
        attempt++
        return (capped + jitter).coerceIn(500L, maxDelayMs)
    }

    fun reset() {
        attempt = 0
    }
}
