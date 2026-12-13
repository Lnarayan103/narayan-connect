package com.narayan.connect.gateway

import com.narayan.connect.gateway.audio.AudioBridgeCapabilityChecker
import com.narayan.connect.gateway.audio.AudioBridgeStatus
import com.narayan.connect.gateway.backend.PairingQrParser
import com.narayan.connect.gateway.backend.PairingResponseParser
import com.narayan.connect.gateway.backend.ReconnectPolicy
import com.narayan.connect.gateway.connectivity.ConnectivityMonitor
import com.narayan.connect.gateway.core.ConnectionPreference
import com.narayan.connect.gateway.core.GatewayError
import com.narayan.connect.gateway.core.GatewayErrorMapper
import com.narayan.connect.gateway.core.LogSanitizer
import com.narayan.connect.gateway.security.AuthSession
import com.narayan.connect.gateway.security.CryptoEngine
import com.narayan.connect.gateway.security.SecureTokenStore
import com.narayan.connect.gateway.security.TlsUrlValidator
import com.narayan.connect.gateway.security.UrlValidationResult
import com.narayan.connect.gateway.telephony.CallStateTransitionMapper
import com.narayan.connect.gateway.telephony.GatewayCallState
import java.io.File
import java.nio.file.Files
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.spec.GCMParameterSpec
import javax.net.ssl.SSLHandshakeException
import kotlin.random.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Pure JVM AES-256-GCM engine mirroring AndroidKeystoreCryptoEngine framing for deterministic tests.
 */
class TestAesGcmCryptoEngine : CryptoEngine {
    private val key = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()
    private val secureRandom = SecureRandom()

    override fun encrypt(plaintext: ByteArray): ByteArray {
        val iv = ByteArray(12).also { secureRandom.nextBytes(it) }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(128, iv))
        val ct = cipher.doFinal(plaintext)
        return ByteArray(1 + iv.size + ct.size).apply {
            this[0] = iv.size.toByte()
            System.arraycopy(iv, 0, this, 1, iv.size)
            System.arraycopy(ct, 0, this, 1 + iv.size, ct.size)
        }
    }

    override fun decrypt(ciphertextWithIv: ByteArray): ByteArray {
        val ivLen = ciphertextWithIv[0].toInt() and 0xFF
        val iv = ciphertextWithIv.copyOfRange(1, 1 + ivLen)
        val ct = ciphertextWithIv.copyOfRange(1 + ivLen, ciphertextWithIv.size)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, iv))
        return cipher.doFinal(ct)
    }

    override fun getOrCreateDevicePublicKeyBase64(): String = "TEST_PUBLIC_KEY_SPKI_BASE64"
}

class GatewayCoreUnitTests {

    @Test
    fun `secure token store encrypts vault file and preserves session across reload`() {
        val dir = Files.createTempDirectory("ncg_vault_test").toFile()
        val vault = File(dir, "vault.enc")
        val crypto = TestAesGcmCryptoEngine()

        val store = SecureTokenStore(vault, crypto)
        val session = AuthSession(
            deviceId = "dev-uuid-1234",
            deviceName = "OnePlus CPH2467 Gateway",
            accessToken = "super_secret_access_token_xyz",
            refreshToken = null,
            serverUrl = "https://192.168.137.1:8765"
        )
        store.saveSession(session)

        // Vault bytes on disk MUST NOT contain plaintext token
        val rawDiskText = vault.readText(Charsets.ISO_8859_1)
        assertFalse(rawDiskText.contains("super_secret_access_token_xyz"))

        // Reloading with the same CryptoEngine recovers exact session
        val reloaded = SecureTokenStore(vault, crypto).currentSession
        assertNotNull(reloaded)
        assertEquals("dev-uuid-1234", reloaded?.deviceId)
        assertEquals("super_secret_access_token_xyz", reloaded?.accessToken)
        assertNull(reloaded?.refreshToken)

        // Revocation and clear work properly
        store.markRevoked()
        assertTrue(store.currentSession?.isRevoked == true)
        store.clearSession()
        assertNull(store.currentSession)
        assertFalse(vault.exists())
        dir.deleteRecursively()
    }

