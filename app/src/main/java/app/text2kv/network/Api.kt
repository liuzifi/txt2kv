package app.text2kv.network

import app.text2kv.data.CredentialVault
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.*
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.*
import java.io.IOException
import java.util.concurrent.TimeUnit

class ApiException(val status: Int) : IOException(when(status) { 401,403 -> "认证已过期，请在设置重新登录"; 409 -> "远端版本冲突"; 404 -> "远端对象不存在"; 429 -> "请求过于频繁，稍后重试"; else -> "服务器请求失败（$status）" })
fun json(vararg pairs: Pair<String, Any?>) = JSONObject().apply { pairs.forEach { put(it.first, it.second ?: JSONObject.NULL) } }
fun JSONArray.objects(): List<JSONObject> = (0 until length()).map { getJSONObject(it) }
fun JSONArray.strings(): List<String> = (0 until length()).map { getString(it) }
data class RemoteDoc(val value: String, val timestamp: Long, val metadata: JSONObject)
open class Api(val server: String, private val account: String, private val vault: CredentialVault) {
    val origin = normalize(server).toHttpUrl()
    private val jar = object : CookieJar {
        override fun loadForRequest(url: HttpUrl): List<Cookie> {
            if (!sameOrigin(url)) return emptyList()
            val raw = vault.read(account).optJSONArray("cookies") ?: JSONArray()
            return raw.strings().mapNotNull { Cookie.parse(origin, it) }.filter { it.expiresAt > System.currentTimeMillis() && it.matches(url) }
        }
        override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
            if (!sameOrigin(url)) return
            val data = vault.read(account)
            val old = loadForRequest(url).associateBy { it.name }.toMutableMap()
            cookies.filter { it.hostOnly && it.domain == origin.host }.forEach { old[it.name] = it }
            data.put("cookies", JSONArray(old.values.filter { it.expiresAt > System.currentTimeMillis() }.map { it.toString() }))
            vault.write(account, data)
        }
    }
    private val client = OkHttpClient.Builder().cookieJar(jar).followRedirects(false).followSslRedirects(false)
        .retryOnConnectionFailure(false).connectTimeout(15, TimeUnit.SECONDS).readTimeout(30, TimeUnit.SECONDS).callTimeout(45, TimeUnit.SECONDS).build()
    private fun sameOrigin(url: HttpUrl) = url.scheme == origin.scheme && url.host == origin.host && url.port == origin.port
    suspend fun login(token: String) {
        request("login", "POST", json("token" to token))
        val data = vault.read(account).put("key", token); vault.write(account, data)
        request("api/list")
    }
    suspend fun logout() { try { request("logout", "POST", json()) } finally { vault.clear(account) } }
    open suspend fun request(path: String, method: String = "GET", body: JSONObject? = null, version: Long? = null): Any = withContext(Dispatchers.IO) {
        val url = origin.resolve(path) ?: error("无效接口路径")
        require(sameOrigin(url))
        val builder = Request.Builder().url(url).header("Accept", "application/json")
        if (path.startsWith("xapi/")) {
            val key = vault.read(account).optString("key")
            if (key.isEmpty()) throw ApiException(401)
            builder.header("X-API-Key", key)
        }
        if (version != null) builder.header("If-Match", version.toString())
        builder.method(method, if (method == "GET") null else (body ?: json()).toString().toRequestBody("application/json; charset=utf-8".toMediaType()))
        client.newCall(builder.build()).execute().use { response ->
            if (!response.isSuccessful) throw ApiException(response.code)
            val raw = response.body?.string() ?: throw IOException("服务器响应为空")
            val parsed = try { JSONTokener(raw).nextValue() } catch (_: JSONException) { throw IOException("服务器返回非 JSON 响应") }
            if (parsed is JSONObject && parsed.optBoolean("ok", true).not()) throw IOException("服务器拒绝操作")
            if (parsed is JSONObject && parsed.has("data")) parsed.get("data") else parsed
        }
    }
    open suspend fun list(): List<JSONObject> {
        val response = request("api/list") as? JSONObject ?: throw IOException("目录响应格式不正确")
        val items = response.optJSONArray("items") ?: throw IOException("目录不完整，停止同步")
        if (response.optBoolean("hasMore", false) || response.optString("cursor").isNotEmpty()) throw IOException("服务器返回不完整目录")
        return items.objects()
    }
    open suspend fun read(key: String): RemoteDoc {
        val data = request("xapi/docs/" + segment(key)) as JSONObject
        val meta = data.optJSONObject("metadata") ?: json()
        return RemoteDoc(data.getString("value"), meta.optLong("timestamp"), meta)
    }
    suspend fun readOrNull(key: String): RemoteDoc? = try { read(key) } catch (e: ApiException) { if(e.status == 404) null else throw e }
    open suspend fun save(key: String, value: String, timestamp: Long): Long = (request("xapi/docs/" + segment(key), "PUT", json("value" to value), timestamp) as JSONObject).getLong("timestamp")
    open suspend fun folders() = (request("api/folders") as JSONArray).objects()
    fun query(path: String, name: String, value: String): String = origin.resolve(path)!!.newBuilder().addQueryParameter(name,value).build().toString().removePrefix(origin.toString())
    fun shareUrl(key: String, ext: String) = origin.newBuilder().addPathSegment("s").addPathSegment(key + if(ext.isBlank()) "" else ".$ext").build().toString()
    fun rawUrl(key: String, ext: String) = origin.newBuilder().addPathSegment(key + if(ext.isBlank()) "" else ".$ext").build().toString()
    companion object {
        fun normalize(value: String): String {
            val url = value.trim().toHttpUrl()
            require(url.scheme == "https" && url.username.isEmpty() && url.password.isEmpty() && url.encodedPath == "/" && url.query == null && url.fragment == null) { "请输入 HTTPS 服务根地址，不含账号、路径或查询参数" }
            return url.toString()
        }
        fun segment(value: String) = java.net.URLEncoder.encode(value, "UTF-8").replace("+", "%20")
    }
}
