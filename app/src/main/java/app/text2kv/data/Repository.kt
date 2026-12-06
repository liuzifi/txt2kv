package app.text2kv.data

import app.text2kv.editor.SearchText
import androidx.room.withTransaction
import app.text2kv.network.*
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.*
import java.util.UUID

class Repository(val db: AppDatabase, val preferences: Preferences, val vault: CredentialVault, private val enqueue: () -> Unit) {
    val store = db.store()
    private val syncLock = Mutex()
    suspend fun settings() = preferences.flow.first()
    suspend fun api(): Api { val s = settings(); check(s.server.isNotBlank()) { "请先配置服务器并登录" }; return Api(s.server, s.account, vault) }
    suspend fun connect(server: String, token: String, identity: String) = syncLock.withLock {
        val normalized = Api.normalize(server)
        require(identity.isNotBlank()) { "请输入账户缓存名称" }
        val account = UUID.nameUUIDFromBytes((normalized + identity.trim()).toByteArray()).toString()
        Api(normalized, account, vault).login(token)
        preferences.save(settings().copy(server = normalized, account = account)); enqueue()
    }
    suspend fun create(name: String, content: String = "", folder: String = ""): String {
        validateName(name)
        val d = Document(account = settings().account, name = name.trim(), content = content, folder = folder, initials = initials(name), summary = content.take(120))
        db.withTransaction { store.put(d); queue(d) }; enqueue(); return d.id
    }
    suspend fun edit(id: String, content: String) = mutate(id) { it.copy(content = content, summary = content.replace(Regex("\\s+"), " ").take(120)) }
    suspend fun mutate(id: String, transform: (Document) -> Document) {
        db.withTransaction {
            val old = store.doc(id) ?: return@withTransaction
            check(old.loaded) { "正文尚未缓存，请联网加载后再编辑" }
            val next = transform(old).copy(revision = old.revision + 1, updatedAt = System.currentTimeMillis())
            if(next == old) return@withTransaction
            if(next.content != old.content || next.deleted) store.put(HistorySnapshot(docId = id, account = old.account, content = old.content, source = if(next.deleted) "删除恢复副本" else "本地"))
            store.put(next.copy(initials = initials(next.name))); queue(next)
        }
        val s = settings(); store.pruneHistory(id, System.currentTimeMillis() - s.historyDays * 86400000L); store.limitHistory(id, s.historyCount)
        enqueue()
    }
    private suspend fun queue(d: Document) {
        val previous=store.operations(d.account).find {it.id=="doc:${d.id}"}
        store.put(PendingOperation("doc:${d.id}",d.account,d.id,"document",d.revision,uncertain=previous?.uncertain ?: false))
    }
    private suspend fun markUncertain(op: PendingOperation) {
        db.withTransaction {store.operations(op.account).find {it.id==op.id}?.let {store.put(it.copy(uncertain=true))}}
    }
    suspend fun createFolder(name: String) {
        require(name.isNotBlank()); val f = Folder(account = settings().account, name = name.trim())
        db.withTransaction { store.put(f); store.put(PendingOperation("folder:${f.id}",f.account,f.id,"folder",1)) }; enqueue()
    }
    suspend fun changeFolder(f: Folder, name: String = f.name, delete: Boolean = false) {
        require(name.isNotBlank())
        db.withTransaction {
            store.put(f.copy(name = name.trim(), deleted = delete))
            val old = store.operations(f.account).find { it.id == "folder:${f.id}" }
            store.put(PendingOperation("folder:${f.id}", f.account, f.id, "folder", (old?.revision ?: 0) + 1))
            if(delete) store.docs(f.account).filter { it.folder == f.id }.forEach { d -> val n = d.copy(folder = "", revision = d.revision + 1); store.put(n); queue(n) }
        }; enqueue()
    }
    suspend fun renameTag(old: String, new: String?, progress: (Int, Int) -> Unit): List<String> {
        val docs = store.docs(settings().account).filter { old in JSONArray(it.tags).strings() }
        val failures = mutableListOf<String>()
        docs.forEachIndexed { index, d ->
            try { mutate(d.id) { it.copy(tags = JSONArray((JSONArray(it.tags).strings().filter { t -> t != old } + listOfNotNull(new?.trim()?.takeIf { t -> t.isNotBlank() })).distinct()).toString()) } }
            catch (_: Exception) { failures += d.name }; progress(index+1, docs.size)
        }; return failures
    }
    suspend fun load(id: String, force: Boolean = false) {
        val d = store.doc(id) ?: return
        if(d.loaded && !force) return
        val remote = api().read(d.remoteKey ?: d.name)
        db.withTransaction {
            val current = store.doc(id) ?: return@withTransaction
            if(current.revision != current.syncedRevision && current.loaded) {
                if(remote.value != current.baseContent && remote.value != current.content) conflict(current, remote, "远端内容已改变")
            } else store.put(current.copy(content=remote.value, baseContent=remote.value, baseTimestamp=remote.timestamp, loaded=true, verifiedAt=System.currentTimeMillis()))
        }
    }
    suspend fun offline(folder: String? = null, progress: (Int, Int) -> Unit) {
        val docs = store.docs(settings().account).filter { !it.deleted && (folder == null || it.folder == folder) }
        docs.forEachIndexed { i,d -> load(d.id, true); progress(i+1, docs.size) }
    }
    private suspend fun conflict(d: Document, r: RemoteDoc?, reason: String) {
        store.put(SyncConflict(d.id,d.account,d.baseContent,d.content,r?.value ?: "",r?.timestamp ?: 0,reason))
        store.put(d.copy(conflict=true))
    }
    suspend fun resolve(id: String, content: String, keepBoth: Boolean) {
        val c = store.conflict(id) ?: return
        val d = store.doc(id) ?: return
        if(keepBoth) create(d.name + "-本地副本-" + System.currentTimeMillis(), d.content, d.folder)
        db.withTransaction {
            val current = store.doc(id) ?: return@withTransaction
            val n = current.copy(content=content, baseContent=c.remote, baseTimestamp=c.remoteTimestamp, remoteKey=if(c.remoteTimestamp == 0L) null else current.remoteKey, conflict=false, deleted=false, loaded=true, revision=current.revision+1)
            store.put(n); queue(n); store.removeConflict(id)
        }; enqueue()
    }
    /** One process-wide repository mutex also serializes foreground offline downloads with sync. */
    suspend fun sync() = syncLock.withLock {
        val s = settings(); if(s.server.isBlank()) return@withLock
        val api = Api(s.server,s.account,vault)
        try {
            store.put(SyncRun(s.account,"正在同步"))
            for(op in store.operations(s.account).sortedBy { if(it.kind == "folder") 0 else 1 }) {
                try {
                    if(op.kind == "folder") syncFolder(api,op) else syncDoc(api,op)
                } catch(e: Exception) {
                    if(e is kotlinx.coroutines.CancellationException) throw e
                    db.withTransaction {
                        val latest=store.operations(op.account).find { it.id==op.id }
                        if(latest!=null) store.put(latest.copy(attempts=latest.attempts+1,error=if(e is ApiException) e.message.orEmpty() else "网络或本地错误；保留队列，下次先核验远端",uncertain=true))
                    }
                    throw e
                }
            }
            pull(api,s.account)
            store.put(SyncRun(s.account,"同步完成；KV 为最终一致，后续仍会校验"))
        } catch(e: Exception) {
            if(e is kotlinx.coroutines.CancellationException) throw e
            store.put(SyncRun(s.account, if(e is ApiException) e.message.orEmpty() else "同步未完成，草稿和队列已保留")); throw e
        }
    }
    private suspend fun syncFolder(api: Api, op: PendingOperation) {
        val f = store.folders(op.account).find { it.id == op.target } ?: run { store.acknowledge(op.id,op.revision); return }
        var remote = f.remoteId
        val list = api.folders()
        if(f.deleted) {
            if(remote != null && list.any { it.getString("id") == remote }) api.request("api/folders","DELETE",json("id" to remote))
            db.withTransaction { store.removeFolder(f.id); store.acknowledge(op.id,op.revision) }; return
        }
        if(remote == null) {
            // A timeout during folder creation has no mutationId. Require explicit reconciliation, never create twice.
            if(op.uncertain) throw IllegalStateException("文件夹创建结果不确定，请在同步中心核对并映射远端文件夹")
            markUncertain(op)
            remote = (api.request("api/folders","POST",json("name" to f.name)) as JSONObject).getString("id")
        } else if(list.find { it.getString("id") == remote }?.getString("name") != f.name) {
            api.request("api/folder-rename","POST",json("id" to remote,"name" to f.name))
        }
        db.withTransaction { val latest=store.folders(op.account).find { it.id==f.id }; if(latest!=null) store.put(latest.copy(remoteId=remote)); store.acknowledge(op.id,op.revision) }
    }
    suspend fun reconcileFolder(id: String, remoteId: String) {
        val s=settings(); val remote=api().folders().first { it.getString("id")==remoteId }
        db.withTransaction { val f=store.folders(s.account).first { it.id==id }; store.put(f.copy(remoteId=remote.getString("id"))); store.put(PendingOperation("folder:$id",s.account,id,"folder",System.currentTimeMillis())) }; enqueue()
    }
    private suspend fun syncDoc(api: Api, op: PendingOperation) {
        var d = store.doc(op.target) ?: run { store.acknowledge(op.id,op.revision); return }
        if(d.conflict) return
        if(!d.loaded) return
        var key=d.remoteKey ?: d.name
        var remote=api.readOrNull(key)
        if(d.deleted) {
            if(remote!=null && (remote.value!=d.baseContent || remote.timestamp!=d.baseTimestamp)) { conflict(d,remote,"删除前发现远端修改"); return }
            if(remote!=null) api.request("api/delete","POST",json("key" to key))
            db.withTransaction { val latest=store.doc(d.id) ?: return@withTransaction; store.put(latest.copy(syncedRevision=d.revision,remoteKey=null)); store.acknowledge(op.id,op.revision) }; return
        }
        if(d.remoteKey!=null && remote==null) {
            val renamed=if(op.uncertain && d.name!=d.remoteKey) api.readOrNull(d.name) else null
            if(renamed!=null && renamed.value==d.baseContent) {
                key=d.name; remote=renamed
                db.withTransaction {val latest=store.doc(d.id) ?: return@withTransaction;store.put(latest.copy(remoteKey=key,baseTimestamp=renamed.timestamp,baseContent=renamed.value))}
            } else {conflict(d,null,"远端已删除；请选择保留为新文档或恢复副本"); return}
        }
        if(d.remoteKey==null && remote!=null && !(op.uncertain && remote.value==d.content)) { conflict(d,remote,"同名文档已存在"); return }
        if(remote!=null && remote.value!=d.baseContent && remote.value!=d.content) {
            val merged=app.text2kv.editor.ThreeWayMerge.merge(d.baseContent,d.content,remote.value)
            if(merged==null) { conflict(d,remote,"本地和远端同时修改"); return }
            val baseRemote=remote
            db.withTransaction {
                val latest=store.doc(d.id) ?: return@withTransaction
                if(latest.revision==d.revision) {
                    val next=latest.copy(content=merged,baseContent=baseRemote.value,baseTimestamp=baseRemote.timestamp,revision=latest.revision+1)
                    store.put(HistorySnapshot(docId=d.id,account=d.account,content=d.content,source="自动合并前本地"));store.put(next);queue(next)
                    enqueue()
                }
            }
            return
        }
        if(key!=d.name) {
            val target=api.readOrNull(d.name)
            if(target!=null) {
                if(op.uncertain && remote==null && target.value==d.baseContent) remote=target
                else { conflict(d,target,"重命名目标已存在"); return }
            } else {markUncertain(op);api.request("api/rename","POST",json("oldKey" to key,"newKey" to d.name))}
            key=d.name
            val renamed=api.read(key)
            remote=renamed
            db.withTransaction { val latest=store.doc(d.id) ?: return@withTransaction; store.put(latest.copy(remoteKey=key,baseTimestamp=renamed.timestamp,baseContent=renamed.value)) }
        }
        val timestamp = if(remote?.value == d.content) remote.timestamp else api.save(key,d.content,remote?.timestamp ?: 0)
        // Capture uploaded revision; never acknowledge a later edit made while the request was running.
        db.withTransaction {
            val latest=store.doc(d.id) ?: return@withTransaction
            store.put(latest.copy(remoteKey=key,baseContent=d.content,baseTimestamp=timestamp,acknowledgedAt=System.currentTimeMillis()))
        }
        val list=api.list(); val meta=list.find { it.getString("key")==key }
        if(meta==null && System.currentTimeMillis()-d.acknowledgedAt>120000 && d.remoteKey!=null) throw IllegalStateException("目录可见性延迟")
        if((meta?.optBoolean("pinned") ?: false)!=d.pinned) {
            if(op.uncertain) throw IllegalStateException("置顶结果不确定，请待目录收敛后重试")
            markUncertain(op)
            api.request("api/pin","POST",json("key" to key))
        }
        api.request("api/save-tags","POST",json("key" to key,"tags" to JSONArray(d.tags)))
        val remoteFolder = if(d.folder.isEmpty()) "" else store.folders(d.account).find { it.id==d.folder }?.remoteId ?: throw IllegalStateException("文件夹尚未同步")
        api.request("api/folder-move","POST",json("docKey" to key,"folderId" to remoteFolder))
        db.withTransaction {
            val latest=store.doc(d.id) ?: return@withTransaction
            store.put(latest.copy(syncedRevision=d.revision,baseMetadata=json("pinned" to d.pinned,"tags" to JSONArray(d.tags),"folderId" to remoteFolder).toString()))
            store.acknowledge(op.id,op.revision)
            if(latest.revision!=d.revision) queue(latest)
        }
    }
    private suspend fun pull(api: Api, account: String) {
        val list=api.list(); val folderList=api.folders(); val now=System.currentTimeMillis()
        for(r in folderList) {
            val id=r.getString("id"); val existing=store.folders(account).find { it.remoteId==id }
            if(existing==null) store.put(Folder(account=account,name=r.getString("name"),remoteId=id))
            else if(store.operations(account).none { it.target==existing.id }) store.put(existing.copy(name=r.getString("name")))
        }
        for(item in list) {
            val key=item.getString("key"); val ts=item.optLong("ts"); val local=store.docs(account).find { it.remoteKey==key || (it.remoteKey==null && it.name==key) }
            val folder=store.folders(account).find { it.remoteId==item.optString("folderId") }?.id ?: ""
            if(local==null) {
                store.put(Document(account=account,name=key,remoteKey=key,loaded=false,revision=0,syncedRevision=0,baseTimestamp=ts,pinned=item.optBoolean("pinned"),folder=folder,tags=(item.optJSONArray("tags") ?: JSONArray()).toString(),summary=item.optString("summary"),initials=initials(key),updatedAt=ts))
            } else {
                if(local.deleted || local.conflict || local.revision!=local.syncedRevision) continue
                if(now-local.acknowledgedAt<120000 && ts!=local.baseTimestamp) continue
                var next=local.copy(pinned=item.optBoolean("pinned"),folder=folder,tags=(item.optJSONArray("tags") ?: JSONArray()).toString(),summary=item.optString("summary"))
                if(local.loaded && (ts!=local.baseTimestamp || now-local.verifiedAt>86400000)) {
                    val r=api.read(key)
                    next=next.copy(content=r.value,baseContent=r.value,baseTimestamp=r.timestamp,verifiedAt=now,updatedAt=r.timestamp)
                } else if(!local.loaded) next=next.copy(baseTimestamp=ts)
                db.withTransaction { val current=store.doc(local.id); if(current?.revision==local.revision) store.put(next) }
            }
        }
        // Absence is considered only after a complete list and a separate 404; never silently discard content.
        for(d in store.docs(account).filter { it.remoteKey!=null && !it.deleted && !it.conflict && now-it.acknowledgedAt>120000 }) {
            if(list.none { it.getString("key")==d.remoteKey } && api.readOrNull(d.remoteKey!!) == null) conflict(d,null,"远端文档缺失，本地副本已保留")
        }
    }
    suspend fun refreshShares() {
        val s=settings(); val items=(api().request("api/shares") as JSONArray).objects()
        db.withTransaction { store.clearShares(s.account); items.forEach { store.put(ShareCache(it.getString("shareKey"),s.account,it.optString("originalKey"),it.optString("expiration"))) } }
    }
    suspend fun share(d: Document, days: Int, force: Boolean): String {
        check(d.remoteKey!=null && d.syncedRevision==d.revision) { "请先完成文档同步" }
        val api=api()
        // Deliberately no automatic retry: resetting a share is non-idempotent.
        val r=api.request("api/share","POST",json("key" to d.remoteKey,"days" to days,"forceNew" to force)) as JSONObject
        refreshShares(); return api.shareUrl(r.getString("shareKey"),settings().extension)
    }
    suspend fun revoke(id: String) { api().request("api/shares","DELETE",json("shareKey" to id)); store.removeShare(id) }
    suspend fun remoteHistory(d: Document) {
        val api=api(); val list=(api.request(api.query("api/history","key",d.remoteKey ?: d.name)) as JSONArray).objects()
        list.forEach { item -> val r=api.request(api.query("api/history-view","snapKey",item.getString("snapKey"))) as JSONObject
            store.put(HistorySnapshot(id=d.account+item.getString("snapKey"),docId=d.id,account=d.account,content=r.getString("value"),timestamp=item.optLong("ts"),source="服务器")) }
    }
    suspend fun clearAccountCache(account: String, confirmation: String, discardPending: Boolean) = syncLock.withLock {
        require(confirmation=="删除本地草稿") {"请输入完整确认文字"}
        check(settings().account==account) {"账户已改变，请重新确认"}
        db.withTransaction {
            val pending=store.operations(account).isNotEmpty() || store.docs(account).any {it.conflict || it.revision!=it.syncedRevision}
            check(!pending || discardPending) {"仍有待同步内容或冲突，请明确确认放弃"}
            store.clearOperations(account);store.clearConflicts(account);store.clearHistory(account);store.clearShares(account);store.clearFolders(account);store.clearDocuments(account);store.clearRun(account)
        }
        preferences.disconnect(account)
        vault.clear(account)
    }
    suspend fun retry() {
        val s=settings(); store.operations(s.account).forEach { store.put(it.copy(error="")) }; enqueue()
    }
    companion object {
        fun validateName(name: String) { require(name.isNotBlank() && name.length<=512 && !name.startsWith("share_") && !name.startsWith("folder_") && !name.startsWith("fdoc_") && !name.startsWith("hist_") && name!="__t2kv_settings" && !name.contains('\u0000') && !name.endsWith("/share")) { "文档名为空、过长或属于服务保留名称" } }
        fun initials(name: String): String {
            val collator=android.icu.text.Collator.getInstance(android.icu.util.ULocale("zh_CN@collation=pinyin"))
            return SearchText.initials(name) {a,b -> collator.compare(a,b)}
        }
    }
}
