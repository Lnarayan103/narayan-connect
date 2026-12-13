package com.narayan.connect.gateway.gateway

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.narayan.connect.gateway.core.NarayanGatewayApplication

/**
 * Deferrable WorkManager job that flushes queued gateway call events and performs
 * a single health heartbeat when network connectivity returns.
 */
class GatewayEventFlushWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val container = (applicationContext as? NarayanGatewayApplication)?.container
            ?: return Result.failure()
        return try {
            container.callEventSynchronizer.flushPendingEvents()
            if (container.tokenStore.currentSession != null) {
                container.gatewayCoordinator.sendSingleHeartbeatAndNetworkReport()
            }
            Result.success()
        } catch (t: Throwable) {
            container.logger.w("WorkManager", "Deferred gateway flush retry needed: ${t.javaClass.simpleName}")
            Result.retry()
        }
    }

    companion object {
        private const val WORK_NAME = "narayan_gateway_event_flush"

        fun enqueueWhenConnected(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val req = OneTimeWorkRequestBuilder<GatewayEventFlushWorker>()
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork(
                WORK_NAME,
                ExistingWorkPolicy.KEEP,
                req
            )
        }
    }
}
