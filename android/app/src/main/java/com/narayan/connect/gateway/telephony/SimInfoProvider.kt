package com.narayan.connect.gateway.telephony

import android.annotation.SuppressLint
import android.content.Context
import android.os.Build
import android.telephony.SignalStrength
import android.telephony.SubscriptionInfo
import android.telephony.SubscriptionManager
import android.telephony.TelephonyCallback
import android.telephony.TelephonyManager
import androidx.annotation.RequiresApi
import com.narayan.connect.gateway.core.GatewayLogger
import com.narayan.connect.gateway.security.PermissionManager
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

data class SimSlotInfo(
    val slotIndex: Int,
    val subscriptionId: Int,
    val displayName: String,
    val carrierName: String,
    val simStateLabel: String,
    val networkTypeLabel: String,
    val isActiveVoiceDefault: Boolean,
    val isRoaming: Boolean,
    val signalLevel: Int?, // 0..4 where accessible
    val signalDbm: Int?
)

data class SimSnapshot(
    val permissionGranted: Boolean = false,
    val simCount: Int = 0,
    val defaultVoiceSubscriptionId: Int = SubscriptionManager.INVALID_SUBSCRIPTION_ID,
    val sims: List<SimSlotInfo> = emptyList(),
    val primarySimState: String = "Unknown",
    val activeCarrier: String = "Unavailable",
    val activeNetworkType: String = "Unknown",
    val lastUpdatedMs: Long = 0L
)

