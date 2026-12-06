package app.text2kv

import android.app.Application
import android.content.Context
import androidx.room.Room
import androidx.work.*
import app.text2kv.data.*
import app.text2kv.network.ApiException
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import java.util.concurrent.TimeUnit

class Text2KvApp : Application() {
    lateinit var repository: Repository
        private set
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    override fun onCreate() {
        super.onCreate()
        val database = Room.databaseBuilder(this, AppDatabase::class.java, "text2kv.db").addMigrations(AppDatabase.MIGRATION_1_2).build()
        repository = Repository(database, Preferences(this), CredentialVault(this)) { /* Local saves never enqueue network work. */ }
        scope.launch {
            repository.preferences.flow.map { Triple(it.account, it.syncMinutes, it.wifiOnly) to it.server }
                .distinctUntilChanged().collect { SyncWorker.schedule(this@Text2KvApp, repository.settings()) }
        }
    }
}
class SyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val repository = (applicationContext as Text2KvApp).repository
        val s = repository.settings()
        if (s.server.isBlank() || inputData.getString("account") != s.account) return Result.success()
        if (s.wifiOnly) {
            val manager = applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as android.net.ConnectivityManager
            if (manager.isActiveNetworkMetered) return Result.retry()
        }
        return try {
            repository.sync(manual = inputData.getBoolean("manual", false), uploadOnly = inputData.getBoolean("uploadOnly", false))
            Result.success()
        } catch (e: CancellationException) { throw e }
        catch (_: ApiException) { Result.failure() } // Persisted cooldown handles future attempts; no retry storm.
        catch (_: Exception) { Result.failure() }
    }
    companion object {
        private fun constraints(s: Settings) = Constraints.Builder()
            .setRequiredNetworkType(if (s.wifiOnly) NetworkType.UNMETERED else NetworkType.CONNECTED).build()
        suspend fun schedule(context: Context, s: Settings) {
            val wm = WorkManager.getInstance(context)
            // Cancel v1.0.0 chains and the previous configuration before installing the new schedule.
            wm.cancelUniqueWork("sync"); wm.cancelUniqueWork("periodic-sync")
            val state = context.getSharedPreferences("sync-schedule", Context.MODE_PRIVATE)
            val signature = "${s.account}:${s.server}:${s.syncMinutes}:${s.wifiOnly}"
            val changed = state.getString("configuration", null) != signature
            if (changed) {
                withContext(Dispatchers.IO) {
                    wm.cancelUniqueWork("scheduled-sync").result.get()
                    wm.cancelUniqueWork("manual-sync").result.get()
                }
                state.edit().putString("configuration", signature).apply()
            }
            val preferences = (context.applicationContext as Text2KvApp).repository.preferences
            val timing = preferences.syncTiming.first()
            val now = System.currentTimeMillis()
            if (s.server.isBlank() || s.syncMinutes == 0) {
                preferences.timing(s.account,timing.copy(nextAt=0))
                return
            }
            val next = if(!changed && timing.lastAttempt==0L && timing.nextAt>0) timing.nextAt else SyncPolicy.next(s.syncMinutes, timing.lastAttempt, timing.blockedUntil, now)
            preferences.timing(s.account,timing.copy(nextAt=next))
            val delay = (next - now).coerceAtLeast(0)
            val request = PeriodicWorkRequestBuilder<SyncWorker>(s.syncMinutes.toLong(), TimeUnit.MINUTES)
                .setInitialDelay(delay, TimeUnit.MILLISECONDS).setConstraints(constraints(s))
                .setInputData(workDataOf("account" to s.account))
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 1, TimeUnit.MINUTES).build()
            wm.enqueueUniquePeriodicWork("scheduled-sync", ExistingPeriodicWorkPolicy.KEEP, request)
        }
        fun manual(context: Context, s: Settings, uploadOnly: Boolean = false) {
            val request = OneTimeWorkRequestBuilder<SyncWorker>().setConstraints(constraints(s))
                .setInputData(workDataOf("account" to s.account, "manual" to true, "uploadOnly" to uploadOnly))
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 1, TimeUnit.MINUTES).build()
            WorkManager.getInstance(context).enqueueUniqueWork("manual-sync", ExistingWorkPolicy.KEEP, request)
        }
    }
}
