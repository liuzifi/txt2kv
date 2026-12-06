package app.text2kv.data

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.datastore.preferences.core.*
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.*
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

private val Context.preferences by preferencesDataStore("settings")
data class Settings(val server: String = "", val account: String = "local", val theme: String = "system", val fontSize: Int = 16, val lineNumbers: Boolean = true, val wifiOnly: Boolean = false, val extension: String = "md", val layout: String = "edit", val autosaveMs: Int = 500, val historyDays: Int = 30, val historyCount: Int = 30, val pageSize: Int = 60, val naming: String = "prompt", val cacheMb: Int = 32, val recent: String = "", val releases: String = "liuzifi/txt2kv", val syncMinutes: Int = 30)
data class SyncTiming(val lastAttempt: Long = 0, val lastSuccess: Long = 0, val blockedUntil: Long = 0, val failures: Int = 0, val authRequired: Boolean = false, val nextAt: Long = 0)
class Preferences(private val context: Context) {
    val syncTiming: Flow<SyncTiming> = context.preferences.data.map { p ->
        val account = p[stringPreferencesKey("account")] ?: "local"
        SyncTiming(p[longPreferencesKey("attempt:$account")] ?: 0, p[longPreferencesKey("success:$account")] ?: 0,
            p[longPreferencesKey("blocked:$account")] ?: 0, p[intPreferencesKey("failures:$account")] ?: 0,
            p[booleanPreferencesKey("auth:$account")] ?: false, p[longPreferencesKey("next:$account")] ?: 0)
    }
    suspend fun timing(account: String, value: SyncTiming) { context.preferences.edit { p ->
        p[longPreferencesKey("attempt:$account")] = value.lastAttempt
        p[longPreferencesKey("success:$account")] = value.lastSuccess
        p[longPreferencesKey("blocked:$account")] = value.blockedUntil
        p[intPreferencesKey("failures:$account")] = value.failures
        p[booleanPreferencesKey("auth:$account")] = value.authRequired
        p[longPreferencesKey("next:$account")] = value.nextAt
    } }
    val flow: Flow<Settings> = context.preferences.data.map { p -> Settings(
        p[stringPreferencesKey("server")] ?: "", p[stringPreferencesKey("account")] ?: "local",
        p[stringPreferencesKey("theme")] ?: "system", p[intPreferencesKey("font")] ?: 16,
        p[booleanPreferencesKey("lines")] ?: true, p[booleanPreferencesKey("wifi")] ?: false,
        p[stringPreferencesKey("ext")] ?: "md", p[stringPreferencesKey("layout")] ?: "edit",
        p[intPreferencesKey("autosave")] ?: 500, p[intPreferencesKey("days")] ?: 30,
        p[intPreferencesKey("count")] ?: 30, p[intPreferencesKey("page")] ?: 60,
        p[stringPreferencesKey("naming")] ?: "prompt", p[intPreferencesKey("cache")] ?: 32,
        p[stringPreferencesKey("recent")] ?: "", p[stringPreferencesKey("releases")] ?: "liuzifi/txt2kv", SyncPolicy.interval(p[intPreferencesKey("syncMinutes")] ?: 30)
    ) }
    suspend fun disconnect(account: String) { context.preferences.edit { p ->
        if(p[stringPreferencesKey("account")] == account || (account=="local" && p[stringPreferencesKey("account")]==null)) {
            p[stringPreferencesKey("server")]=""; p[stringPreferencesKey("recent")]=""
        }
    } }
    suspend fun save(s: Settings) { context.preferences.edit { p ->
        p[stringPreferencesKey("server")] = s.server; p[stringPreferencesKey("account")] = s.account
        p[stringPreferencesKey("theme")] = s.theme; p[intPreferencesKey("font")] = s.fontSize.coerceIn(12, 32)
        p[booleanPreferencesKey("lines")] = s.lineNumbers; p[booleanPreferencesKey("wifi")] = s.wifiOnly
        p[stringPreferencesKey("ext")] = s.extension; p[stringPreferencesKey("layout")] = s.layout
        p[intPreferencesKey("autosave")] = s.autosaveMs.coerceIn(200, 10000)
        p[intPreferencesKey("days")] = s.historyDays.coerceIn(1,3650); p[intPreferencesKey("count")] = s.historyCount.coerceIn(1,100)
        p[intPreferencesKey("page")] = s.pageSize.coerceIn(10,200); p[stringPreferencesKey("naming")] = s.naming
        p[intPreferencesKey("cache")] = s.cacheMb.coerceIn(8,256); p[stringPreferencesKey("recent")] = s.recent
        p[stringPreferencesKey("releases")] = s.releases; p[intPreferencesKey("syncMinutes")] = SyncPolicy.interval(s.syncMinutes)
    } }
}
/** Credentials live only in noBackupFilesDir, encrypted with a non-exportable device key. */
class CredentialVault(context: Context) {
    private val dir = java.io.File(context.noBackupFilesDir, "auth").apply { mkdirs() }
    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey("text2kv.auth", null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder("text2kv.auth", KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
    }
    private fun file(account: String) = java.io.File(dir, account.toByteArray().let { java.security.MessageDigest.getInstance("SHA-256").digest(it).joinToString("") { b -> "%02x".format(b) } })
    @Synchronized fun read(account: String): org.json.JSONObject {
        val f = file(account); if (!f.exists()) return org.json.JSONObject()
        val bytes = f.readBytes(); val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes.copyOfRange(0,12)))
        return org.json.JSONObject(String(cipher.doFinal(bytes.copyOfRange(12, bytes.size)), Charsets.UTF_8))
    }
    @Synchronized fun write(account: String, data: org.json.JSONObject) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding"); cipher.init(Cipher.ENCRYPT_MODE, key())
        val f = file(account); val tmp = java.io.File(dir, f.name + ".tmp")
        java.io.FileOutputStream(tmp).use { it.write(cipher.iv + cipher.doFinal(data.toString().toByteArray(Charsets.UTF_8))); it.fd.sync() }
        check(tmp.renameTo(f)) { "无法持久保存认证" }
    }
    @Synchronized fun clear(account: String) { file(account).delete() }
}
