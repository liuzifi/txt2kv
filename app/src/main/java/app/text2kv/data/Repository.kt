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
    private val editing = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()
    fun beginEditing(id: String) { editing.add(id) }
    fun endEditing(id: String) { editing.remove(id) }
    suspend fun settings() = preferences.flow.first()
    suspend fun api(): Api { val s = settings(); check(s.server.isNotBlank()) { "请先配置服务器并登录" }; return Api(s.server, s.account, vault) }
    suspend fun connect(server: String, token: String, identity: String) = syncLock.withLock {
        val normalized = Api.normalize(server)
        require(identity.isNotBlank()) { "请输入账户缓存名称" }
        val account = UUID.nameUUIDFromBytes((normalized + identity.trim()).toByteArray()).toString()
        Api(normalized, account, vault).login(token)
        preferences.save(settings().copy(server = normalized, account = account))
        preferences.timing(account, SyncTiming())
    }
    suspend fun create(name: String, content: String = "", folder: String = ""): String {
        validateName(name)
        val d = Document(account = settings().account, name = name.trim(), content = content, folder = folder, initials = initials(name), summary = content.take(120))
        db.withTransaction { store.put(d); queue(d) }; enqueue(); return d.id
    }
    suspend fun edit(id: String, content: String) = mutate(id) { it.copy(content = content, summary = content.replace(Regex("\\s+"), " ").take(120)) }
    suspend fun mutate(id: String, transform: (Document) -> Document) {
        var changed = false
        db.withTransaction {
            val old = store.doc(id) ?: return@withTransaction
            check(old.loaded) { "正文尚未缓存，请联网加载后再编辑" }
            val transformed = transform(old)
            if(transformed == old) return@withTransaction
            if(transformed.name != old.name) {
                require(transformed.name == DocumentNames.normalize(transformed.name))
                DocumentNames.requireAvailable(transformed.name, store.docs(old.account).filter { it.id != old.id }.map { it.name to it.remoteKey })
            }
            val metadataBaseline = if(old.baseMetadata=="{}" && old.remoteKey!=null)
                json("pinned" to old.pinned,"tags" to JSONArray(old.tags),"folderId" to remoteFolderId(old)).toString() else old.baseMetadata
            val next = transformed.copy(revision = old.revision + 1, updatedAt = System.currentTimeMillis(),baseMetadata=metadataBaseline)
            changed = true
            if(next.content != old.content || next.deleted) store.put(HistorySnapshot(docId = id, account = old.account, content = old.content, source = if(next.deleted) "删除恢复副本" else "本地"))
            store.put(next.copy(initials = initials(next.name))); queue(next)
        }
        if (!changed) return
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
            if(current.loaded && editing.contains(id)) return@withTransaction
            if(current.revision != current.syncedRevision && current.loaded) {
                if(!SyncPolicy.staleRead(current.acknowledgedAt,current.baseTimestamp,remote.timestamp,System.currentTimeMillis()) && remote.value != current.baseContent && remote.value != current.content) conflict(current, remote, "远端内容已改变")
            } else if (!SyncPolicy.staleRead(current.acknowledgedAt,current.baseTimestamp,remote.timestamp,System.currentTimeMillis())) store.put(current.copy(content=remote.value, baseContent=remote.value, baseTimestamp=remote.timestamp, loaded=true, verifiedAt=System.currentTimeMillis()))
        }
    }
    suspend fun offline(folder: String? = null, progress: (Int, Int) -> Unit) {
        val docs = store.docs(settings().account).filter { !it.deleted && (folder == null || it.folder == folder) }
        docs.forEachIndexed { i,d -> load(d.id, true); progress(i+1, docs.size) }
    }
    private suspend fun conflict(d: Document, r: RemoteDoc?, reason: String) {
        db.withTransaction {
            val latest=store.doc(d.id) ?: return@withTransaction
            store.put(SyncConflict(d.id,d.account,d.baseContent,latest.content,r?.value ?: "",r?.timestamp ?: 0,reason))
            store.put(latest.copy(conflict=true))
        }
    }
    suspend fun resolve(id: String, content: String, keepBoth: Boolean) {
        val c = store.conflict(id) ?: return
        val d = store.doc(id) ?: return
        val metadata = if(c.reason.startsWith("标签或文件夹")) api().list().find {it.optString("key")==d.remoteKey} else null
        if(keepBoth) create(d.name + "-本地副本-" + System.currentTimeMillis(), d.content, d.folder)
        db.withTransaction {
            val current = store.doc(id) ?: return@withTransaction
            val n = current.copy(content=content, baseContent=c.remote, baseTimestamp=c.remoteTimestamp, remoteKey=if(c.remoteTimestamp == 0L) null else current.remoteKey, conflict=false, deleted=false, loaded=true, revision=current.revision+1,
                baseMetadata=metadata?.let {json("pinned" to it.optBoolean("pinned"),"tags" to (it.optJSONArray("tags") ?: JSONArray()),"folderId" to it.optString("folderId")).toString()} ?: current.baseMetadata)
            store.put(n); queue(n); store.removeConflict(id)
        }; enqueue()
    }
    /** One process-wide repository mutex also serializes foreground offline downloads with sync. */
    suspend fun sync(manual: Boolean = false, uploadOnly: Boolean = false) = syncLock.withLock {
        val s = settings(); if(s.server.isBlank()) return@withLock
        val timing = preferences.syncTiming.first()
        val now = System.currentTimeMillis()
        if (!SyncPolicy.allowed(manual, s.syncMinutes, timing.lastAttempt, timing.blockedUntil, timing.authRequired, now)) return@withLock
        // Also gate rapid manual taps after a very short completed run.
        if (manual && now - timing.lastAttempt < 5000) return@withLock
        preferences.timing(s.account, timing.copy(lastAttempt = now))
        val api = Api(s.server,s.account,vault)
        try {
            val directory = api.list().toMutableList()
            val folderDirectory = api.folders().toMutableList()
            store.put(SyncRun(s.account,"正在同步"))
            for(op in store.operations(s.account).sortedBy { if(it.kind == "folder") 0 else 1 }) {
                try {
                    if(op.kind == "folder") syncFolder(api,op,folderDirectory) else syncDoc(api,op,directory)
                } catch(e: Exception) {
                    if(e is kotlinx.coroutines.CancellationException) throw e
                    db.withTransaction {
                        val latest=store.operations(op.account).find { it.id==op.id }
                        if(latest!=null) store.put(latest.copy(attempts=latest.attempts+1,error=if(e is ApiException) e.message.orEmpty() else "网络或本地错误；保留队列，下次先核验远端",uncertain=true))
                    }
                    throw e
                }
            }
            if (!uploadOnly) pull(api,s.account,directory,folderDirectory)
            preferences.timing(s.account, SyncTiming(lastAttempt = now, lastSuccess = System.currentTimeMillis(), nextAt = SyncPolicy.next(s.syncMinutes,now,0,System.currentTimeMillis())))
            store.put(SyncRun(s.account,if(uploadOnly) "待处理上传完成；未拉取远端正文" else "同步完成；KV 为最终一致，后续仍会校验"))
        } catch(e: Exception) {
            if(e is kotlinx.coroutines.CancellationException) throw e
            preferences.timing(s.account, timing.copy(lastAttempt = now, failures = timing.failures + 1,
                blockedUntil = System.currentTimeMillis() + SyncPolicy.retryDelay(timing.failures),
                authRequired = e is ApiException && e.status in listOf(401,403),
                nextAt = SyncPolicy.next(s.syncMinutes,now,System.currentTimeMillis() + SyncPolicy.retryDelay(timing.failures),System.currentTimeMillis())))
            store.put(SyncRun(s.account, if(e is ApiException) e.message.orEmpty() else "同步未完成，草稿和队列已保留")); throw e
        }
    }
    private suspend fun syncFolder(api: Api, op: PendingOperation, list: MutableList<JSONObject>) {
        val f = store.folders(op.account).find { it.id == op.target } ?: run { store.acknowledge(op.id,op.revision); return }
        var remote = f.remoteId
        if(f.deleted) {
            if(remote != null && list.any { it.getString("id") == remote }) api.request("api/folders","DELETE",json("id" to remote))
            list.removeAll {it.optString("id")==remote}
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
        list.removeAll { it.optString("id") == remote }
        list.add(json("id" to remote, "name" to f.name))
        db.withTransaction { val latest=store.folders(op.account).find { it.id==f.id }; if(latest!=null) store.put(latest.copy(remoteId=remote)); store.acknowledge(op.id,op.revision) }
    }
    suspend fun reconcileFolder(id: String, remoteId: String) {
        val s=settings(); val remote=api().folders().first { it.getString("id")==remoteId }
        db.withTransaction { val f=store.folders(s.account).first { it.id==id }; store.put(f.copy(remoteId=remote.getString("id"))); store.put(PendingOperation("folder:$id",s.account,id,"folder",System.currentTimeMillis())) }; enqueue()
    }
    private suspend fun syncDoc(api: Api, op: PendingOperation, list: MutableList<JSONObject>) {
        val d = store.doc(op.target) ?: run { store.acknowledge(op.id,op.revision); return }
        if (d.revision != op.revision) return // Snapshot and queue must refer to exactly the same revision.
        if(d.conflict) return
        if(!d.loaded) return
        var key=d.remoteKey ?: d.name
        var remote=api.readOrNull(key)
        if (d.acknowledgedAt > 0 && System.currentTimeMillis() - d.acknowledgedAt < 120000 &&
            (remote == null || SyncPolicy.staleRead(d.acknowledgedAt,d.baseTimestamp,remote.timestamp,System.currentTimeMillis()))) {
            throw IllegalStateException("刚写入的远端版本尚未收敛；保留待同步修订，稍后核验")
        }
        if(d.deleted) {
            if(remote!=null && (remote.value!=d.baseContent || remote.timestamp!=d.baseTimestamp)) { conflict(d,remote,"删除前发现远端修改"); return }
            if(remote!=null) api.request("api/delete","POST",json("key" to key))
            list.removeAll { it.optString("key") == key }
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
            if(editing.contains(d.id)) {conflict(d,remote,"编辑期间远端内容改变；保留双方内容供合并"); return}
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
        val meta=list.find { it.getString("key")==key }
        val baseline = if (d.baseMetadata == "{}" && d.remoteKey != null) {
            // v1.0.0 cached documents may not have a metadata baseline yet.
            json("pinned" to d.pinned, "tags" to JSONArray(d.tags), "folderId" to remoteFolderId(d))
        } else JSONObject(d.baseMetadata)
        if(meta==null && System.currentTimeMillis()-d.acknowledgedAt>120000 && d.remoteKey!=null) throw IllegalStateException("目录可见性延迟")
        if (meta != null && d.baseMetadata != "{}") {
            val remoteTags=(meta.optJSONArray("tags") ?: JSONArray()).strings().toSet()
            val baseTags=(baseline.optJSONArray("tags") ?: JSONArray()).strings().toSet()
            val localTags=JSONArray(d.tags).strings().toSet()
            val folderConflict=remoteFolderId(d) != baseline.optString("folderId") && meta.optString("folderId") != baseline.optString("folderId") && remoteFolderId(d) != meta.optString("folderId")
            if ((localTags != baseTags && remoteTags != baseTags && localTags != remoteTags) || folderConflict) {
                conflict(d,remote,"标签或文件夹同时改变；请核对远端分类后处理正文修订")
                return
            }
        }
        if(d.pinned != baseline.optBoolean("pinned") && (meta?.optBoolean("pinned") ?: false)!=d.pinned) {
            if(op.uncertain) throw IllegalStateException("置顶结果不确定，请待目录收敛后重试")
            markUncertain(op)
            api.request("api/pin","POST",json("key" to key))
        }
        if (JSONArray(d.tags).strings().toSet() != (baseline.optJSONArray("tags") ?: JSONArray()).strings().toSet())
            api.request("api/save-tags","POST",json("key" to key,"tags" to JSONArray(d.tags)))
        val remoteFolder = remoteFolderId(d)
        if (remoteFolder != baseline.optString("folderId"))
            api.request("api/folder-move","POST",json("docKey" to key,"folderId" to remoteFolder))
        val finalPinned = if(d.pinned != baseline.optBoolean("pinned")) d.pinned else meta?.optBoolean("pinned") ?: d.pinned
        val finalTags = if(JSONArray(d.tags).strings().toSet() != (baseline.optJSONArray("tags") ?: JSONArray()).strings().toSet()) JSONArray(d.tags) else meta?.optJSONArray("tags") ?: JSONArray(d.tags)
        val finalFolder = if(remoteFolder != baseline.optString("folderId")) remoteFolder else meta?.optString("folderId") ?: remoteFolder
        list.removeAll { it.optString("key") == key || it.optString("key") == d.remoteKey }
        val uploadedMetadata = json("key" to key,"ts" to timestamp,"pinned" to finalPinned,"tags" to finalTags,"folderId" to finalFolder)
        list.add(uploadedMetadata)
        db.withTransaction {
            val latest=store.doc(d.id) ?: return@withTransaction
            val finalLocalFolder=if(finalFolder.isEmpty()) "" else store.folders(d.account).find {it.remoteId==finalFolder}?.id ?: d.folder
            store.put(latest.copy(syncedRevision=d.revision,
                pinned=if(latest.pinned==d.pinned) finalPinned else latest.pinned,
                tags=if(latest.tags==d.tags) finalTags.toString() else latest.tags,
                folder=if(latest.folder==d.folder) finalLocalFolder else latest.folder,
                baseMetadata=json("pinned" to finalPinned,"tags" to finalTags,"folderId" to finalFolder).toString()))
            store.acknowledge(op.id,op.revision)
            if(!SyncPolicy.canAcknowledge(d.revision,latest.revision)) queue(latest)
        }
    }
    private suspend fun remoteFolderId(d: Document): String = if(d.folder.isEmpty()) "" else store.folders(d.account).find {it.id==d.folder}?.remoteId ?: error("文件夹尚未同步")
    private suspend fun pull(api: Api, account: String, list: List<JSONObject>, folderList: List<JSONObject>) {
        val now=System.currentTimeMillis()
        for(r in folderList) {
            val id=r.getString("id"); val existing=store.folders(account).find { it.remoteId==id }
            if(existing==null) store.put(Folder(account=account,name=r.getString("name"),remoteId=id))
            else if(store.operations(account).none { it.target==existing.id }) store.put(existing.copy(name=r.getString("name")))
        }
        for(item in list) {
            val key=item.getString("key"); val ts=item.optLong("ts"); val local=store.docs(account).find { it.remoteKey==key || (it.remoteKey==null && it.name==key) }
            val folder=store.folders(account).find { it.remoteId==item.optString("folderId") }?.id ?: ""
            if(local==null) {
                store.put(Document(account=account,name=key,remoteKey=key,loaded=false,revision=0,syncedRevision=0,baseTimestamp=ts,pinned=item.optBoolean("pinned"),folder=folder,tags=(item.optJSONArray("tags") ?: JSONArray()).toString(),baseMetadata=json("pinned" to item.optBoolean("pinned"),"tags" to (item.optJSONArray("tags") ?: JSONArray()),"folderId" to item.optString("folderId")).toString(),summary=item.optString("summary"),initials=initials(key),updatedAt=ts))
            } else {
                if(local.deleted || local.conflict || local.revision!=local.syncedRevision) continue
                if(now-local.acknowledgedAt<120000) continue
                val metadata = json("pinned" to item.optBoolean("pinned"), "tags" to (item.optJSONArray("tags") ?: JSONArray()), "folderId" to item.optString("folderId")).toString()
                var next=local.copy(pinned=item.optBoolean("pinned"),folder=folder,tags=(item.optJSONArray("tags") ?: JSONArray()).toString(),summary=item.optString("summary"),baseMetadata=metadata)
                if(local.loaded && !editing.contains(local.id) && (ts!=local.baseTimestamp || now-local.verifiedAt>86400000)) {
                    val r=api.read(key)
                    next=next.copy(content=r.value,baseContent=r.value,baseTimestamp=r.timestamp,verifiedAt=now,updatedAt=r.timestamp)
                } else if(!local.loaded) next=next.copy(baseTimestamp=ts)
                db.withTransaction {
                    val current=store.doc(local.id)
                    if(current?.revision==local.revision && (!editing.contains(local.id) || next.content==current.content)) store.put(next)
                }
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
        fun validateName(name: String) { DocumentNames.normalize(name) }
        fun initials(name: String): String {
            val collator=android.icu.text.Collator.getInstance(android.icu.util.ULocale("zh_CN@collation=pinyin"))
            return SearchText.initials(name) {a,b -> collator.compare(a,b)}
        }
    }
}
