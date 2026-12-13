package com.narayan.connect.gateway.ui

import android.content.Context
import android.os.Build
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.example.BuildConfig
import com.narayan.connect.gateway.audio.AudioBridgeCapabilityReport
import com.narayan.connect.gateway.audio.AudioBridgeProvider
import com.narayan.connect.gateway.audio.AudioBridgeProviderFactory
import com.narayan.connect.gateway.audio.AudioDiagnosticResult
import com.narayan.connect.gateway.backend.GatewayResult
import com.narayan.connect.gateway.backend.PairingQrParser
import com.narayan.connect.gateway.connectivity.ConnectivitySnapshot
import com.narayan.connect.gateway.core.AppContainer
import com.narayan.connect.gateway.core.ConnectionPreference
import com.narayan.connect.gateway.core.GatewayLogEntity
import com.narayan.connect.gateway.core.GatewaySettings
import com.narayan.connect.gateway.core.ThemeMode
import com.narayan.connect.gateway.gateway.GatewayForegroundService
import com.narayan.connect.gateway.gateway.GatewayRuntimeState
import com.narayan.connect.gateway.security.AuthSession
import com.narayan.connect.gateway.security.GatewayPermissionSnapshot
import com.narayan.connect.gateway.telephony.ActiveCallSession
import com.narayan.connect.gateway.telephony.CallActionResult
import com.narayan.connect.gateway.telephony.SimSnapshot
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class PairingUiState(
    val serverUrlInput: String = "",
    val usernameInput: String = "",
    val passwordInput: String = "",
    val tokenInput: String = "",
    val deviceNameInput: String = "Narayan Android Gateway",
    val expiresAtHint: String? = null,
    val isPairingInProgress: Boolean = false,
    val lastPairingMessage: String? = null,
    val lastPairingWasError: Boolean = false
)

data class GatewayUiState(
    val settings: GatewaySettings = GatewaySettings(),
    val session: AuthSession? = null,
    val runtime: GatewayRuntimeState = GatewayRuntimeState(),
    val connectivity: ConnectivitySnapshot = ConnectivitySnapshot(),
    val sim: SimSnapshot = SimSnapshot(),
    val activeCall: ActiveCallSession = ActiveCallSession(),
    val audioReport: AudioBridgeCapabilityReport? = null,
    val audioProvider: AudioBridgeProvider? = null,
    val audioDiagnostic: AudioDiagnosticResult? = null,
    val isRunningAudioProbe: Boolean = false,
    val permissions: GatewayPermissionSnapshot? = null,
    val logs: List<GatewayLogEntity> = emptyList(),
    val pendingCallEventsCount: Int = 0,
    val pairing: PairingUiState = PairingUiState(),
    val dialNumberInput: String = "",
    val selectedSimSlot: Int = 0,
    val statusBanner: String? = null,
    val deviceModelLabel: String = "${Build.MANUFACTURER} ${Build.MODEL}",
    val androidVersionLabel: String = "Android ${Build.VERSION.RELEASE} (SDK ${Build.VERSION.SDK_INT})",
    val appVersion: String = BuildConfig.VERSION_NAME
)

