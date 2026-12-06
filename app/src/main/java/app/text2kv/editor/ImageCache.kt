package app.text2kv.editor

import android.content.Context
import android.webkit.WebResourceResponse
import app.text2kv.data.readLimited
import okhttp3.Cache
import okhttp3.CacheControl
import okhttp3.OkHttpClient
import okhttp3.Request
import java.util.concurrent.TimeUnit

/** Separate unauthenticated client: preview images never receive server cookies or API keys. */
class ImageCache(context: Context,capacityMb: Int) {
    private val connectivity=context.getSystemService(Context.CONNECTIVITY_SERVICE) as android.net.ConnectivityManager
    private val client=OkHttpClient.Builder().cache(Cache(java.io.File(context.cacheDir,"markdown-images"),capacityMb.coerceIn(8,256)*1024L*1024))
        .followRedirects(false).followSslRedirects(false).connectTimeout(8,TimeUnit.SECONDS).callTimeout(15,TimeUnit.SECONDS).build()
    fun response(url: String): WebResourceResponse {
        try {
            require(url.startsWith("https://"))
            val request=Request.Builder().url(url).apply {
                if(connectivity.activeNetwork==null) cacheControl(CacheControl.FORCE_CACHE)
            }.build()
            client.newCall(request).execute().use { r ->
                check(r.isSuccessful)
                val type=r.header("Content-Type").orEmpty().substringBefore(';').lowercase()
                require(type in listOf("image/png","image/jpeg","image/gif","image/webp","image/avif"))
                val bytes=r.body!!.byteStream().use {it.readLimited(8*1024*1024)}
                return WebResourceResponse(type,null,bytes.inputStream())
            }
        } catch(_:Exception) {
            val placeholder="<svg xmlns='http://www.w3.org/2000/svg' width='300' height='70'><rect width='300' height='70' fill='#e8edf3'/><text x='12' y='40' fill='#39475c'>Image unavailable offline</text></svg>"
            return WebResourceResponse("image/svg+xml","UTF-8",placeholder.byteInputStream())
        }
    }
    fun close() {client.cache?.close();client.dispatcher.executorService.shutdown()}
}
