package com.narayan.connect.gateway.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Call
import androidx.compose.material.icons.rounded.Dashboard
import androidx.compose.material.icons.rounded.GraphicEq
import androidx.compose.material.icons.rounded.Lan
import androidx.compose.material.icons.rounded.QrCodeScanner
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.SimCard
import androidx.compose.material.icons.rounded.Terminal
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationRail
import androidx.compose.material3.NavigationRailItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.example.R
import com.example.ui.theme.NarayanGatewayTheme
import com.narayan.connect.gateway.ui.screens.AudioBridgeScreen
import com.narayan.connect.gateway.ui.screens.CallingScreen
import com.narayan.connect.gateway.ui.screens.ConnectivityScreen
import com.narayan.connect.gateway.ui.screens.DashboardScreen
import com.narayan.connect.gateway.ui.screens.DevicePairingScreen
import com.narayan.connect.gateway.ui.screens.GatewayLogsScreen
import com.narayan.connect.gateway.ui.screens.SettingsScreen
import com.narayan.connect.gateway.ui.screens.SimManagerScreen

object GatewayRoutes {
    const val DASHBOARD = "dashboard"
    const val SIM_MANAGER = "sim_manager"
    const val CALLING = "calling"
    const val AUDIO_BRIDGE = "audio_bridge"
    const val CONNECTIVITY = "connectivity"
    const val PAIRING = "pairing"
    const val LOGS = "logs"
    const val SETTINGS = "settings"
}

private data class NavItem(
    val route: String,
    val label: String,
    val icon: ImageVector
)

private val PrimaryBottomNavItems = listOf(
    NavItem(GatewayRoutes.DASHBOARD, "Dashboard", Icons.Rounded.Dashboard),
    NavItem(GatewayRoutes.CALLING, "Calling", Icons.Rounded.Call),
    NavItem(GatewayRoutes.CONNECTIVITY, "Network", Icons.Rounded.Lan),
    NavItem(GatewayRoutes.PAIRING, "Account", Icons.Rounded.QrCodeScanner)
)

