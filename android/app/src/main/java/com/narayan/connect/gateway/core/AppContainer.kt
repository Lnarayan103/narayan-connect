package com.narayan.connect.gateway.core

import android.app.Application
import android.content.Context
import com.example.BuildConfig
import com.narayan.connect.gateway.audio.AudioBridgeCapabilityChecker
import com.narayan.connect.gateway.audio.AudioDiagnosticRunner
import com.narayan.connect.gateway.backend.BackendClientFactory
import com.narayan.connect.gateway.backend.BackendRepository
import com.narayan.connect.gateway.backend.BackendV1UnsupportedCommandDispatcher
import com.narayan.connect.gateway.backend.GatewaySocketClient
import com.narayan.connect.gateway.connectivity.ConnectivityMonitor
import com.narayan.connect.gateway.gateway.GatewayCoordinator
import com.narayan.connect.gateway.security.AndroidKeystoreCryptoEngine
import com.narayan.connect.gateway.security.PermissionManager
import com.narayan.connect.gateway.security.SecureTokenStore
import com.narayan.connect.gateway.telephony.CallEventSynchronizer
import com.narayan.connect.gateway.telephony.NativeCallController
import com.narayan.connect.gateway.telephony.SimInfoProvider
import java.io.File

/**
 * Clean constructor-injection dependency container for Narayan Connect Gateway.
 */
class AppContainer(context: Context) {
    private val appContext = context.applicationContext

    val database: GatewayDatabase = GatewayDatabase.build(appContext)
    val logger: GatewayLogger = GatewayLogger(RoomGatewayLogSink(database.logDao()))
    val settingsStore: AppSettingsStore = AppSettingsStore(appContext)
    val cryptoEngine: AndroidKeystoreCryptoEngine = AndroidKeystoreCryptoEngine()
    val tokenStore: SecureTokenStore = SecureTokenStore(
        vaultFile = File(appContext.noBackupFilesDir, "narayan_gateway_vault.enc"),
        cryptoEngine = cryptoEngine
    )
    val permissionManager: PermissionManager = PermissionManager(appContext)

    val backendClientFactory: BackendClientFactory = BackendClientFactory(tokenStore, logger)
    val backendRepository: BackendRepository = BackendRepository(
        clientFactory = backendClientFactory,
        tokenStore = tokenStore,
        cryptoEngine = cryptoEngine,
        logger = logger
    )
    val socketClient: GatewaySocketClient = GatewaySocketClient(
        clientFactory = backendClientFactory,
        tokenStore = tokenStore,
        logger = logger
    )
    val remoteCommandDispatcher = BackendV1UnsupportedCommandDispatcher()

    val connectivityMonitor: ConnectivityMonitor = ConnectivityMonitor(appContext, logger)
    val simInfoProvider: SimInfoProvider = SimInfoProvider(appContext, permissionManager, logger)
    val audioCapabilityChecker: AudioBridgeCapabilityChecker = AudioBridgeCapabilityChecker(appContext, permissionManager)
    val audioDiagnosticRunner: AudioDiagnosticRunner = AudioDiagnosticRunner(logger)

    lateinit var callEventSynchronizer: CallEventSynchronizer
        private set
    lateinit var callController: NativeCallController
        private set
    lateinit var gatewayCoordinator: GatewayCoordinator
        private set

    init {
        var allowLoopbackLambda: () -> Boolean = { false }
        callEventSynchronizer = CallEventSynchronizer(
            pendingDao = database.pendingCallEventDao(),
            backendRepository = backendRepository,
            cryptoEngine = cryptoEngine,
            logger = logger,
            allowLoopbackProvider = { allowLoopbackLambda() }
        )
        callController = NativeCallController(
            context = appContext,
            permissionManager = permissionManager,
            eventSynchronizer = callEventSynchronizer,
            logger = logger
        )
        gatewayCoordinator = GatewayCoordinator(
            appVersion = BuildConfig.VERSION_NAME,
            settingsStore = settingsStore,
            tokenStore = tokenStore,
            backendRepository = backendRepository,
            socketClient = socketClient,
            connectivityMonitor = connectivityMonitor,
            simInfoProvider = simInfoProvider,
            callController = callController,
            callEventSynchronizer = callEventSynchronizer,
            logger = logger
        )
        allowLoopbackLambda = { gatewayCoordinator.allowLoopbackHttpForDev() }
    }
}

class NarayanGatewayApplication : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
        container.logger.i("App", "Narayan Connect Gateway v${BuildConfig.VERSION_NAME} initialized.")
    }
}