class SimInfoProvider(
    private val context: Context,
    private val permissionManager: PermissionManager,
    private val logger: GatewayLogger
) {
    private val telephonyManager = context.getSystemService(TelephonyManager::class.java)
    private val subscriptionManager = context.getSystemService(SubscriptionManager::class.java)

    private val _snapshot = MutableStateFlow(SimSnapshot())
    val snapshot: StateFlow<SimSnapshot> = _snapshot.asStateFlow()

    private var lastSignalLevel: Int? = null
    private var lastSignalDbm: Int? = null
    private var signalCallbackRegistered = false
    private var api31SignalCallback: Any? = null

    @SuppressLint("MissingPermission")
    fun refresh(): SimSnapshot {
        val permSnap = permissionManager.snapshot()
        if (!permSnap.readPhoneState) {
            val noPerm = SimSnapshot(
                permissionGranted = false,
                primarySimState = "Permission Required",
                activeCarrier = "Grant READ_PHONE_STATE",
                activeNetworkType = "Restricted",
                lastUpdatedMs = System.currentTimeMillis()
            )
            _snapshot.value = noPerm
            return noPerm
        }

        ensureSignalListenerRegistered()

        val defaultVoiceSubId = SubscriptionManager.getDefaultVoiceSubscriptionId()
        val subscriptions: List<SubscriptionInfo> = runCatching {
            subscriptionManager?.activeSubscriptionInfoList.orEmpty()
        }.getOrDefault(emptyList())

        val slots = subscriptions.map { sub ->
            val subTm = telephonyManager?.createForSubscriptionId(sub.subscriptionId)
            val simState = runCatching {
                subTm?.simState ?: telephonyManager?.simState ?: TelephonyManager.SIM_STATE_UNKNOWN
            }.getOrDefault(TelephonyManager.SIM_STATE_UNKNOWN)

            val netType = runCatching {
                val dataType = subTm?.dataNetworkType ?: TelephonyManager.NETWORK_TYPE_UNKNOWN
                val voiceType = subTm?.voiceNetworkType ?: TelephonyManager.NETWORK_TYPE_UNKNOWN
                networkTypeToString(if (dataType != TelephonyManager.NETWORK_TYPE_UNKNOWN) dataType else voiceType)
            }.getOrDefault("Unknown")

            val roaming = runCatching {
                subTm?.isNetworkRoaming ?: (sub.dataRoaming == SubscriptionManager.DATA_ROAMING_ENABLE)
            }.getOrDefault(false)

            val signalStrength = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                runCatching { subTm?.signalStrength }.getOrNull()
            } else {
                null
            }
            val level = signalStrength?.level ?: lastSignalLevel
            val dbm = extractDbm(signalStrength) ?: lastSignalDbm

            SimSlotInfo(
                slotIndex = sub.simSlotIndex,
                subscriptionId = sub.subscriptionId,
                displayName = sub.displayName?.toString()?.takeIf { it.isNotBlank() } ?: "SIM ${sub.simSlotIndex + 1}",
                carrierName = sub.carrierName?.toString()?.takeIf { it.isNotBlank() }
                    ?: subTm?.networkOperatorName?.takeIf { it.isNotBlank() }
                    ?: "Unknown Carrier",
                simStateLabel = simStateToString(simState),
                networkTypeLabel = netType,
                isActiveVoiceDefault = sub.subscriptionId == defaultVoiceSubId,
                isRoaming = roaming,
                signalLevel = level,
                signalDbm = dbm
            )
        }.sortedBy { it.slotIndex }

        val primary = slots.firstOrNull { it.isActiveVoiceDefault } ?: slots.firstOrNull()
        val fallbackSimState = runCatching { telephonyManager?.simState ?: TelephonyManager.SIM_STATE_UNKNOWN }
            .getOrDefault(TelephonyManager.SIM_STATE_UNKNOWN)

        val result = SimSnapshot(
            permissionGranted = true,
            simCount = slots.size,
            defaultVoiceSubscriptionId = defaultVoiceSubId,
            sims = slots,
            primarySimState = primary?.simStateLabel ?: simStateToString(fallbackSimState),
            activeCarrier = primary?.carrierName
                ?: runCatching { telephonyManager?.networkOperatorName?.takeIf { it.isNotBlank() } }.getOrNull()
                ?: "No SIM",
            activeNetworkType = primary?.networkTypeLabel ?: "Unavailable",
            lastUpdatedMs = System.currentTimeMillis()
        )
        _snapshot.value = result
        return result
    }

    private fun ensureSignalListenerRegistered() {
        if (signalCallbackRegistered || Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
        val tm = telephonyManager ?: return
        runCatching {
            registerApi31SignalCallback(tm)
            signalCallbackRegistered = true
        }.onFailure {
            logger.w("SIM", "Could not register SignalStrengthsListener: ${it.javaClass.simpleName}")
        }
    }

    @RequiresApi(Build.VERSION_CODES.S)
    private fun registerApi31SignalCallback(tm: TelephonyManager) {
        val callback = object : TelephonyCallback(), TelephonyCallback.SignalStrengthsListener {
            override fun onSignalStrengthsChanged(signalStrength: SignalStrength) {
                lastSignalLevel = signalStrength.level
                lastSignalDbm = extractDbm(signalStrength)
            }
        }
        tm.registerTelephonyCallback(context.mainExecutor, callback)
        api31SignalCallback = callback
    }

    fun release() {
        if (signalCallbackRegistered && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val cb = api31SignalCallback as? TelephonyCallback
            if (cb != null) {
                runCatching { telephonyManager?.unregisterTelephonyCallback(cb) }
            }
            signalCallbackRegistered = false
            api31SignalCallback = null
        }
    }

    private fun extractDbm(signalStrength: SignalStrength?): Int? {
        if (signalStrength == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return null
        return runCatching {
            signalStrength.cellSignalStrengths.firstOrNull()?.dbm?.takeIf { it in -150..-30 }
        }.getOrNull()
    }

    companion object {
        fun simStateToString(state: Int): String = when (state) {
            TelephonyManager.SIM_STATE_ABSENT -> "Absent"
            TelephonyManager.SIM_STATE_PIN_REQUIRED -> "PIN Locked"
            TelephonyManager.SIM_STATE_PUK_REQUIRED -> "PUK Locked"
            TelephonyManager.SIM_STATE_NETWORK_LOCKED -> "Network Locked"
            TelephonyManager.SIM_STATE_READY -> "Ready"
            TelephonyManager.SIM_STATE_NOT_READY -> "Not Ready"
            TelephonyManager.SIM_STATE_PERM_DISABLED -> "Disabled"
            TelephonyManager.SIM_STATE_CARD_IO_ERROR -> "I/O Error"
            TelephonyManager.SIM_STATE_CARD_RESTRICTED -> "Restricted"
            else -> "Unknown"
        }

        fun networkTypeToString(type: Int): String = when (type) {
            TelephonyManager.NETWORK_TYPE_NR -> "5G NR"
            TelephonyManager.NETWORK_TYPE_LTE -> "4G LTE"
            TelephonyManager.NETWORK_TYPE_HSPAP -> "3G HSPA+"
            TelephonyManager.NETWORK_TYPE_HSPA,
            TelephonyManager.NETWORK_TYPE_HSDPA,
            TelephonyManager.NETWORK_TYPE_HSUPA -> "3G HSPA"
            TelephonyManager.NETWORK_TYPE_UMTS -> "3G UMTS"
            TelephonyManager.NETWORK_TYPE_EDGE -> "2G EDGE"
            TelephonyManager.NETWORK_TYPE_GPRS -> "2G GPRS"
            TelephonyManager.NETWORK_TYPE_GSM -> "2G GSM"
            TelephonyManager.NETWORK_TYPE_IWLAN -> "Wi-Fi Calling (IWLAN)"
            else -> "Cellular"
        }
    }
}
