package app.text2kv.data

import androidx.room.*
import kotlinx.coroutines.flow.Flow
import java.util.UUID

@Entity(indices = [Index(value = ["account", "name"], unique = true)])
data class Document(
    @PrimaryKey val id: String = UUID.randomUUID().toString(),
    val account: String,
    val name: String,
    val remoteKey: String? = null,
    val content: String = "",
    val loaded: Boolean = true,
    val baseContent: String = "",
    val baseTimestamp: Long = 0,
    val revision: Long = 1,
    val syncedRevision: Long = 0,
    val pinned: Boolean = false,
    val folder: String = "",
    val tags: String = "[]",
    val baseMetadata: String = "{}",
    val initials: String = "",
    val summary: String = "",
    val deleted: Boolean = false,
    val conflict: Boolean = false,
    val acknowledgedAt: Long = 0,
    val verifiedAt: Long = 0,
    val updatedAt: Long = System.currentTimeMillis()
)
@Entity data class Folder(@PrimaryKey val id: String = UUID.randomUUID().toString(), val account: String, val name: String, val remoteId: String? = null, val deleted: Boolean = false)
@Entity data class PendingOperation(@PrimaryKey val id: String, val account: String, val target: String, val kind: String, val revision: Long, val attempts: Int = 0, val error: String = "", val uncertain: Boolean = false, val createdAt: Long = System.currentTimeMillis())
@Entity data class SyncConflict(@PrimaryKey val docId: String, val account: String, val base: String, val local: String, val remote: String, val remoteTimestamp: Long, val reason: String)
@Entity data class HistorySnapshot(@PrimaryKey val id: String = UUID.randomUUID().toString(), val docId: String, val account: String, val content: String, val timestamp: Long = System.currentTimeMillis(), val source: String = "本地")
@Entity data class ShareCache(@PrimaryKey val id: String, val account: String, val docKey: String, val expiration: String, val checkedAt: Long = System.currentTimeMillis())
@Entity data class SyncRun(@PrimaryKey val account: String, val status: String, val timestamp: Long = System.currentTimeMillis())

@Dao
interface Store {
    @Query("SELECT * FROM Document WHERE account=:account ORDER BY pinned DESC, updatedAt DESC") fun observeDocs(account: String): Flow<List<Document>>
    @Query("SELECT * FROM Document WHERE account=:account") suspend fun docs(account: String): List<Document>
    @Query("SELECT * FROM Document WHERE id=:id") suspend fun doc(id: String): Document?
    @Query("SELECT * FROM Document WHERE id=:id") fun observeDoc(id: String): Flow<Document?>
    @Upsert suspend fun put(doc: Document)
    @Query("SELECT * FROM Folder WHERE account=:account") fun observeFolders(account: String): Flow<List<Folder>>
    @Query("SELECT * FROM Folder WHERE account=:account") suspend fun folders(account: String): List<Folder>
    @Upsert suspend fun put(folder: Folder)
    @Query("DELETE FROM Folder WHERE id=:id") suspend fun removeFolder(id: String)
    @Query("SELECT * FROM PendingOperation WHERE account=:account ORDER BY createdAt") suspend fun operations(account: String): List<PendingOperation>
    @Query("SELECT * FROM PendingOperation WHERE account=:account ORDER BY createdAt") fun observeOperations(account: String): Flow<List<PendingOperation>>
    @Upsert suspend fun put(operation: PendingOperation)
    @Query("DELETE FROM PendingOperation WHERE id=:id AND revision=:revision") suspend fun acknowledge(id: String, revision: Long)
    @Query("DELETE FROM PendingOperation WHERE id=:id") suspend fun removeOperation(id: String)
    @Upsert suspend fun put(conflict: SyncConflict)
    @Query("SELECT * FROM SyncConflict WHERE account=:account") fun observeConflicts(account: String): Flow<List<SyncConflict>>
    @Query("SELECT * FROM SyncConflict WHERE docId=:id") suspend fun conflict(id: String): SyncConflict?
    @Query("DELETE FROM SyncConflict WHERE docId=:id") suspend fun removeConflict(id: String)
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun put(history: HistorySnapshot)
    @Query("SELECT * FROM HistorySnapshot WHERE docId=:id ORDER BY timestamp DESC") fun history(id: String): Flow<List<HistorySnapshot>>
    @Query("DELETE FROM HistorySnapshot WHERE docId=:id AND timestamp < :cutoff") suspend fun pruneHistory(id: String, cutoff: Long)
    @Query("DELETE FROM HistorySnapshot WHERE docId=:id AND id NOT IN (SELECT id FROM HistorySnapshot WHERE docId=:id ORDER BY timestamp DESC LIMIT :count)") suspend fun limitHistory(id: String, count: Int)
    @Query("SELECT * FROM ShareCache WHERE account=:account") fun shares(account: String): Flow<List<ShareCache>>
    @Query("DELETE FROM ShareCache WHERE account=:account") suspend fun clearShares(account: String)
    @Query("DELETE FROM ShareCache WHERE id=:id") suspend fun removeShare(id: String)
    @Upsert suspend fun put(share: ShareCache)
    @Upsert suspend fun put(run: SyncRun)
    @Query("SELECT * FROM SyncRun WHERE account=:account") fun run(account: String): Flow<SyncRun?>
    @Query("DELETE FROM SyncRun WHERE account=:account") suspend fun clearRun(account: String)
    @Query("DELETE FROM Document WHERE account=:account") suspend fun clearDocuments(account: String)
    @Query("DELETE FROM Folder WHERE account=:account") suspend fun clearFolders(account: String)
    @Query("DELETE FROM PendingOperation WHERE account=:account") suspend fun clearOperations(account: String)
    @Query("DELETE FROM SyncConflict WHERE account=:account") suspend fun clearConflicts(account: String)
    @Query("DELETE FROM HistorySnapshot WHERE account=:account") suspend fun clearHistory(account: String)
}
@Database(entities = [Document::class, Folder::class, PendingOperation::class, SyncConflict::class, HistorySnapshot::class, ShareCache::class, SyncRun::class], version = 1, exportSchema = true)
abstract class AppDatabase : RoomDatabase() { abstract fun store(): Store }
