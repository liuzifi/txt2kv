package app.text2kv.update

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.core.content.FileProvider
import app.text2kv.BuildConfig
import app.text2kv.data.readLimited
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

object Updater {
    data class Release(val version: String,val code: Int,val url: String,val sha256: String,val notes: String)
    private val client=OkHttpClient.Builder().callTimeout(120,TimeUnit.SECONDS).build()
    private fun get(url: String,limit: Int): ByteArray {
        require(Uri.parse(url).scheme=="https")
        client.newCall(Request.Builder().url(url).build()).execute().use {response ->
            check(response.isSuccessful) {"更新服务请求失败（${response.code}）"}
            val bytes=response.body!!.byteStream().use { it.readLimited(limit) }
            check(bytes.size<=limit) {"更新数据过大"};return bytes
        }
    }
    suspend fun check(repository: String): Release = withContext(Dispatchers.IO) {
        require(repository.matches(Regex("[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+")))
        val root="https://github.com/$repository/releases/latest/download/"
        val metadata=JSONObject(String(get(root+"version.json",1024*1024),Charsets.UTF_8))
        require(metadata.getString("applicationId")==BuildConfig.APPLICATION_ID)
        val name=metadata.getString("versionName"); val code=metadata.getInt("versionCode")
        val asset=metadata.getString("asset"); val hash=metadata.getString("sha256")
        require(asset=="text2kv-v$name.apk" && hash.matches(Regex("[a-fA-F0-9]{64}")))
        Release(name,code,root+asset,hash,metadata.optString("notes"))
    }
    suspend fun download(context: Context,release: Release,progress: (Int)->Unit): File = withContext(Dispatchers.IO) {
        val dir=File(context.cacheDir,"updates").apply {mkdirs()}; val part=File(dir,"update.part"); val file=File(dir,"update.apk")
        try {
            client.newCall(Request.Builder().url(release.url).build()).execute().use {response ->
                check(response.isSuccessful); val body=response.body!!; val total=body.contentLength(); var count=0L
                part.outputStream().use {out-> body.byteStream().use {input-> val buffer=ByteArray(65536);while(true) {val n=input.read(buffer);if(n<0) break;count+=n;check(count<=128L*1024*1024) {"APK 超过大小限制"};out.write(buffer,0,n);withContext(Dispatchers.Main) {progress(if(total>0) (count*100/total).toInt().coerceIn(0,100) else 0)}} } }
            }
            val hash=part.inputStream().use {input -> val digest=MessageDigest.getInstance("SHA-256");val buffer=ByteArray(65536);while(true) {val n=input.read(buffer);if(n<0) break;digest.update(buffer,0,n)};digest.digest().joinToString("") {"%02x".format(it)} }
            check(hash.equals(release.sha256,true)) {"APK SHA-256 不匹配"}
            val flags=if(Build.VERSION.SDK_INT>=28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
            @Suppress("DEPRECATION") val archive=context.packageManager.getPackageArchiveInfo(part.absolutePath,flags) ?: error("APK 解析失败")
            @Suppress("DEPRECATION") val current=context.packageManager.getPackageInfo(context.packageName,flags)
            check(archive.packageName==context.packageName) {"APK 包名不匹配"}
            val code=if(Build.VERSION.SDK_INT>=28) archive.longVersionCode else { @Suppress("DEPRECATION") archive.versionCode.toLong() }
            check(code==release.code.toLong() && code>BuildConfig.VERSION_CODE && archive.versionName==release.version) {"APK 版本不匹配或不是更新"}
            @Suppress("DEPRECATION") val installed: List<android.content.pm.Signature> =
                (if(Build.VERSION.SDK_INT>=28) current.signingInfo?.apkContentsSigners else current.signatures)?.toList() ?: emptyList()
            @Suppress("DEPRECATION") val incoming: List<android.content.pm.Signature> =
                (if(Build.VERSION.SDK_INT>=28) archive.signingInfo?.apkContentsSigners else archive.signatures)?.toList() ?: emptyList()
            check(installed.isNotEmpty() && installed.toSet()==incoming.toSet()) {"APK 签名与当前安装不同，拒绝升级"}
            check(part.renameTo(file)); file
        } catch(e: Exception) {part.delete();throw e}
    }
    fun install(context: Context,file: File) {
        if(!context.packageManager.canRequestPackageInstalls()) {
            context.startActivity(Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:${context.packageName}")))
            error("请允许此应用安装更新，然后再次点击安装")
        }
        val uri=FileProvider.getUriForFile(context,context.packageName+".files",file)
        context.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/vnd.android.package-archive").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK))
    }
}
