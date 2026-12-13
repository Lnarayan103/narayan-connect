package com.narayan.connect.gateway.connectivity

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.wifi.WifiInfo
import android.net.wifi.WifiManager
import android.os.BatteryManager
import android.os.Build
import android.provider.Settings
import com.narayan.connect.gateway.backend.NetworkInterfaceReport
import com.narayan.connect.gateway.backend.NetworkReportRequest
import com.narayan.connect.gateway.core.ConnectionPreference
import com.narayan.connect.gateway.core.GatewayLogger
import java.net.Inet4Address
import java.net.NetworkInterface
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

data class ConnectivitySnapshot(
    val usbConnected: Boolean = false,
    val usbTetheringActive: Boolean = false,
    val usbTetheringInterfaceName: String? = null,
    val usbTetheringAddress: String? = null,
    val usbDebuggingEnabled: Boolean? = null,
    val wifiEnabled: Boolean = false,
    val wifiConnected: Boolean = false,
    val wifiSsid: String = "Unavailable",
    val wifiSignalDbm: Int? = null,
    val wifiSignalLevel: Int? = null,
    val wifiIpAddress: String? = null,
    val cellularConnected: Boolean = false,
    val ethernetConnected: Boolean = false,
    val internetState: String = "unknown", // online | offline | unknown
    val activeTransport: String = "unknown", // wifi | usb | ethernet | unknown
    val simultaneousUsbTetherAndWifi: Boolean = false,
    val batteryPercent: Int = 0,
    val interfaces: List<NetworkInterfaceReport> = emptyList(),
    val lastUpdatedMs: Long = 0L
) {
    fun toNetworkReportRequest(): NetworkReportRequest = NetworkReportRequest(
        interfaces = interfaces,
        internet = internetState,
        hotspot = "unknown" // Windows PC owns the hotspot in the target topology; Android never fabricates it.
    )
}

/**
 * Inspects real Android USB, USB tethering (RNDIS/NCM), Wi-Fi, Ethernet, Cellular,
 * and Battery state without fabricating interface addresses or connectivity.
 */
