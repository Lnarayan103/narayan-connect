package com.example

import com.narayan.connect.gateway.audio.AudioBridgeCapabilityChecker
import com.narayan.connect.gateway.audio.AudioBridgeStatus
import com.narayan.connect.gateway.backend.BackendApiContract
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Verifies centralized backend v1.0.2 contract invariants and truthful audio
 * capability evaluation without requiring network artifact downloads during tests.
 */
class ExampleRobolectricTest {

    @Test
    fun `backend contract pins v1_0_2 base path and gateway command endpoints`() {
        assertEquals("1.0.2", BackendApiContract.BACKEND_VERSION)
        assertEquals("/api/v1", BackendApiContract.API_BASE_PATH)
        assertEquals("pairing/complete", BackendApiContract.Paths.PAIRING_COMPLETE)
        assertEquals("devices/{id}/heartbeat", BackendApiContract.Paths.DEVICE_HEARTBEAT)
        assertEquals("network/report", BackendApiContract.Paths.NETWORK_REPORT)
        assertEquals("calling/gateway-events", BackendApiContract.Paths.CALLING_GATEWAY_EVENTS)
        assertEquals("calling/status", BackendApiContract.Paths.CALLING_STATUS)
        assertEquals("calling/gateway-status", BackendApiContract.Paths.CALLING_GATEWAY_STATUS)
        assertEquals("calling/commands/pending", BackendApiContract.Paths.CALLING_COMMANDS_PENDING)
        assertEquals("calling/commands/{id}/ack", BackendApiContract.Paths.CALLING_COMMAND_ACK)
        assertEquals("gateway.command", BackendApiContract.SocketEvents.GATEWAY_COMMAND)
        assertTrue(BackendApiContract.UNVERIFIED_ASSUMPTIONS.isNotEmpty())
    }

    @Test
    fun `audio capability evaluation reports privileged restriction on OnePlus CPH2467`() {
        val eval = AudioBridgeCapabilityChecker.evaluateStatus(
            recordAudioGranted = true,
            captureAudioOutputGranted = false,
            externalUsbAudioDetected = false,
            manufacturer = "OnePlus",
            model = "CPH2467",
            sdkInt = 36
        )
        assertEquals(AudioBridgeStatus.PRIVILEGED_ACCESS_REQUIRED, eval.status)
    }
}