private val AllRailNavItems = listOf(
    NavItem(GatewayRoutes.DASHBOARD, "Dashboard", Icons.Rounded.Dashboard),
    NavItem(GatewayRoutes.SIM_MANAGER, "SIMs", Icons.Rounded.SimCard),
    NavItem(GatewayRoutes.CALLING, "Calling", Icons.Rounded.Call),
    NavItem(GatewayRoutes.AUDIO_BRIDGE, "Audio", Icons.Rounded.GraphicEq),
    NavItem(GatewayRoutes.CONNECTIVITY, "Network", Icons.Rounded.Lan),
    NavItem(GatewayRoutes.PAIRING, "Account", Icons.Rounded.QrCodeScanner),
    NavItem(GatewayRoutes.LOGS, "Logs", Icons.Rounded.Terminal),
    NavItem(GatewayRoutes.SETTINGS, "Settings", Icons.Rounded.Settings)
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NarayanGatewayApp(
    viewModel: GatewayViewModel
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val navController = rememberNavController()
    val snackbarHostState = remember { SnackbarHostState() }
    val backStackEntry by navController.currentBackStackEntryAsState()
    val currentRoute = backStackEntry?.destination?.route ?: GatewayRoutes.DASHBOARD

    LaunchedEffect(uiState.session?.deviceId) {
        val destination = if (uiState.session == null) GatewayRoutes.PAIRING else GatewayRoutes.DASHBOARD
        if (currentRoute != destination) {
            navController.navigate(destination) {
                popUpTo(navController.graph.findStartDestination().id) { inclusive = false }
                launchSingleTop = true
            }
        }
    }

    LaunchedEffect(uiState.statusBanner) {
        val msg = uiState.statusBanner
        if (!msg.isNullOrBlank()) {
            snackbarHostState.showSnackbar(msg)
            viewModel.clearBanner()
        }
    }

    fun navigateTopLevel(route: String) {
        navController.navigate(route) {
            popUpTo(navController.graph.findStartDestination().id) {
                saveState = true
            }
            launchSingleTop = true
            restoreState = true
        }
    }

    val screenTitle = when (currentRoute) {
        GatewayRoutes.DASHBOARD -> "Narayan Connect Gateway"
        GatewayRoutes.SIM_MANAGER -> "SIM Manager"
        GatewayRoutes.CALLING -> "Cellular Calling"
        GatewayRoutes.AUDIO_BRIDGE -> "Audio Bridge"
        GatewayRoutes.CONNECTIVITY -> "Connectivity"
        GatewayRoutes.PAIRING -> "Device Pairing"
        GatewayRoutes.LOGS -> "Gateway Logs"
        GatewayRoutes.SETTINGS -> "Settings"
        else -> "Narayan Connect Gateway"
    }

    val isSecondaryPhoneScreen = currentRoute in setOf(
        GatewayRoutes.SIM_MANAGER,
        GatewayRoutes.AUDIO_BRIDGE,
        GatewayRoutes.LOGS,
        GatewayRoutes.SETTINGS
    )

    NarayanGatewayTheme(themeMode = uiState.settings.themeMode) {
        BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
            val useNavigationRail = maxWidth >= 600.dp

            Row(modifier = Modifier.fillMaxSize()) {
                if (useNavigationRail) {
                    NavigationRail(
                        containerColor = MaterialTheme.colorScheme.surface,
                        modifier = Modifier.fillMaxHeight()
                    ) {
                        AllRailNavItems.forEach { item ->
                            NavigationRailItem(
                                selected = currentRoute == item.route,
                                onClick = { navigateTopLevel(item.route) },
                                icon = { Icon(item.icon, contentDescription = item.label) },
                                label = { Text(item.label, style = MaterialTheme.typography.labelSmall) },
                                modifier = Modifier.testTag("rail_${item.route}")
                            )
                        }
                    }
                }

                Scaffold(
                    contentWindowInsets = WindowInsets.safeDrawing,
                    containerColor = MaterialTheme.colorScheme.background,
                    snackbarHost = { SnackbarHost(hostState = snackbarHostState) },
                    topBar = {
                        TopAppBar(
                            title = {
                                Text(
                                    text = screenTitle,
                                    style = MaterialTheme.typography.titleLarge
                                )
                            },
                            navigationIcon = {
                                if (!useNavigationRail && isSecondaryPhoneScreen) {
                                    IconButton(
                                        onClick = { navController.popBackStack() },
                                        modifier = Modifier.testTag("top_bar_back_button")
                                    ) {
                                        Icon(
                                            Icons.AutoMirrored.Rounded.ArrowBack,
                                            contentDescription = stringResource(R.string.cd_navigate_back)
                                        )
                                    }
                                }
                            },
                            actions = {
                                if (!useNavigationRail) {
                                    IconButton(
                                        onClick = { navigateTopLevel(GatewayRoutes.LOGS) },
                                        modifier = Modifier.testTag("top_bar_logs_button")
                                    ) {
                                        Icon(
                                            Icons.Rounded.Terminal,
                                            contentDescription = stringResource(R.string.cd_open_logs)
                                        )
                                    }
                                    IconButton(
                                        onClick = { navigateTopLevel(GatewayRoutes.SETTINGS) },
                                        modifier = Modifier.testTag("top_bar_settings_button")
                                    ) {
                                        Icon(
                                            Icons.Rounded.Settings,
                                            contentDescription = stringResource(R.string.cd_open_settings)
                                        )
                                    }
                                }
                            },
                            colors = TopAppBarDefaults.topAppBarColors(
                                containerColor = MaterialTheme.colorScheme.background,
                                titleContentColor = MaterialTheme.colorScheme.onBackground
                            )
                        )
                    },
                    bottomBar = {
                        if (!useNavigationRail) {
                            NavigationBar(containerColor = MaterialTheme.colorScheme.surface) {
                                PrimaryBottomNavItems.forEach { item ->
                                    NavigationBarItem(
                                        selected = currentRoute == item.route,
                                        onClick = { navigateTopLevel(item.route) },
                                        icon = { Icon(item.icon, contentDescription = item.label) },
                                        label = { Text(item.label) },
                                        modifier = Modifier.testTag("nav_${item.route}")
                                    )
                                }
                            }
                        }
                    }
                ) { innerPadding ->
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(innerPadding),
                        contentAlignment = Alignment.TopCenter
                    ) {
                        NavHost(
                            navController = navController,
                            startDestination = GatewayRoutes.DASHBOARD,
                            modifier = Modifier
                                .fillMaxSize()
                                .widthIn(max = 760.dp)
                        ) {
                            composable(GatewayRoutes.DASHBOARD) {
                                DashboardScreen(
                                    state = uiState,
                                    onStartGateway = viewModel::startGatewayService,
                                    onStopGateway = viewModel::stopGatewayService,
                                    onRefresh = viewModel::refreshBackendTelemetry,
                                    onNavigateTo = { route -> navigateTopLevel(route) }
                                )
                            }
                            composable(GatewayRoutes.SIM_MANAGER) {
                                SimManagerScreen(
                                    state = uiState,
                                    onRefresh = viewModel::refreshLocalTelemetry,
                                    onSelectPreferredSim = viewModel::selectSimSlot
                                )
                            }
                            composable(GatewayRoutes.CALLING) {
                                CallingScreen(
                                    state = uiState,
                                    onDigitPress = viewModel::appendDialDigit,
                                    onBackspace = viewModel::backspaceDialDigit,
                                    onNumberChange = viewModel::setDialNumber,
                                    onSelectSim = viewModel::selectSimSlot,
                                    onPlaceNativeCall = viewModel::placeNativeCall,
                                    onTestRemoteDial501 = viewModel::testRemoteDialBackend501,
                                    onAnswer = viewModel::answerCall,
                                    onReject = viewModel::rejectCall,
                                    onEndCall = viewModel::endCall,
                                    onToggleMute = viewModel::toggleMute,
                                    onToggleSpeaker = viewModel::toggleSpeaker,
                                    onRequestDefaultDialer = viewModel::createDefaultDialerIntent,
                                    onPermissionsChanged = viewModel::refreshLocalTelemetry
                                )
                            }
                            composable(GatewayRoutes.AUDIO_BRIDGE) {
                                AudioBridgeScreen(
                                    state = uiState,
                                    onRunDiagnostic = viewModel::runAudioDiagnosticProbe,
                                    onRefreshCapabilities = viewModel::refreshLocalTelemetry
                                )
                            }
                            composable(GatewayRoutes.CONNECTIVITY) {
                                ConnectivityScreen(
                                    state = uiState,
                                    onRefresh = viewModel::refreshLocalTelemetry,
                                    onProbeBackend = { viewModel.probeBackendReachability() },
                                    onReconnect = viewModel::reconnectBackend
                                )
                            }
                            composable(GatewayRoutes.PAIRING) {
                                DevicePairingScreen(
                                    state = uiState,
                                    onUsernameChange = viewModel::updateLoginUsername,
                                    onPasswordChange = viewModel::updateLoginPassword,
                                    onSubmitLogin = viewModel::submitMasterLogin
                                )
                            }
                            composable(GatewayRoutes.LOGS) {
                                GatewayLogsScreen(
                                    state = uiState,
                                    onClearLogs = viewModel::clearLogs
                                )
                            }
                            composable(GatewayRoutes.SETTINGS) {
                                SettingsScreen(
                                    state = uiState,
                                    onSaveServerUrl = viewModel::saveServerUrl,
                                    onSetAutoReconnect = viewModel::setAutoReconnect,
                                    onSetAutoStartOnBoot = viewModel::setAutoStartOnBoot,
                                    onSetAllowLoopbackDev = viewModel::setAllowLoopbackHttpForDev,
                                    onSetConnectionPref = viewModel::setConnectionPreference,
                                    onSetThemeMode = viewModel::setThemeMode,
                                    onRefreshPermissions = viewModel::refreshLocalTelemetry,
                                    onProbeDiagnostics = { viewModel.probeBackendReachability() },
                                    onDisconnect = viewModel::disconnectDevice,
                                    onLogout = viewModel::logoutAndClearCredentials
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