class ConnectivityMonitor(
    private val context: Context,
    private val logger: GatewayLogger
) {
    private val connectivityManager = context.getSystemService(ConnectivityManager::class.java)
    private val wifiManager = context.applicationContext.getSystemService(WifiManager::class.java)
    private val batteryManager = context.getSystemService(BatteryManager::class.java)

    private val _snapshot = MutableStateFlow(ConnectivitySnapshot())
    val snapshot: StateFlow<ConnectivitySnapshot> = _snapshot.asStateFlow()

    private var activePreference: ConnectionPreference = ConnectionPreference.USB_FIRST
    private var started = false
    private var onNetworkChangedCallback: (() -> Unit)? = null

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            refresh()
            onNetworkChangedCallback?.invoke()
        }

        override fun onLost(network: Network) {
            refresh()
            onNetworkChangedCallback?.invoke()
        }

        override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) {
            refresh()
        }
    }

    private val usbAndPowerReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            refresh()
            onNetworkChangedCallback?.invoke()
        }
    }

    fun start(onNetworkChanged: (() -> Unit)? = null) {
        onNetworkChangedCallback = onNetworkChanged
        if (started) {
            refresh()
            return
        }
        runCatching {
            connectivityManager?.registerDefaultNetworkCallback(networkCallback)
        }.onFailure {
            logger.w("Connectivity", "Could not register default network callback: ${it.javaClass.simpleName}")
        }
        runCatching {
            val filter = IntentFilter().apply {
                addAction("android.hardware.usb.action.USB_STATE")
                addAction(Intent.ACTION_POWER_CONNECTED)
                addAction(Intent.ACTION_POWER_DISCONNECTED)
                addAction(WifiManager.WIFI_STATE_CHANGED_ACTION)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                context.registerReceiver(usbAndPowerReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
            } else {
                @Suppress("DEPRECATION")
                context.registerReceiver(usbAndPowerReceiver, filter)
            }
        }.onFailure {
            logger.w("Connectivity", "Could not register USB/Wi-Fi broadcast receiver: ${it.javaClass.simpleName}")
        }
        started = true
        refresh()
    }

    fun stop() {
        if (!started) return
        runCatching { connectivityManager?.unregisterNetworkCallback(networkCallback) }
        runCatching { context.unregisterReceiver(usbAndPowerReceiver) }
        started = false
    }

    fun updateConnectionPreference(pref: ConnectionPreference) {
        activePreference = pref
        refresh()
    }

    fun refresh(): ConnectivitySnapshot {
        val activeNetwork = connectivityManager?.activeNetwork
        val activeCaps = activeNetwork?.let { connectivityManager?.getNetworkCapabilities(it) }

        val wifiEnabled = runCatching { wifiManager?.isWifiEnabled == true }.getOrDefault(false)
        val hasWifiTransport = activeCaps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true
        val hasCellularTransport = activeCaps?.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) == true
        val hasEthernetTransport = activeCaps?.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) == true
        val hasInternet = activeCaps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
        val validatedInternet = activeCaps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true

        val discoveredInterfaces = inspectLocalInterfaces(
            defaultIsWifi = hasWifiTransport,
            defaultIsEthernet = hasEthernetTransport
        )
        val usbIface = discoveredInterfaces.firstOrNull { it.kind == "usb" && it.state == "up" }
        val wifiIface = discoveredInterfaces.firstOrNull { it.kind == "wifi" && it.state == "up" }

        val usbPlugged = detectUsbPlugged() || usbIface != null
        val usbTetheringUp = usbIface != null
        val adbEnabled = runCatching {
            Settings.Global.getInt(context.contentResolver, Settings.Global.ADB_ENABLED, 0) == 1
        }.getOrNull()

        val wifiInfo = extractWifiInfo(activeCaps)
        val wifiConnected = hasWifiTransport || wifiIface != null
        val wifiSsid = extractSsid(wifiInfo, wifiConnected)
        val rssi = wifiInfo?.rssi?.takeIf { it in -120..-10 }
        val wifiLevel = rssi?.let {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && wifiManager != null) {
                runCatching { wifiManager.calculateSignalLevel(it) }.getOrNull()
            } else {
                @Suppress("DEPRECATION")
                WifiManager.calculateSignalLevel(it, 5)
            }
        }

        val internetState = when {
            validatedInternet || hasInternet -> "online"
            activeNetwork == null && !wifiConnected && !hasCellularTransport -> "offline"
            else -> "unknown"
        }

        val activeTransport = selectActiveTransport(
            preference = activePreference,
            usbTetheringUp = usbTetheringUp,
            wifiConnected = wifiConnected,
            ethernetConnected = hasEthernetTransport
        )

        val battery = readBatteryPercent()

        val snap = ConnectivitySnapshot(
            usbConnected = usbPlugged,
            usbTetheringActive = usbTetheringUp,
            usbTetheringInterfaceName = usbIface?.name,
            usbTetheringAddress = usbIface?.address,
            usbDebuggingEnabled = adbEnabled,
            wifiEnabled = wifiEnabled,
            wifiConnected = wifiConnected,
            wifiSsid = wifiSsid,
            wifiSignalDbm = rssi,
            wifiSignalLevel = wifiLevel,
            wifiIpAddress = wifiIface?.address,
            cellularConnected = hasCellularTransport,
            ethernetConnected = hasEthernetTransport,
            internetState = internetState,
            activeTransport = activeTransport,
            simultaneousUsbTetherAndWifi = usbTetheringUp && wifiConnected,
            batteryPercent = battery,
            interfaces = discoveredInterfaces,
            lastUpdatedMs = System.currentTimeMillis()
        )
        _snapshot.value = snap
        return snap
    }

    private fun detectUsbPlugged(): Boolean {
        val usbSticky = runCatching {
            context.registerReceiver(null, IntentFilter("android.hardware.usb.action.USB_STATE"))
        }.getOrNull()
        if (usbSticky?.getBooleanExtra("connected", false) == true) return true

        val batterySticky = runCatching {
            context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        }.getOrNull()
        val plugged = batterySticky?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0
        return plugged == BatteryManager.BATTERY_PLUGGED_USB
    }

    private fun readBatteryPercent(): Int {
        val prop = runCatching {
            batteryManager?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
        }.getOrNull()
        if (prop != null && prop in 0..100) return prop
        val sticky = runCatching {
            context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        }.getOrNull()
        val level = sticky?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = sticky?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
        return if (level >= 0 && scale > 0) ((level * 100) / scale).coerceIn(0, 100) else 0
    }

    private fun extractWifiInfo(caps: NetworkCapabilities?): WifiInfo? {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val info = caps?.transportInfo as? WifiInfo
            if (info != null) return info
        }
        return runCatching {
            @Suppress("DEPRECATION")
            wifiManager?.connectionInfo
        }.getOrNull()
    }

    private fun extractSsid(info: WifiInfo?, connected: Boolean): String {
        if (!connected) return "Not Connected"
        val raw = info?.ssid?.trim()?.removeSurrounding("\"")
        return when {
            raw.isNullOrBlank() || raw.equals("<unknown ssid>", ignoreCase = true) ->
                "Connected (SSID restricted by OS privacy)"
            else -> raw
        }
    }

    private fun inspectLocalInterfaces(
        defaultIsWifi: Boolean,
        defaultIsEthernet: Boolean
    ): List<NetworkInterfaceReport> {
        val result = mutableListOf<NetworkInterfaceReport>()
        val all = runCatching { NetworkInterface.getNetworkInterfaces()?.toList().orEmpty() }
            .getOrDefault(emptyList())

        for (ni in all) {
            if (ni.isLoopback) continue
            val name = ni.name.orEmpty()
            val lower = name.lowercase()
            val ipv4 = ni.inetAddresses.toList()
                .filterIsInstance<Inet4Address>()
                .firstOrNull { !it.isLoopbackAddress }
                ?.hostAddress

            val kind = when {
                lower.startsWith("rndis") || lower.startsWith("usb") || lower.startsWith("ncm") -> "usb"
                lower.startsWith("wlan") || lower.startsWith("wifi") -> "wifi"
                lower.startsWith("eth") -> "ethernet"
                lower.startsWith("tun") || lower.startsWith("tap") || lower.startsWith("wg") -> "virtual"
                else -> "other"
            }

            // Include interfaces that are up and have an address, or are known USB/Wi-Fi interfaces.
            val isUp = runCatching { ni.isUp }.getOrDefault(false)
            if (!isUp && ipv4 == null) continue
            if (kind == "other" && ipv4 == null) continue

            val label = when (kind) {
                "usb" -> "USB Tethering ($name)"
                "wifi" -> "Wi-Fi ($name)"
                "ethernet" -> "Ethernet ($name)"
                else -> name
            }

            result.add(
                NetworkInterfaceReport(
                    name = label,
                    kind = kind,
                    address = ipv4,
                    state = if (isUp) "up" else "down",
                    isDefault = (kind == "wifi" && defaultIsWifi) || (kind == "ethernet" && defaultIsEthernet)
                )
            )
        }
        return result
    }

    companion object {
        fun selectActiveTransport(
            preference: ConnectionPreference,
            usbTetheringUp: Boolean,
            wifiConnected: Boolean,
            ethernetConnected: Boolean
        ): String = when (preference) {
            ConnectionPreference.USB_FIRST -> when {
                usbTetheringUp -> "usb"
                wifiConnected -> "wifi"
                ethernetConnected -> "ethernet"
                else -> "unknown"
            }
            ConnectionPreference.WIFI_PREFERRED -> when {
                wifiConnected -> "wifi"
                usbTetheringUp -> "usb"
                ethernetConnected -> "ethernet"
                else -> "unknown"
            }
            ConnectionPreference.MANUAL_ONLY -> when {
                wifiConnected -> "wifi"
                ethernetConnected -> "ethernet"
                usbTetheringUp -> "usb"
                else -> "unknown"
            }
        }
    }
}
