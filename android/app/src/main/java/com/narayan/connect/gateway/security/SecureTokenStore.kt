package com.narayan.connect.gateway.security

import com.squareup.moshi.JsonClass
import com.squareup.moshi.Moshi
import com.squareup.moshi.kotlin.reflect.KotlinJsonAdapterFactory
import java.io.File
import java.nio.charset.StandardCharsets
import java.time.Instant
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

@JsonClass(generateAdapter = true)
data class AuthSession(
    val deviceId: String,
    val deviceName: String,
    val deviceType: String = "master_android",
    val role: String = "master",
    val accessToken: String,
    val refreshToken: String? = null,
    val expiresAtIso: String? = null,
    val serverUrl: String,
    val pairedAtMs: Long = System.currentTimeMillis(),
    val isRevoked: Boolean = false
) {
    fun isExpired(nowMs: Long = System.currentTimeMillis()): Boolean {
        val iso = expiresAtIso ?: return false
        val expiryMs = runCatching { Instant.parse(iso).toEpochMilli() }.getOrNull() ?: return false
        return nowMs >= expiryMs
    }
}

/**
 * Encrypted file-backed token store using Android Keystore AES-256-GCM.
 * Never persists access tokens or refresh tokens in plaintext SharedPreferences.
 */
class SecureTokenStore(
    private val vaultFile: File,
    private val cryptoEngine: CryptoEngine
) {
    private val moshi: Moshi = Moshi.Builder()
        .addLast(KotlinJsonAdapterFactory())
        .build()
    private val adapter = moshi.adapter(AuthSession::class.java)

    private val _session = MutableStateFlow<AuthSession?>(loadInternal())
    val sessionFlow: StateFlow<AuthSession?> = _session.asStateFlow()

    val currentSession: AuthSession?
        get() = _session.value

    @Synchronized
    fun saveSession(session: AuthSession) {
        val json = adapter.toJson(session)
        val encrypted = cryptoEngine.encrypt(json.toByteArray(StandardCharsets.UTF_8))
        vaultFile.parentFile?.mkdirs()
        val tmp = File(vaultFile.parentFile, "${vaultFile.name}.tmp")
        tmp.writeBytes(encrypted)
        if (!tmp.renameTo(vaultFile)) {
            vaultFile.writeBytes(encrypted)
            tmp.delete()
        }
        _session.value = session
    }

    @Synchronized
    fun updateTokens(accessToken: String, refreshToken: String? = null, expiresAtIso: String? = null) {
        val current = _session.value ?: return
        saveSession(
            current.copy(
                accessToken = accessToken,
                refreshToken = refreshToken ?: current.refreshToken,
                expiresAtIso = expiresAtIso ?: current.expiresAtIso,
                isRevoked = false
            )
        )
    }

    @Synchronized
    fun markRevoked() {
        val current = _session.value ?: return
        saveSession(current.copy(isRevoked = true))
    }

    @Synchronized
    fun clearSession() {
        if (vaultFile.exists()) {
            vaultFile.delete()
        }
        _session.value = null
    }

    private fun loadInternal(): AuthSession? {
        if (!vaultFile.exists()) return null
        return runCatching {
            val bytes = vaultFile.readBytes()
            val plaintext = cryptoEngine.decrypt(bytes)
            adapter.fromJson(String(plaintext, StandardCharsets.UTF_8))
        }.getOrNull()
    }
}
