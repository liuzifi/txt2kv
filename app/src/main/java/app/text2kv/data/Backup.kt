package app.text2kv.data

import app.text2kv.network.json
import app.text2kv.network.objects
import org.json.JSONArray
import org.json.JSONObject

object Backup {
    data class Entry(val name: String,val content: String,val tags: String="[]",val folder: String="",val pinned: Boolean=false)
    fun parse(text: String): List<Entry> {
        require(text.toByteArray().size<=32*1024*1024) { "备份文件超过 32 MiB" }
        val root=JSONObject(text)
        val entries=if(root.optString("format")=="text2kv") {
            require(root.getInt("version")==1) { "不支持此备份版本" }
            root.getJSONArray("documents").objects().map { Entry(it.getString("name"),it.getString("content"),(it.optJSONArray("tags") ?: JSONArray()).toString(),it.optString("folder"),it.optBoolean("pinned")) }
        } else root.keys().asSequence().map { key -> require(root.get(key) is String) { "旧格式正文必须为字符串" }; Entry(key,root.getString(key)) }.toList()
        require(entries.size<=10000 && entries.map { it.name }.distinct().size==entries.size) { "备份过大或含重复名称" }
        entries.forEach { Repository.validateName(it.name); JSONArray(it.tags).let { tags -> (0 until tags.length()).forEach { i -> require(tags.get(i) is String) } } }
        return entries
    }
    fun encode(docs: List<Document>,folders: List<Folder>): String {
        require(docs.all { it.loaded }) { "部分正文未缓存，请先下载离线包；本次未导出" }
        return json("format" to "text2kv","version" to 1,"documents" to JSONArray(docs.filter { !it.deleted }.map { d -> json("name" to d.name,"content" to d.content,"tags" to JSONArray(d.tags),"folder" to (folders.find { it.id==d.folder }?.name ?: ""),"pinned" to d.pinned) })).toString(2)
    }
    suspend fun import(repository: Repository,entries: List<Entry>,strategy: String,progress: (Int,Int)->Unit): List<String> {
        val s=repository.settings(); val failures=mutableListOf<String>()
        entries.forEachIndexed { i,entry ->
            try {
                val existing=repository.store.docs(s.account).find { it.name==entry.name }
                if(existing!=null && strategy=="skip") { progress(i+1,entries.size); return@forEachIndexed }
                val folder=if(entry.folder.isBlank()) "" else {
                    var found=repository.store.folders(s.account).find { it.name==entry.folder && !it.deleted }
                    if(found==null) { repository.createFolder(entry.folder); found=repository.store.folders(s.account).first { it.name==entry.folder && !it.deleted } }; found.id
                }
                val id=if(existing!=null && strategy=="overwrite") { repository.load(existing.id); existing.id }
                else repository.create(if(existing!=null) entry.name+"-导入-"+System.currentTimeMillis() else entry.name,entry.content,folder)
                repository.mutate(id) { it.copy(content=entry.content,tags=entry.tags,pinned=entry.pinned,folder=folder,deleted=false) }
            } catch(e: kotlinx.coroutines.CancellationException) { throw e } catch(_: Exception) { failures+=entry.name }
            progress(i+1,entries.size)
        }
        return failures
    }
}
