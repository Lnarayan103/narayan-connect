package com.narayan.connect.gateway.core

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

const val DEFAULT_GATEWAY_SERVER_URL = "https://api.sntrades.in"

private val Context.gatewaySettingsDataStore: DataStore<Preferences> by preferencesDataStore(
    name = "narayan_gateway_settings"
)

enum class ConnectionPreference(val label: String) {
    USB_FIRST("USB Direct -> Wi-Fi LAN -> Manual"),
    WIFI_PREFERRED("Wi-Fi LAN Preferred"),
    MANUAL_ONLY("Manual Server Endpoint Only")
}

enum class ThemeMode(val label: String) {
    SYSTEM("System Default"),
    DARK("Obsidian Dark"),
    LIGHT("Technical Light")
}

data class GatewaySettings(
    val serverUrl: String = DEFAULT_GATEWAY_SERVER_URL,
    val autoReconnect: Boolean = true,
    val autoStartOnBoot: Boolean = false,
    val connectionPreference: ConnectionPreference = ConnectionPreference.USB_FIRST,
    val allowLoopbackHttpForDev: Boolean = false,
    val themeMode: ThemeMode = ThemeMode.SYSTEM,
    val preferredSimSubId: Int? = null
)

class AppSettingsStore(private val context: Context) {

    private object Keys {
        val SERVER_URL = stringPreferencesKey("server_url")
        val AUTO_RECONNECT = booleanPreferencesKey("auto_reconnect")
        val AUTO_START_ON_BOOT = booleanPreferencesKey("auto_start_on_boot")
        val CONNECTION_PREF = stringPreferencesKey("connection_preference")
        val ALLOW_LOOPBACK_DEV = booleanPreferencesKey("allow_loopback_http_dev")
        val THEME_MODE = stringPreferencesKey("theme_mode")
        val PREFERRED_SIM_SUB_ID = stringPreferencesKey("preferred_sim_sub_id")
    }

    val settingsFlow: Flow<GatewaySettings> = context.gatewaySettingsDataStore.data.map { prefs ->
        GatewaySettings(
            serverUrl = prefs[Keys.SERVER_URL]?.takeIf { it.isNotBlank() } ?: DEFAULT_GATEWAY_SERVER_URL,
            autoReconnect = prefs[Keys.AUTO_RECONNECT] ?: true,
            autoStartOnBoot = prefs[Keys.AUTO_START_ON_BOOT] ?: false,
            connectionPreference = prefs[Keys.CONNECTION_PREF]
                ?.let { runCatching { ConnectionPreference.valueOf(it) }.getOrNull() }
                ?: ConnectionPreference.USB_FIRST,
            allowLoopbackHttpForDev = prefs[Keys.ALLOW_LOOPBACK_DEV] ?: false,
            themeMode = prefs[Keys.THEME_MODE]
                ?.let { runCatching { ThemeMode.valueOf(it) }.getOrNull() }
                ?: ThemeMode.SYSTEM,
            preferredSimSubId = prefs[Keys.PREFERRED_SIM_SUB_ID]?.toIntOrNull()
        )
    }

    suspend fun updateServerUrl(url: String) {
        context.gatewaySettingsDataStore.edit { it[Keys.SERVER_URL] = url.trim() }
    }

    suspend fun updateAutoReconnect(enabled: Boolean) {
        context.gatewaySettingsDataStore.edit { it[Keys.AUTO_RECONNECT] = enabled }
    }

    suspend fun updateAutoStartOnBoot(enabled: Boolean) {
        context.gatewaySettingsDataStore.edit { it[Keys.AUTO_START_ON_BOOT] = enabled }
    }

    suspend fun updateConnectionPreference(pref: ConnectionPreference) {
        context.gatewaySettingsDataStore.edit { it[Keys.CONNECTION_PREF] = pref.name }
    }

    suspend fun updateAllowLoopbackHttpForDev(allowed: Boolean) {
        context.gatewaySettingsDataStore.edit { it[Keys.ALLOW_LOOPBACK_DEV] = allowed }
    }

    suspend fun updateThemeMode(mode: ThemeMode) {
        context.gatewaySettingsDataStore.edit { it[Keys.THEME_MODE] = mode.name }
    }

    suspend fun updatePreferredSimSubId(subId: Int?) {
        context.gatewaySettingsDataStore.edit { prefs ->
            if (subId == null) {
                prefs.remove(Keys.PREFERRED_SIM_SUB_ID)
            } else {
                prefs[Keys.PREFERRED_SIM_SUB_ID] = subId.toString()
            }
        }
    }
}
