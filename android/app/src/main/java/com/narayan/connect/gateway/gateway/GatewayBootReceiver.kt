package com.narayan.connect.gateway.gateway

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import com.narayan.connect.gateway.core.NarayanGatewayApplication
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/**
 * Handles BOOT_COMPLETED ONLY when the user has explicitly enabled auto-start in Settings.
 * Respects Android 15+/16 restrictions on launching dataSync foreground services from
 * BOOT_COMPLETED by falling back cleanly to WorkManager without crashing.
 */
class GatewayBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action != Intent.ACTION_BOOT_COMPLETED) return
        val app = context.applicationContext as? NarayanGatewayApplication ?: return
        val pendingResult = goAsync()

        CoroutineScope(Dispatchers.IO).launch {
            try {
                val settings = app.container.settingsStore.settingsFlow.first()
                val session = app.container.tokenStore.currentSession
                if (!settings.autoStartOnBoot || session == null || session.isRevoked) {
                    return@launch
                }

                // Android 15 (API 35+) blocks launching FOREGROUND_SERVICE_TYPE_DATA_SYNC directly
                // from BOOT_COMPLETED. Schedule deferrable WorkManager sync instead of crashing.
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
                    app.container.logger.i(
                        "Boot",
                        "Auto-start enabled on Android 15+; scheduling WorkManager health sync (OS restricts direct dataSync FGS on boot)."
                    )
                    GatewayEventFlushWorker.enqueueWhenConnected(context)
                } else {
                    runCatching {
                        GatewayForegroundService.start(context)
                    }.onFailure {
                        app.container.logger.w("Boot", "FGS start on boot restricted by OS; falling back to WorkManager.")
                        GatewayEventFlushWorker.enqueueWhenConnected(context)
                    }
                }
            } finally {
                pendingResult.finish()
            }
        }
    }
}
