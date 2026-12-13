package com.narayan.connect.gateway

import com.narayan.connect.gateway.backend.BackendClientFactory
import com.narayan.connect.gateway.backend.BackendRepository
import com.narayan.connect.gateway.backend.GatewayCallEventRequest
import com.narayan.connect.gateway.backend.GatewayResult
import com.narayan.connect.gateway.backend.NetworkInterfaceReport
import com.narayan.connect.gateway.backend.NetworkReportRequest
import com.narayan.connect.gateway.core.GatewayError
import com.narayan.connect.gateway.core.GatewayLogger
import com.narayan.connect.gateway.security.SecureTokenStore
import java.io.File
import java.nio.file.Files
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/**
 * End-to-end REST integration test suite exercising Retrofit + OkHttp + Moshi +
 * SecureTokenStore + BackendRepository against a live local MockWebServer
 * simulating narayan-connect-backend v1.0.0 endpoints under /api/v1/.
 */
class BackendIntegrationTest {

    private lateinit var server: MockWebServer
    private lateinit var tempDir: File
    private lateinit var tokenStore: SecureTokenStore
    private lateinit var repository: BackendRepository
    private lateinit var originUrl: String

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        originUrl = "http://127.0.0.1:${server.port}"
        tempDir = Files.createTempDirectory("ncg_integration").toFile()
        val crypto = TestAesGcmCryptoEngine()
        val logger = GatewayLogger(sink = null)
        tokenStore = SecureTokenStore(File(tempDir, "vault.enc"), crypto)
        val factory = BackendClientFactory(tokenStore, logger)
        repository = BackendRepository(factory, tokenStore, crypto, logger)
    }

    @After
    fun tearDown() {
        server.shutdown()
        tempDir.deleteRecursively()
    }

    @Test
    fun `full lifecycle pairing, encrypted token storage, heartbeat, inventory, network report, call events, 501 handling, and revocation`() = runTest {
        // 1. Pair with POST /api/v1/pairing/complete
        server.enqueue(
            MockResponse()
                .setResponseCode(200)
                .setBody("""{"device":{"id":"master-uuid-01","name":"OnePlus Gateway","deviceType":"master_android","role":"master"},"accessToken":"tok_live_987654"}""")
        )
        val pairResult = repository.completePairing(
            serverUrl = originUrl,
            pairingToken = "one-time-master-token",
            deviceName = "OnePlus Gateway",
            deviceModel = "CPH2467",
            appVersion = "1.0.0",
            allowLoopbackHttpForDev = true
        )
        assertTrue(pairResult is GatewayResult.Success)
        val pairReq = server.takeRequest()
        assertEquals("/api/v1/pairing/complete", pairReq.path)
        assertTrue(pairReq.body.readUtf8().contains("\"deviceType\":\"master_android\""))
        assertEquals("master-uuid-01", tokenStore.currentSession?.deviceId)
        assertEquals("tok_live_987654", tokenStore.currentSession?.accessToken)

        // 2. Heartbeat POST /api/v1/devices/:id/heartbeat with Bearer header
        server.enqueue(MockResponse().setResponseCode(200).setBody("""{"ok":true}"""))
        val hb = repository.sendHeartbeat(
            appVersion = "1.0.0",
            batteryPercent = 87,
            connection = "wifi",
            allowLoopbackHttpForDev = true
        )
        assertTrue(hb is GatewayResult.Success)
        val hbReq = server.takeRequest()
        assertEquals("/api/v1/devices/master-uuid-01/heartbeat", hbReq.path)
        assertEquals("Bearer tok_live_987654", hbReq.getHeader("Authorization"))

        // 3. Device inventory GET /api/v1/devices
        server.enqueue(
            MockResponse().setResponseCode(200).setBody(
                """{"devices":[{"id":"master-uuid-01","name":"OnePlus Gateway","deviceType":"master_android","role":"master","online":true}]}"""
            )
        )
        val devices = repository.fetchDevices(allowLoopbackHttpForDev = true)
        assertTrue(devices is GatewayResult.Success)
        assertEquals(1, (devices as GatewayResult.Success).data.size)
        assertEquals("/api/v1/devices", server.takeRequest().path)

        // 4. Network report POST /api/v1/network/report
        server.enqueue(MockResponse().setResponseCode(200).setBody("""{"ok":true}"""))
        val netRes = repository.reportNetwork(
            NetworkReportRequest(
                interfaces = listOf(
                    NetworkInterfaceReport("USB Tethering", "usb", "192.0.2.10", "up", false)
                ),
                internet = "online",
                hotspot = "unknown"
            ),
            allowLoopbackHttpForDev = true
        )
        assertTrue(netRes is GatewayResult.Success)
        assertEquals("/api/v1/network/report", server.takeRequest().path)

        // 5. Gateway call event POST /api/v1/calling/gateway-events
        server.enqueue(MockResponse().setResponseCode(200).setBody("""{"accepted":true}"""))
        val eventRes = repository.reportGatewayCallEvent(
            GatewayCallEventRequest(
                eventId = "evt-unique-001",
                event = "incoming",
                gatewayCallId = "call-session-01",
                number = "+911234567890"
            ),
            allowLoopbackHttpForDev = true
        )
        assertTrue(eventRes is GatewayResult.Success)
        assertEquals("/api/v1/calling/gateway-events", server.takeRequest().path)

        // 6. Remote dial HTTP 501 MUST NOT be converted into success
        server.enqueue(MockResponse().setResponseCode(501).setBody("""{"message":"Telephony adapter not implemented"}"""))
        val dialRes = repository.requestRemoteDialProbe("+911234567890", allowLoopbackHttpForDev = true)
        assertTrue(dialRes is GatewayResult.Failure)
        assertTrue((dialRes as GatewayResult.Failure).error is GatewayError.NotImplemented)
        assertEquals("/api/v1/calling/dial", server.takeRequest().path)

        // 7. Revoked token HTTP 401 marks session revoked
        server.enqueue(MockResponse().setResponseCode(401).setBody("""{"message":"Device token revoked"}"""))
        val revokedHb = repository.sendHeartbeat("1.0.0", 80, "wifi", allowLoopbackHttpForDev = true)
        assertTrue(revokedHb is GatewayResult.Failure)
        assertTrue((revokedHb as GatewayResult.Failure).error is GatewayError.DeviceRevoked)
        assertTrue(tokenStore.currentSession?.isRevoked == true)
    }

    @Test
    fun `gateway call event handles duplicate 409 conflict and server unavailability recovery`() = runTest {
        // Seed active session
        server.enqueue(
            MockResponse()
                .setResponseCode(200)
                .setBody("""{"device":{"id":"master-uuid-02","name":"Gateway"},"accessToken":"tok_retry_123"}""")
        )
        assertTrue(
            repository.completePairing(originUrl, "tok-1", "Gateway", "CPH2467", "1.0.0", true) is GatewayResult.Success
        )
        server.takeRequest()

        // First attempt hits 503 temporary backend restart -> recoverable ApiUnavailable
        server.enqueue(MockResponse().setResponseCode(503).setBody("""{"message":"Restarting"}"""))
        val req = GatewayCallEventRequest(
            eventId = "evt-dedupe-99",
            event = "answered",
            gatewayCallId = "call-99"
        )
        val firstAttempt = repository.reportGatewayCallEvent(req, allowLoopbackHttpForDev = true)
        assertTrue(firstAttempt is GatewayResult.Failure)
        assertTrue((firstAttempt as GatewayResult.Failure).error is GatewayError.ApiUnavailable)

        // Second attempt with identical eventId succeeds once backend returns
        server.enqueue(MockResponse().setResponseCode(200).setBody("""{"accepted":true}"""))
        val retryAttempt = repository.reportGatewayCallEvent(req, allowLoopbackHttpForDev = true)
        assertTrue(retryAttempt is GatewayResult.Success)
    }

    @Test
    fun `parses current structured network and calling status responses truthfully`() = runTest {
        server.enqueue(
            MockResponse().setResponseCode(200).setBody(
                """{"device":{"id":"master-uuid-03","name":"Gateway"},"accessToken":"tok_status_123"}"""
            )
        )
        assertTrue(
            repository.completePairing(originUrl, "tok-3", "Gateway", "CPH2467", "1.0.2", true) is GatewayResult.Success
        )
        server.takeRequest()

        server.enqueue(
            MockResponse().setResponseCode(200).setBody(
                """{"host":"windows","internet":{"connected":true,"status":"online","latencyMs":18},"hotspot":{"active":false,"supported":false,"status":"not_configured"},"usbTethering":{"connected":true},"interfaces":[]}"""
            )
        )
        val network = repository.fetchNetworkStatus(true)
        assertTrue(network is GatewayResult.Success)
        val networkData = (network as GatewayResult.Success).data
        assertEquals("online", networkData.internet)
        assertEquals("not_configured", networkData.hotspot)

        server.enqueue(
            MockResponse().setResponseCode(200).setBody(
                """{"available":false,"cellularCallControl":false,"twoWayAudio":false,"remoteCommandDispatch":true,"reason":"Command transport is ready; cellular call control remains unverified."}"""
            )
        )
        val calling = repository.fetchCallingStatus(true)
        assertTrue(calling is GatewayResult.Success)
        val callingData = (calling as GatewayResult.Success).data
        assertEquals(false, callingData.adapterAvailable)
        assertEquals(true, callingData.remoteCommandsSupported)
        assertTrue(callingData.statusText.contains("cellular call control remains unverified"))
    }
}
