package com.narayan.connect.gateway.core

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import kotlinx.coroutines.flow.Flow

@Entity(tableName = "gateway_logs")
data class GatewayLogEntity(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val timestampMs: Long,
    val level: String,
    val tag: String,
    val message: String
)

/**
 * Durable outbox for POST /calling/gateway-events to guarantee deduplication by eventId
 * and safe retry across connectivity drops. Phone numbers are stored ONLY in encrypted form.
 */
@Entity(tableName = "pending_call_events")
data class PendingCallEventEntity(
    @PrimaryKey val eventId: String,
    val eventType: String,
    val gatewayCallId: String,
    val encryptedNumber: String?,
    val reason: String?,
    val createdAtMs: Long,
    val attemptCount: Int = 0
)

@Dao
interface GatewayLogDao {
    @Query("SELECT * FROM gateway_logs ORDER BY timestampMs DESC, id DESC LIMIT :limit")
    fun observeLatest(limit: Int = 250): Flow<List<GatewayLogEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(entry: GatewayLogEntity)

    @Query("DELETE FROM gateway_logs WHERE id NOT IN (SELECT id FROM gateway_logs ORDER BY timestampMs DESC, id DESC LIMIT :keep)")
    suspend fun trimOld(keep: Int = 500)

    @Query("DELETE FROM gateway_logs")
    suspend fun clearAll()
}

@Dao
interface PendingCallEventDao {
    @Query("SELECT * FROM pending_call_events ORDER BY createdAtMs ASC")
    suspend fun getAllPending(): List<PendingCallEventEntity>

    @Query("SELECT COUNT(*) FROM pending_call_events")
    fun observePendingCount(): Flow<Int>

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun insertIfAbsent(event: PendingCallEventEntity): Long

    @Query("UPDATE pending_call_events SET attemptCount = attemptCount + 1 WHERE eventId = :eventId")
    suspend fun incrementAttempt(eventId: String)

    @Query("DELETE FROM pending_call_events WHERE eventId = :eventId")
    suspend fun deleteById(eventId: String)

    @Query("DELETE FROM pending_call_events")
    suspend fun clearAll()
}

@Database(
    entities = [GatewayLogEntity::class, PendingCallEventEntity::class],
    version = 1,
    exportSchema = false
)
abstract class GatewayDatabase : RoomDatabase() {
    abstract fun logDao(): GatewayLogDao
    abstract fun pendingCallEventDao(): PendingCallEventDao

    companion object {
        fun build(context: Context): GatewayDatabase =
            Room.databaseBuilder(
                context.applicationContext,
                GatewayDatabase::class.java,
                "narayan_gateway_local.db"
            ).fallbackToDestructiveMigration(dropAllTables = true).build()
    }
}

class RoomGatewayLogSink(
    private val dao: GatewayLogDao
) : GatewayLogSink {
    override suspend fun record(level: LogLevel, tag: String, sanitizedMessage: String, timestampMs: Long) {
        dao.insert(
            GatewayLogEntity(
                timestampMs = timestampMs,
                level = level.name,
                tag = tag,
                message = sanitizedMessage
            )
        )
        dao.trimOld(keep = 500)
    }
}