    @Test
    fun `pairing QR parser supports JSON, URI, and raw token formats`() {
        val jsonQr = """{"serverUrl":"https://192.168.137.1:8765","token":"pair-abc-123","expiresAt":"2026-12-31T00:00:00Z"}"""
        val parsedJson = PairingQrParser.parse(jsonQr)
        assertNotNull(parsedJson)
        assertEquals("https://192.168.137.1:8765", parsedJson?.serverUrl)
        assertEquals("pair-abc-123", parsedJson?.token)

        val uriQr = "narayanconnect://pair?url=https%3A%2F%2F10.0.0.5%3A8765&token=tok-999"
        val parsedUri = PairingQrParser.parse(uriQr)
        assertNotNull(parsedUri)
        assertEquals("https://10.0.0.5:8765", parsedUri?.serverUrl)
        assertEquals("tok-999", parsedUri?.token)

        val raw = PairingQrParser.parse("ONE_TIME_TOKEN_987654")
        assertNotNull(raw)
        assertNull(raw?.serverUrl)
        assertEquals("ONE_TIME_TOKEN_987654", raw?.token)

        assertNull(PairingQrParser.parse("   "))
    }

    @Test
    fun `pairing response parser handles multiple backend schemas without guessing blindly`() {
        val nestedBody = mapOf(
            "device" to mapOf("id" to "uuid-001", "name" to "Master Phone", "deviceType" to "master_android", "role" to "master"),
            "tokens" to mapOf("accessToken" to "jwt-abc-123", "expiresAt" to "2027-01-01T00:00:00Z")
        )
        val parsed = PairingResponseParser.parsePairingComplete(nestedBody, "Fallback")
        assertNotNull(parsed)
        assertEquals("uuid-001", parsed?.deviceId)
        assertEquals("jwt-abc-123", parsed?.accessToken)
        assertNull(parsed?.refreshToken)

        // Missing token must return null rather than fabricating a token
        val invalid = PairingResponseParser.parsePairingComplete(mapOf("deviceId" to "uuid-001"), "Fallback")
        assertNull(invalid)
    }

    @Test
    fun `reconnect policy grows exponentially with jitter and resets`() {
        val policy = ReconnectPolicy(
            initialDelayMs = 1_000L,
            maxDelayMs = 10_000L,
            multiplier = 2.0,
            jitterFraction = 0.2,
            random = Random(42)
        )
        val d1 = policy.nextDelayMs()
        val d2 = policy.nextDelayMs()
        val d3 = policy.nextDelayMs()
        val d6 = run {
            policy.nextDelayMs()
            policy.nextDelayMs()
            policy.nextDelayMs()
        }
        assertTrue(d1 in 800L..1_200L)
        assertTrue(d2 in 1_600L..2_400L)
        assertTrue(d3 in 3_200L..4_800L)
        assertTrue(d6 <= 10_000L)

        policy.reset()
        assertEquals(0, policy.currentAttempt)
    }

    @Test
    fun `call state transition mapper produces exact backend gateway event names`() {
        assertEquals("incoming", CallStateTransitionMapper.toBackendEventName(GatewayCallState.IDLE, GatewayCallState.RINGING))
        assertNull(CallStateTransitionMapper.toBackendEventName(GatewayCallState.INCOMING, GatewayCallState.RINGING))
        assertEquals("answered", CallStateTransitionMapper.toBackendEventName(GatewayCallState.RINGING, GatewayCallState.ACTIVE))
        assertEquals("ended", CallStateTransitionMapper.toBackendEventName(GatewayCallState.ACTIVE, GatewayCallState.DISCONNECTED))
        assertEquals("failed", CallStateTransitionMapper.toBackendEventName(GatewayCallState.DIALING, GatewayCallState.FAILED))
        assertNull(CallStateTransitionMapper.toBackendEventName(GatewayCallState.ACTIVE, GatewayCallState.ACTIVE))
    }

