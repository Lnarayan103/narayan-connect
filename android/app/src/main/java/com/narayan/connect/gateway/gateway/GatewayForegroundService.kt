package com.narayan.connect.gateway.gateway

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.example.MainActivity
import com.example.R
import com.narayan.connect.gateway.backend.SocketConnectionState
import com.narayan.connect.gateway.core.NarayanGatewayApplication
import com.narayan.connect.gateway.telephony.GatewayCallState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.launch

/**
 * Visible Foreground Service maintaining authenticated backend connectivity,
 * call-state synchronization, and gateway health reporting.
 * Shows an explicit Stop Gateway action and never restarts silently once stopped.
 */
class GatewayForegroundService : Service() {

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var notificationJob: Job? = null

    override fun onCreate() {
        super.onCreate()
        ensureNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val container = (application as? NarayanGatewayApplication)?.container
        if (intent?.action == ACTION_STOP_GATEWAY) {
            container?.gatewayCoordinator?.stopGatewaySession()
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }

        val initialNotification = buildNotification(
            socketState = SocketConnectionState.CONNECTING,
            callState = GatewayCallState.IDLE
        )
        startForegroundCompat(initialNotification)

        if (container != null) {
            container.gatewayCoordinator.startGatewaySession()
            observeNotificationUpdates(container)
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        notificationJob?.cancel()
        (application as? NarayanGatewayApplication)?.container?.gatewayCoordinator?.stopGatewaySession()
        serviceScope.cancel()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun observeNotificationUpdates(container: com.narayan.connect.gateway.core.AppContainer) {
        notificationJob?.cancel()
        notificationJob = serviceScope.launch {
            combine(
                container.gatewayCoordinator.runtimeState,
                container.callController.activeCall
            ) { runtime, call ->
                runtime.socketState to call.state
            }.collect { (socketState, callState) ->
                val nm = getSystemService(NotificationManager::class.java)
                nm?.notify(NOTIFICATION_ID, buildNotification(socketState, callState))
            }
        }
    }

    private fun startForegroundCompat(notification: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ServiceCompat.startForeground(
                this,
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun ensureNotificationChannel() {
        val nm = getSystemService(NotificationManager::class.java) ?: return
        if (nm.getNotificationChannel(CHANNEL_ID) == null) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                getString(R.string.gateway_notification_channel_name),
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = getString(R.string.gateway_notification_channel_desc)
                setShowBadge(false)
            }
            nm.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(
        socketState: SocketConnectionState,
        callState: GatewayCallState
    ): Notification {
        val openAppIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val openPending = PendingIntent.getActivity(
            this,
            100,
            openAppIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val stopIntent = Intent(this, GatewayForegroundService::class.java).apply {
            action = ACTION_STOP_GATEWAY
        }
        val stopPending = PendingIntent.getService(
            this,
            101,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val backendLabel = when (socketState) {
            SocketConnectionState.READY -> "Backend Ready"
            SocketConnectionState.CONNECTED -> "Backend Connected"
            SocketConnectionState.CONNECTING -> "Connecting to PC..."
            SocketConnectionState.RECONNECTING -> "Reconnecting (backoff)..."
            SocketConnectionState.AUTH_FAILED -> "Auth Expired"
            SocketConnectionState.REVOKED -> "Device Revoked"
            SocketConnectionState.DISCONNECTED -> "Backend Disconnected"
        }

        val callPart = if (callState != GatewayCallState.IDLE) " • Call: ${callState.label}" else ""

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(getString(R.string.gateway_notification_title))
            .setContentText("Gateway Running • $backendLabel$callPart")
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(openPending)
            .addAction(
                0,
                getString(R.string.gateway_notification_stop),
                stopPending
            )
            .build()
    }

    companion object {
        const val CHANNEL_ID = "narayan_gateway_service_channel"
        const val NOTIFICATION_ID = 4101
        const val ACTION_START_GATEWAY = "com.narayan.connect.gateway.ACTION_START_GATEWAY"
        const val ACTION_STOP_GATEWAY = "com.narayan.connect.gateway.ACTION_STOP_GATEWAY"

        fun start(context: Context) {
            val intent = Intent(context, GatewayForegroundService::class.java).apply {
                action = ACTION_START_GATEWAY
            }
            ContextCompat.startForegroundService(context, intent)
        }

        fun stop(context: Context) {
            val intent = Intent(context, GatewayForegroundService::class.java).apply {
                action = ACTION_STOP_GATEWAY
            }
            context.startService(intent)
        }
    }
}
