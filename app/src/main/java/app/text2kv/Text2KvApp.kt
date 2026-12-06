package app.text2kv

import android.app.Application
import android.content.Context
import androidx.room.Room
import androidx.work.*
import app.text2kv.data.*
import app.text2kv.network.ApiException
import kotlinx.coroutines.flow.first
import java.util.concurrent.TimeUnit

class Text2KvApp : Application() {
    lateinit var repository: Repository
        private set
    override fun onCreate() {
        super.onCreate()
        val database = Room.databaseBuilder(this, AppDatabase::class.java, "text2kv.db").build()
        repository = Repository(database, Preferences(this), CredentialVault(this)) { SyncWorker.enqueue(this) }
        SyncWorker.enqueue(this)
    }
}
class SyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val repository=(applicationContext as Text2KvApp).repository
        val s=repository.preferences.flow.first()
        if(s.server.isBlank()) return Result.success()
        if(s.wifiOnly) {
            val manager=applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as android.net.ConnectivityManager
            if(manager.isActiveNetworkMetered) return Result.retry()
        }
        return try { repository.sync(); Result.success() }
        catch(e: ApiException) { if(e.status==401 || e.status==403 || (e.status in 400..499 && e.status!=429)) Result.failure() else Result.retry() }
        catch(e: kotlinx.coroutines.CancellationException) { throw e }
        catch(_: Exception) { Result.retry() }
    }
    companion object {
        fun enqueue(context: Context) {
            val constraints=Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
            val request=OneTimeWorkRequestBuilder<SyncWorker>().setConstraints(constraints).setBackoffCriteria(BackoffPolicy.EXPONENTIAL,30,TimeUnit.SECONDS).build()
            WorkManager.getInstance(context).enqueueUniqueWork("sync",ExistingWorkPolicy.APPEND_OR_REPLACE,request)
            val periodic=PeriodicWorkRequestBuilder<SyncWorker>(15,TimeUnit.MINUTES).setConstraints(constraints).build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork("periodic-sync",ExistingPeriodicWorkPolicy.KEEP,periodic)
        }
    }
}