class GatewayViewModel(
    private val appContext: Context,
    private val container: AppContainer
) : ViewModel() {

    private val _pairingState = MutableStateFlow(PairingUiState())
    private val _dialNumber = MutableStateFlow("")
    private val _selectedSimSlot = MutableStateFlow(0)
    private val _permissions = MutableStateFlow(container.permissionManager.snapshot())
    private val _audioReport = MutableStateFlow(container.audioCapabilityChecker.inspect())
    private val _audioDiagnostic = MutableStateFlow<AudioDiagnosticResult?>(null)
    private val _isRunningAudioProbe = MutableStateFlow(false)
    private val _statusBanner = MutableStateFlow<String?>(null)

    private val coreFlows = combine(
        container.settingsStore.settingsFlow,
        container.tokenStore.sessionFlow,
        container.gatewayCoordinator.runtimeState,
        container.connectivityMonitor.snapshot,
        container.simInfoProvider.snapshot
    ) { settings, session, runtime, conn, sim ->
        CoreBundle(settings, session, runtime, conn, sim)
    }

    private val hardwareFlows = combine(
        container.callController.activeCall,
        _audioReport,
        _permissions,
        container.database.logDao().observeLatest(250),
        container.callEventSynchronizer.pendingCountFlow
    ) { call, audio, perms, logs, pendingCount ->
        HardwareBundle(call, audio, perms, logs, pendingCount)
    }

    private val interactionFlows = combine(
        _pairingState,
        _dialNumber,
        _selectedSimSlot,
        _audioDiagnostic,
        _isRunningAudioProbe,
        _statusBanner
    ) { arr ->
        InteractionBundle(
            pairing = arr[0] as PairingUiState,
            dialNumber = arr[1] as String,
            selectedSim = arr[2] as Int,
            audioDiag = arr[3] as AudioDiagnosticResult?,
            runningProbe = arr[4] as Boolean,
            banner = arr[5] as String?
        )
    }

    val uiState: StateFlow<GatewayUiState> = combine(
        coreFlows,
        hardwareFlows,
        interactionFlows
    ) { core, hw, ui ->
        val syncedUrl = ui.pairing.serverUrlInput.ifBlank {
            core.session?.serverUrl ?: core.settings.serverUrl
        }
        GatewayUiState(
            settings = core.settings,
            session = core.session,
            runtime = core.runtime,
            connectivity = core.conn,
            sim = core.sim,
            activeCall = hw.call,
            audioReport = hw.audio,
            audioProvider = AudioBridgeProviderFactory.selectProvider(hw.audio),
            audioDiagnostic = ui.audioDiag,
            isRunningAudioProbe = ui.runningProbe,
            permissions = hw.perms,
            logs = hw.logs,
            pendingCallEventsCount = hw.pendingCount,
            pairing = ui.pairing.copy(serverUrlInput = syncedUrl),
            dialNumberInput = ui.dialNumber,
            selectedSimSlot = ui.selectedSim,
            statusBanner = ui.banner
        )
    }.stateIn(
        scope = viewModelScope,
        started = SharingStarted.WhileSubscribed(5_000),
        initialValue = GatewayUiState(
            audioReport = _audioReport.value,
            audioProvider = AudioBridgeProviderFactory.selectProvider(_audioReport.value),
            permissions = _permissions.value
        )
    )

    init {
        refreshLocalTelemetry()
    }

    fun clearBanner() {
        _statusBanner.value = null
    }

    fun prefillDialNumber(number: String) {
        if (number.isNotBlank()) {
            _dialNumber.value = number
        }
    }

    fun refreshLocalTelemetry() {
        _permissions.value = container.permissionManager.snapshot()
        container.connectivityMonitor.refresh()
        container.simInfoProvider.refresh()
        container.callController.refreshSupportedControls()
        if (_permissions.value.readPhoneState) {
            container.callController.startMonitoring()
        }
        _audioReport.value = container.audioCapabilityChecker.inspect()
    }

    fun refreshBackendTelemetry() {
        refreshLocalTelemetry()
        viewModelScope.launch {
            container.gatewayCoordinator.sendSingleHeartbeatAndNetworkReport()
            container.gatewayCoordinator.syncAllBackendSnapshots()
        }
    }

    fun startGatewayService() {
        runCatching {
            GatewayForegroundService.start(appContext)
            _statusBanner.value = "Gateway foreground service started."
        }.onFailure {
            container.logger.e("Service", "Failed to start foreground service", it)
            _statusBanner.value = "Could not start gateway service: ${it.message}"
        }
    }

    fun stopGatewayService() {
        GatewayForegroundService.stop(appContext)
        container.gatewayCoordinator.stopGatewaySession()
        _statusBanner.value = "Gateway stopped. It will not restart automatically."
    }

    fun reconnectBackend() {
        container.gatewayCoordinator.reconnectNow()
        _statusBanner.value = "Attempting reconnection to Windows PC backend..."
    }

    fun probeBackendReachability(urlOverride: String? = null) {
        val target = (urlOverride ?: uiState.value.settings.serverUrl.ifBlank { uiState.value.session?.serverUrl.orEmpty() }).trim()
        viewModelScope.launch {
            when (val res = container.gatewayCoordinator.probeReachability(target)) {
                is GatewayResult.Success -> _statusBanner.value = "Backend check: ${res.data}"
                is GatewayResult.Failure -> _statusBanner.value = res.error.userMessage
            }
        }
    }


    fun updateLoginUsername(value: String) {
        _pairingState.update { it.copy(usernameInput = value, lastPairingMessage = null) }
    }

    fun updateLoginPassword(value: String) {
        _pairingState.update { it.copy(passwordInput = value, lastPairingMessage = null) }
    }

    fun submitMasterLogin() {
        val current = _pairingState.value
        viewModelScope.launch {
            _pairingState.update { it.copy(isPairingInProgress = true, lastPairingMessage = null) }
            val result = container.backendRepository.login(
                username = current.usernameInput,
                password = current.passwordInput,
                deviceName = current.deviceNameInput,
                deviceModel = Build.MODEL.orEmpty().ifBlank { "Android" },
                appVersion = BuildConfig.VERSION_NAME
            )
            when (result) {
                is GatewayResult.Success -> {
                    _pairingState.update { it.copy(passwordInput = "", isPairingInProgress = false,
                        lastPairingMessage = "Signed in as Master (" + result.data.deviceId + ").", lastPairingWasError = false) }
                    _statusBanner.value = "Master account authenticated. Session saved in Android Keystore."
                    container.gatewayCoordinator.reconnectNow()
                }
                is GatewayResult.Failure -> _pairingState.update { it.copy(passwordInput = "", isPairingInProgress = false,
                    lastPairingMessage = result.error.userMessage, lastPairingWasError = true) }
            }
        }
    }

    // --- Pairing (legacy provisioning) ---
    fun updatePairingServerUrl(value: String) {
        _pairingState.update { it.copy(serverUrlInput = value, lastPairingMessage = null) }
    }

    fun updatePairingToken(value: String) {
        _pairingState.update { it.copy(tokenInput = value, lastPairingMessage = null) }
    }

    fun updatePairingDeviceName(value: String) {
        _pairingState.update { it.copy(deviceNameInput = value) }
    }

    fun onQrScanned(rawContent: String): Boolean {
        val parsed = PairingQrParser.parse(rawContent) ?: return false
        _pairingState.update {
            it.copy(
                serverUrlInput = parsed.serverUrl ?: it.serverUrlInput,
                tokenInput = parsed.token,
                expiresAtHint = parsed.expiresAtIso,
                lastPairingMessage = "QR payload loaded. Verify server URL and tap Complete Pairing.",
                lastPairingWasError = false
            )
        }
        container.logger.i("Pairing", "Scanned pairing QR code successfully (token redacted).")
        return true
    }

    fun submitPairing() {
        val current = _pairingState.value
        val serverUrl = current.serverUrlInput.ifBlank { uiState.value.settings.serverUrl }.trim()
        viewModelScope.launch {
            _pairingState.update { it.copy(isPairingInProgress = true, lastPairingMessage = null) }
            container.settingsStore.updateServerUrl(serverUrl)

            val result = container.backendRepository.completePairing(
                serverUrl = serverUrl,
                pairingToken = current.tokenInput,
                deviceName = current.deviceNameInput,
                deviceModel = Build.MODEL.orEmpty().ifBlank { "Android" },
                appVersion = BuildConfig.VERSION_NAME,
                allowLoopbackHttpForDev = uiState.value.settings.allowLoopbackHttpForDev
            )
            when (result) {
                is GatewayResult.Success -> {
                    _pairingState.update {
                        it.copy(
                            tokenInput = "", // Clear one-time pairing token from memory immediately
                            isPairingInProgress = false,
                            lastPairingMessage = "Paired as ${result.data.deviceType} (${result.data.deviceId}).",
                            lastPairingWasError = false
                        )
                    }
                    _statusBanner.value = "Device paired and token stored in Android Keystore."
                    container.gatewayCoordinator.reconnectNow()
                }
                is GatewayResult.Failure -> {
                    _pairingState.update {
                        it.copy(
                            isPairingInProgress = false,
                            lastPairingMessage = result.error.userMessage,
                            lastPairingWasError = true
                        )
                    }
                }
            }
        }
    }

    // --- Dialing & Native Call Controls ---
    fun appendDialDigit(digit: String) {
        if (_dialNumber.value.length < 24) {
            _dialNumber.value += digit
        }
    }

    fun backspaceDialDigit() {
        if (_dialNumber.value.isNotEmpty()) {
            _dialNumber.value = _dialNumber.value.dropLast(1)
        }
    }

    fun setDialNumber(value: String) {
        _dialNumber.value = value.filter { it.isDigit() || it in setOf('+', '*', '#', ' ', '-') }.take(24)
    }

    fun selectSimSlot(slotIndex: Int) {
        _selectedSimSlot.value = slotIndex
        val matchingSub = uiState.value.sim.sims.firstOrNull { it.slotIndex == slotIndex }?.subscriptionId
        viewModelScope.launch {
            container.settingsStore.updatePreferredSimSubId(matchingSub)
        }
    }

    fun placeNativeCall() {
        val result = container.callController.placeNativeOutgoingCall(
            rawNumber = _dialNumber.value,
            selectedSlotIndex = _selectedSimSlot.value
        )
        handleCallActionResult(result)
    }

    fun testRemoteDialBackend501() {
        val num = _dialNumber.value.ifBlank { "+910000000000" }
        viewModelScope.launch {
            when (val res = container.backendRepository.requestRemoteDialProbe(
                number = num,
                allowLoopbackHttpForDev = uiState.value.settings.allowLoopbackHttpForDev
            )) {
                is GatewayResult.Success -> _statusBanner.value = "Backend accepted remote dial request."
                is GatewayResult.Failure -> _statusBanner.value = res.error.userMessage
            }
        }
    }

    fun answerCall() = handleCallActionResult(container.callController.answerIncomingCall())
    fun rejectCall() = handleCallActionResult(container.callController.rejectIncomingCall())
    fun endCall() = handleCallActionResult(container.callController.endActiveCall())
    fun toggleMute() = handleCallActionResult(container.callController.toggleMute())
    fun toggleSpeaker() = handleCallActionResult(container.callController.toggleSpeaker())

    private fun handleCallActionResult(result: CallActionResult) {
        when (result) {
            is CallActionResult.Executed -> _statusBanner.value = result.message
            is CallActionResult.Failed -> _statusBanner.value = result.error.userMessage
        }
    }

    // --- Audio Bridge ---
    fun runAudioDiagnosticProbe() {
        val granted = container.permissionManager.snapshot().recordAudio
        viewModelScope.launch {
            _isRunningAudioProbe.value = true
            _audioReport.value = container.audioCapabilityChecker.inspect()
            _audioDiagnostic.value = container.audioDiagnosticRunner.runLocalMicHardwareProbe(granted)
            _isRunningAudioProbe.value = false
        }
    }

    // --- Logs & Settings ---
    fun clearLogs() {
        viewModelScope.launch {
            container.database.logDao().clearAll()
            container.logger.i("Logs", "Gateway logs cleared by user.")
        }
    }

    fun saveServerUrl(url: String) {
        viewModelScope.launch {
            container.settingsStore.updateServerUrl(url)
            _pairingState.update { it.copy(serverUrlInput = url) }
            _statusBanner.value = "Server URL saved."
        }
    }

    fun setAutoReconnect(enabled: Boolean) {
        viewModelScope.launch { container.settingsStore.updateAutoReconnect(enabled) }
    }

    fun setAutoStartOnBoot(enabled: Boolean) {
        viewModelScope.launch {
            container.settingsStore.updateAutoStartOnBoot(enabled)
            container.logger.i("Settings", "Auto-start on boot set to $enabled by user.")
        }
    }

    fun setAllowLoopbackHttpForDev(allowed: Boolean) {
        viewModelScope.launch { container.settingsStore.updateAllowLoopbackHttpForDev(allowed) }
    }

    fun setConnectionPreference(pref: ConnectionPreference) {
        viewModelScope.launch { container.settingsStore.updateConnectionPreference(pref) }
    }

    fun setThemeMode(mode: ThemeMode) {
        viewModelScope.launch { container.settingsStore.updateThemeMode(mode) }
    }

    fun disconnectDevice() {
        stopGatewayService()
        container.socketClient.disconnect(clearReconnect = true)
        _statusBanner.value = "Disconnected from Windows PC backend."
    }

    fun logoutAndClearCredentials() {
        viewModelScope.launch {
            stopGatewayService()
            container.backendRepository.logout(uiState.value.settings.allowLoopbackHttpForDev)
            container.database.pendingCallEventDao().clearAll()
            _statusBanner.value = "Logged out and wiped Keystore credentials."
        }
    }

    fun createDefaultDialerIntent() = container.permissionManager.createRequestDefaultDialerIntent()

    private data class CoreBundle(
        val settings: GatewaySettings,
        val session: AuthSession?,
        val runtime: GatewayRuntimeState,
        val conn: ConnectivitySnapshot,
        val sim: SimSnapshot
    )

    private data class HardwareBundle(
        val call: ActiveCallSession,
        val audio: AudioBridgeCapabilityReport,
        val perms: GatewayPermissionSnapshot,
        val logs: List<GatewayLogEntity>,
        val pendingCount: Int
    )

    private data class InteractionBundle(
        val pairing: PairingUiState,
        val dialNumber: String,
        val selectedSim: Int,
        val audioDiag: AudioDiagnosticResult?,
        val runningProbe: Boolean,
        val banner: String?
    )

    class Factory(
        private val context: Context,
        private val container: AppContainer
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            return GatewayViewModel(context.applicationContext, container) as T
        }
    }
}