    @Test
    fun `audio capability checker truthfully reports privileged restriction on OnePlus CPH2467 Android 16`() {
        val unprivileged = AudioBridgeCapabilityChecker.evaluateStatus(
            recordAudioGranted = true,
            captureAudioOutputGranted = false,
            externalUsbAudioDetected = false,
            manufacturer = "OnePlus",
            model = "CPH2467",
            sdkInt = 36
        )
        assertEquals(AudioBridgeStatus.PRIVILEGED_ACCESS_REQUIRED, unprivileged.status)

        val usbAttached = AudioBridgeCapabilityChecker.evaluateStatus(
            recordAudioGranted = true,
            captureAudioOutputGranted = false,
            externalUsbAudioDetected = true,
            manufacturer = "OnePlus",
            model = "CPH2467",
            sdkInt = 36
        )
        assertEquals(AudioBridgeStatus.TESTING_REQUIRED, usbAttached.status)

        val usbNoMicPerm = AudioBridgeCapabilityChecker.evaluateStatus(
            recordAudioGranted = false,
            captureAudioOutputGranted = false,
            externalUsbAudioDetected = true,
            manufacturer = "OnePlus",
            model = "CPH2467",
            sdkInt = 36
        )
        assertEquals(AudioBridgeStatus.PERMISSION_REQUIRED, usbNoMicPerm.status)
    }

    @Test
    fun `gateway error mapper covers HTTP 401, 403, 404, 409, 413, 429, 501 and TLS errors`() {
        assertTrue(GatewayErrorMapper.fromHttpCode(401, "devices") is GatewayError.Unauthorized)
        assertTrue(GatewayErrorMapper.fromHttpCode(401, "devices", "token revoked") is GatewayError.DeviceRevoked)
        assertTrue(GatewayErrorMapper.fromHttpCode(403, "devices") is GatewayError.Forbidden)
        assertTrue(GatewayErrorMapper.fromHttpCode(404, "devices") is GatewayError.NotFound)
        assertTrue(GatewayErrorMapper.fromHttpCode(409, "pairing/complete") is GatewayError.Conflict)
        assertTrue(GatewayErrorMapper.fromHttpCode(413, "network/report") is GatewayError.PayloadTooLarge)
        assertTrue(GatewayErrorMapper.fromHttpCode(429, "heartbeat") is GatewayError.RateLimited)
        assertTrue(GatewayErrorMapper.fromHttpCode(501, "calling/dial") is GatewayError.NotImplemented)
        assertTrue(GatewayErrorMapper.fromThrowable(SSLHandshakeException("untrusted")) is GatewayError.TlsCertificateFailure)
    }

    @Test
    fun `log sanitizer redacts tokens, JWTs, private keys, and phone numbers`() {
        val raw = "Authorization: Bearer abc123SECRET token=pair_999 phone=+911234567890 jwt=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3OCJ9.signature12345"
        val clean = LogSanitizer.sanitize(raw)
        assertFalse(clean.contains("abc123SECRET"))
        assertFalse(clean.contains("pair_999"))
        assertFalse(clean.contains("+911234567890"))
        assertFalse(clean.contains("signature12345"))
        assertTrue(clean.contains("[REDACTED_TOKEN]"))
        assertTrue(clean.contains("[REDACTED_JWT]"))
        assertTrue(clean.contains("[PHONE_***90]"))
    }

    @Test
    fun `TLS URL validator blocks LAN HTTP and allows HTTPS or opted-in loopback dev`() {
        assertTrue(TlsUrlValidator.validate("http://192.168.137.1:8765", allowLoopbackHttpForDev = true) is UrlValidationResult.Invalid)
        assertTrue(TlsUrlValidator.validate("http://127.0.0.1:8765", allowLoopbackHttpForDev = false) is UrlValidationResult.Invalid)
        assertTrue(TlsUrlValidator.validate("http://127.0.0.1:8765", allowLoopbackHttpForDev = true) is UrlValidationResult.Valid)
        val https = TlsUrlValidator.validate("https://192.168.137.1:8765/", allowLoopbackHttpForDev = false)
        assertTrue(https is UrlValidationResult.Valid)
        assertEquals("https://192.168.137.1:8765/api/v1/", (https as UrlValidationResult.Valid).apiBaseUrl)
    }

    @Test
    fun `transport priority selects USB first when enabled`() {
        assertEquals(
            "usb",
            ConnectivityMonitor.selectActiveTransport(ConnectionPreference.USB_FIRST, true, true, false)
        )
        assertEquals(
            "wifi",
            ConnectivityMonitor.selectActiveTransport(ConnectionPreference.WIFI_PREFERRED, true, true, false)
        )
    }
}
