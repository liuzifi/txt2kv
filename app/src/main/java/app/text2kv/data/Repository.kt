package app.text2kv.data

import app.text2kv.editor.SearchText
import androidx.room.withTransaction
import app.text2kv.network.*
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.*
import java.util.UUID

class Repository(val db: AppDatabase, val preferences: Preferences, val vault: CredentialVault, private val apiFactory: ((Settings) -> Api)? = null, private val enqueue: () -> Unit) {
    val store = db.store()
    private val syncLock = Mutex()
    private val editing = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()
    fun beginEditing(id: String) { editing.add(id) }
    fun endEditing(id: String) { editing.remove(id) }
    suspend fun settings() = preferences.flow.first()
    suspend fun api(): Api { val s = settings(); check(s.server.isNotBlank()) { "请先配置服务器并登录" }; return apiFactory?.invoke(s) ?: Api(s.server, s.account, vault) }
    private val draftSessions = java.util.concurrent.ConcurrentHashMap<String, String>()
    private val draftTexts = java.util.concurrent.ConcurrentHashMap<String, String>()
    fun openDraft(id: String): String = UUID.randomUUID().toString().also { draftSessions[id] = it; draftTexts.remove(id) }
    fun offerDraft(id: String, session: String, text: String) { if(draftSessions[id] == session) draftTexts[id] = text }
    suspend fun persistDraft(id: String, session: String, text: String): Boolean {
        var accepted = false
        mutate(id) { current ->
            if(draftSessions[id] != session || draftTexts[id] != text) current
            else { accepted = true; if(current.content==text) current else current.copy(content=text,summary=text.replace(Regex("\\s+")," ").take(120)) }
        }
        if(accepted) draftTexts.remove(id,text)
        return accepted
    }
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
    suspend fun createFolder(name: String): String {
        require(name.isNotBlank()) { "请输入分类名称" }
        val f = Folder(account = settings().account, name = name.trim())
        db.withTransaction {
            require(store.folders(f.account).none { !it.deleted && it.name.equals(f.name, true) }) { "分类名称已存在" }
            store.put(f); store.put(PendingOperation("folder:${f.id}",f.account,f.id,"folder",1))
        }
        enqueue()
        return f.id
    }
    private suspend fun batchReady(account: String, id: String): Document {
        check(settings().account == account) { "账户已切换，请重新选择文档" }
        val d = store.doc(id) ?: error("文档已不存在")
        check(d.account == account && !d.deleted) { "文档已改变，请重新选择" }
        check(!d.conflict && store.conflict(id) == null) { "请先处理文档冲突" }
        check(id !in editing && !draftTexts.containsKey(id)) { "文档正在编辑，请关闭编辑器后重试" }
        return d
    }
    /** Called under syncLock: never fetch an old account's key with the new account's API. */
    private suspend fun prepareBatchDocument(account: String, id: String): Document {
        val d = batchReady(account, id)
        if(!d.loaded) {
            val s = settings()
            check(s.account == account && s.server.isNotBlank()) { "请连接当前账户后下载正文" }
            val api = apiFactory?.invoke(s) ?: Api(s.server, s.account, vault)
            acceptRead(d, api.read(d.remoteKey ?: d.name))
        }
        return batchReady(account, id).also { check(it.loaded) { "正文未能安全加载，请重试" } }
    }
    /** Per-item atomicity permits partial success; cancellation propagates without empty recovery copies. */
    suspend fun batchDocuments(account: String, ids: Set<String>, action: BatchAction,
        onItem: (String, Boolean) -> Unit = { _, _ -> }): BatchResult = syncLock.withLock {
        require(ids.isNotEmpty()) { "请选择文档" }
        val targets = ids.toSet()
        val succeeded = linkedSetOf<String>()
        val failures = linkedMapOf<String, String>()
        for(id in targets) {
            try {
                val prepared = prepareBatchDocument(account, id)
                db.withTransaction {
                    val d = batchReady(account, id)
                    check(d == prepared) { "处理期间文档已改变，请重试" }
                    check(d.loaded) { "正文尚未缓存" }
                    val transformed = when(action) {
                        BatchAction.Delete -> d.copy(deleted=true)
                        is BatchAction.Pin -> d.copy(pinned=action.pinned)
                        is BatchAction.Tags -> {
                            val values = action.values.map { it.trim() }.filter { it.isNotEmpty() }.distinct()
                            require(values.isNotEmpty()) { "请输入至少一个标签" }
                            val old = JSONArray(d.tags).strings()
                            d.copy(tags=JSONArray(if(action.remove) old.filterNot { it in values } else (old + values).distinct()).toString())
                        }
                    }
                    if(transformed != d) {
                        val baseline = if(d.baseMetadata == "{}" && d.remoteKey != null) localMetadata(d).toString() else d.baseMetadata
                        val next = transformed.copy(revision=d.revision+1,updatedAt=System.currentTimeMillis(),baseMetadata=baseline)
                        if(action == BatchAction.Delete) store.put(HistorySnapshot(docId=id,account=account,content=d.content,source="删除恢复副本"))
                        store.put(next)
                        queue(next)
                    }
                }
                // Queue scheduling is a hint; persisted operations remain authoritative if it fails.
                try { enqueue() } catch(e: kotlinx.coroutines.CancellationException) { throw e } catch(_: Exception) { /* Durable queue is retained for the next sync. */ }
                succeeded += id
                onItem(id, true)
            } catch(e: kotlinx.coroutines.CancellationException) { throw e }
            catch(e: Exception) { failures[id] = e.message ?: "操作失败，请重试"; onItem(id, false) }
        }
        BatchResult(succeeded, failures)
    }
    /** Complete, consistent snapshot or no export at all; use the existing import-compatible format. */
    suspend fun exportDocuments(account: String, ids: Set<String>): String = syncLock.withLock {
        require(ids.isNotEmpty()) { "请选择文档" }
        val targets = ids.toSet()
        for(id in targets) prepareBatchDocument(account, id)
        db.withTransaction {
            val docs = targets.map { batchReady(account, it) }
            val folders = store.folders(account)
            check(docs.all { d -> d.folder.isEmpty() || folders.any { it.id == d.folder && !it.deleted } }) { "部分分类已改变，请刷新后重试" }
            Backup.encode(docs, folders).also { Backup.parse(it) }
        }
    }
    /** Capture targets before launching; one transaction either queues every move or none. */
    suspend fun moveDocuments(account: String, ids: Set<String>, folder: String): Int = syncLock.withLock {
        require(ids.isNotEmpty()) { "请选择文档" }
        check(settings().account == account) { "账户已切换，请重新选择文档" }
        // Metadata changes must not treat an uncached body as an empty authoritative body.
        for(id in ids) {
            check(settings().account == account) { "账户已切换，请重新选择文档" }
            prepareBatchDocument(account, id)
        }
        var changed = 0
        db.withTransaction {
            check(settings().account == account) { "账户已切换，请重新选择文档" }
            require(folder.isEmpty() || store.folders(account).any { it.id == folder && !it.deleted }) { "目标分类已不存在" }
            val targets = ids.map { id ->
                val d = store.doc(id) ?: error("文档已不存在，请重新选择")
                check(d.account == account && !d.deleted && d.loaded) { "文档未就绪，请重新选择" }
                batchReady(account, id)
            }
            for(d in targets.filter { it.folder != folder }) {
                val baseline = if(d.baseMetadata == "{}" && d.remoteKey != null)
                    json("pinned" to d.pinned,"tags" to JSONArray(d.tags),"folderId" to remoteFolderId(d)).toString() else d.baseMetadata
                val next = d.copy(folder=folder,revision=d.revision+1,updatedAt=System.currentTimeMillis(),baseMetadata=baseline)
                store.put(next); queue(next); changed++
            }
        }
        if(changed > 0) enqueue()
        changed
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
    suspend fun load(id: String, force: Boolean = false) = syncLock.withLock {
        val d = store.doc(id) ?: return@withLock
        if(d.loaded && !force) return@withLock
        val remote = api().read(d.remoteKey ?: d.name)
        acceptRead(d, remote)
    }
    private fun hash(text: String) = java.security.MessageDigest.getInstance("SHA-256").digest(text.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
    /** Known old content never becomes authoritative merely because a wall-clock timeout expired. */
    private suspend fun stale(d: Document, remote: RemoteDoc?): Boolean {
        if(remote == null) {
            if(d.acknowledgedAt == 0L) return false
            val evidence = store.evidence(d.id) ?: RemoteEvidence(d.id)
            val now = System.currentTimeMillis()
            if(evidence.missingSince == 0L) { store.put(evidence.copy(missingSince=now)); return true }
            return now - evidence.missingSince < 86_400_000L
        }
        val evidence = store.evidence(d.id)
        if(evidence != null && evidence.missingSince != 0L) store.put(evidence.copy(missingSince=0))
        if(remote.value == d.baseContent) return remote.timestamp < d.baseTimestamp
        if(remote.timestamp < d.baseTimestamp) return true
        return JSONArray(evidence?.versions ?: "[]").objects().any {
            it.optString("hash") == hash(remote.value) && remote.timestamp <= it.optLong("ts") && remote.timestamp <= d.baseTimestamp
        }
    }
    private suspend fun staleMetadata(id: String, observed: JSONObject): Boolean {
        val evidence = store.evidence(id) ?: return false
        val expected = JSONObject(evidence.metadata)
        return JSONArray(evidence.versions).objects().any { version ->
            val old = version.optJSONObject("metadata") ?: return@any false
            listOf("pinned","tags","folderId").any { field ->
                old.has(field) && expected.has(field) && !equalField(expected,observed,field) && equalField(old,observed,field)
            }
        }
    }
    private suspend fun observe(d: Document, value: String, timestamp: Long) {
        val e = store.evidence(d.id) ?: RemoteEvidence(d.id)
        val versions = JSONArray(e.versions).objects().toMutableList()
        for((text, ts) in listOf(d.baseContent to d.baseTimestamp, value to timestamp)) {
            val h = hash(text)
            if(versions.none { it.optString("hash") == h && it.optLong("ts") == ts }) versions += json("hash" to h,"ts" to ts)
        }
        store.put(e.copy(versions=JSONArray(versions).toString(),missingSince=0))
    }
    private suspend fun acceptRead(snapshot: Document, remote: RemoteDoc) = db.withTransaction {
        val current = store.doc(snapshot.id) ?: return@withTransaction
        if(current.revision != snapshot.revision || current.baseContent != snapshot.baseContent || current.baseTimestamp != snapshot.baseTimestamp || current.deleted || current.conflict || stale(current,remote)) return@withTransaction
        // Protect input already offered to the writer but not yet committed to Room.
        if(draftTexts[current.id]?.let { it != current.content } == true) return@withTransaction
        if(current.loaded && current.content != current.baseContent && current.content != remote.value) {
            if(remote.value != current.baseContent) conflict(current, remote, "远端内容已改变")
            return@withTransaction
        }
        observe(current,remote.value,remote.timestamp)
        store.put(current.copy(content=remote.value,summary=remote.value.take(120),baseContent=remote.value,baseTimestamp=remote.timestamp,loaded=true,verifiedAt=System.currentTimeMillis()))
    }
    suspend fun offline(folder: String? = null, progress: (Int, Int) -> Unit) {
        val docs = store.docs(settings().account).filter { !it.deleted && (folder == null || it.folder == folder) }
        docs.forEachIndexed { i,d -> load(d.id, true); progress(i+1, docs.size) }
    }
    private suspend fun conflict(d: Document, r: RemoteDoc?, reason: String) {
        db.withTransaction {
            val latest=store.doc(d.id) ?: return@withTransaction
            if(latest.revision != d.revision) return@withTransaction
            store.put(SyncConflict(d.id,d.account,d.baseContent,latest.content,r?.value ?: "",r?.timestamp ?: 0,reason,r != null))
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
            check(current.revision == d.revision && store.conflict(id) == c) { "处理期间文档已改变，请重新核对" }
            val n = current.copy(content=content, baseContent=c.remote, baseTimestamp=c.remoteTimestamp, remoteKey=if(!c.remoteExists) null else current.remoteKey, conflict=false, deleted=false, loaded=true, revision=current.revision+1,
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
        val api = apiFactory?.invoke(s) ?: Api(s.server,s.account,vault)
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
                        if(latest!=null) store.put(latest.copy(attempts=latest.attempts+1,error=if(e is ApiException) e.message.orEmpty() else "网络或本地错误；保留队列，下次先核验远端"))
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
        var d = store.doc(op.target) ?: run { store.acknowledge(op.id,op.revision); return }
        if (d.revision != op.revision) return // Snapshot and queue must refer to exactly the same revision.
        if(d.conflict) {
            val r = api.readOrNull(d.remoteKey ?: d.name)
            val meta = list.find { it.optString("key") == d.remoteKey }
            val safe = !d.deleted && d.remoteKey == d.name && d.baseMetadata != "{}" && r != null && r.value == d.content &&
                meta != null && sameMetadata(JSONObject(d.baseMetadata), metadata(meta)) && sameMetadata(localMetadata(d),metadata(meta)) && !stale(d,r)
            if(!safe) return
            db.withTransaction {
                val latest = store.doc(d.id) ?: return@withTransaction
                if(latest.revision == d.revision) { store.put(latest.copy(conflict=false)); store.removeConflict(d.id) }
            }
            return
        }
        if(!d.loaded) return
        var key=d.remoteKey ?: d.name
        var remote=api.readOrNull(key)
        if (stale(d,remote)) {
            throw IllegalStateException("刚写入的远端版本尚未收敛；保留待同步修订，稍后核验")
        }
        val pendingInput=draftTexts[d.id]
        if(pendingInput != null && pendingInput != d.content) return
        val initialMeta = list.find { it.optString("key") == key }?.let(::metadata)
        val initialBase = if(d.baseMetadata == "{}") localMetadata(d) else JSONObject(d.baseMetadata)
        if((d.deleted || key != d.name) && remote != null && (remote.value != d.baseContent || initialMeta == null || !sameMetadata(initialBase,initialMeta))) {
            conflict(d,remote,"删除或重命名前发现远端正文或分类修改；双方副本已保留"); return
        }
        if(d.deleted) {
            if(remote!=null) api.request("api/delete","POST",json("key" to key))
            list.removeAll { it.optString("key") == key }
            db.withTransaction { val latest=store.doc(d.id) ?: return@withTransaction; if(latest.revision==d.revision) store.put(latest.copy(syncedRevision=d.revision,remoteKey=null)); store.acknowledge(op.id,op.revision) }; return
        }
        if(d.remoteKey!=null && remote==null) {
            val renamed=if(op.uncertain && d.name!=d.remoteKey) api.readOrNull(d.name) else null
            if(renamed!=null && renamed.value==d.baseContent) {
                key=d.name; remote=renamed
                db.withTransaction {val latest=store.doc(d.id) ?: return@withTransaction;if(latest.revision==d.revision) store.put(latest.copy(remoteKey=key,baseTimestamp=renamed.timestamp,baseContent=renamed.value))}
            } else {conflict(d,null,"远端已删除；请选择保留为新文档或恢复副本"); return}
        }
        if(d.remoteKey==null && remote!=null && !(op.uncertain && remote.value==d.content)) { conflict(d,remote,"同名文档已存在"); return }
        if(remote!=null && d.content == d.baseContent && remote.value != d.content) {
            val adopted=remote
            db.withTransaction {
                val latest=store.doc(d.id) ?: return@withTransaction
                if(latest.revision==d.revision && draftTexts[d.id]?.let {it != latest.content} != true) {
                    observe(latest,adopted.value,adopted.timestamp)
                    store.put(latest.copy(content=adopted.value,summary=adopted.value.take(120),baseContent=adopted.value,baseTimestamp=adopted.timestamp))
                }
            }
            val latest=store.doc(d.id) ?: return
            if(latest.revision != d.revision || latest.content != adopted.value) return
            d=latest
        }
        if(remote!=null && remote.value!=d.baseContent && remote.value!=d.content) {
            val merged=app.text2kv.editor.ThreeWayMerge.merge(d.baseContent,d.content,remote.value)
            if(merged==null) { conflict(d,remote,"本地和远端同时修改"); return }
            val baseRemote=remote
            db.withTransaction {
                val latest=store.doc(d.id) ?: return@withTransaction
                if(latest.revision==d.revision) {
                    observe(latest,baseRemote.value,baseRemote.timestamp)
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
            } else {
                markUncertain(op)
                try {api.request("api/rename","POST",json("oldKey" to key,"newKey" to d.name))}
                catch(e: ApiException) {clearUncertain(op);throw e}
            }
            key=d.name
            val renamed=api.read(key)
            if(renamed.value != remote?.value) {
                db.withTransaction {
                    val latest=store.doc(d.id) ?: return@withTransaction
                    val moved=latest.copy(remoteKey=key)
                    store.put(moved)
                    conflict(moved,renamed,"重命名后远端正文已改变；双方副本已保留")
                }
                return
            }
            remote=renamed
            db.withTransaction { val latest=store.doc(d.id) ?: return@withTransaction; observe(latest,renamed.value,renamed.timestamp); store.put(latest.copy(remoteKey=key,baseTimestamp=renamed.timestamp,baseContent=renamed.value)); clearUncertain(op) }
        }
        val timestamp = if(remote?.value == d.content) remote.timestamp else try {
            api.save(key,d.content,remote?.timestamp ?: 0)
        } catch(e: ApiException) {
            if(e.status != 409) throw e
            val latestRemote=api.readOrNull(key)
            if(latestRemote != null && latestRemote.value == d.content && !stale(d,latestRemote)) latestRemote.timestamp
            else {
                if(latestRemote != null && latestRemote.value != d.baseContent && !stale(d,latestRemote)) conflict(d,latestRemote,"版本核验后双方正文改变")
                throw e
            }
        }
        // Capture uploaded revision; never acknowledge a later edit made while the request was running.
        db.withTransaction {
            val latest=store.doc(d.id) ?: return@withTransaction
            observe(latest,d.content,timestamp)
            store.put(latest.copy(remoteKey=key,baseContent=d.content,baseTimestamp=timestamp,acknowledgedAt=System.currentTimeMillis()))
        }
        val baseline = if(d.baseMetadata == "{}" && d.remoteKey != null) localMetadata(d) else JSONObject(d.baseMetadata)
        val localMeta = localMetadata(d)
        val observedMeta = list.find { it.optString("key") == key || it.optString("key") == d.remoteKey }?.let(::metadata)
        if(observedMeta == null && d.remoteKey != null) throw IllegalStateException("目录可见性延迟")
        val finalMeta = observedMeta ?: json("pinned" to false,"tags" to JSONArray(),"folderId" to "")
        // Classification endpoints do not advance the body timestamp. Known old field values
        // remain old after a restart, a newer body write, or a successful intervening list.
        if(staleMetadata(d.id,finalMeta)) throw IllegalStateException("分类写入已确认，目录尚未收敛；延后核验")
        for(field in listOf("pinned","tags","folderId")) {
            val localChanged = !equalField(localMeta,baseline,field)
            val remoteChanged = !equalField(finalMeta,baseline,field)
            if(localChanged && remoteChanged && !equalField(localMeta,finalMeta,field)) {
                conflict(d,RemoteDoc(d.content,timestamp,json()),"标签或文件夹同时改变；双方分类及正文已保留")
                return
            }
            if(localChanged && !equalField(localMeta,finalMeta,field)) {
                if(field == "pinned" && op.uncertain) throw IllegalStateException("置顶结果不确定，请在同步中心核验")
                if(field == "pinned") markUncertain(op)
                try {
                    when(field) {
                        "pinned" -> api.request("api/pin","POST",json("key" to key))
                        "tags" -> api.request("api/save-tags","POST",json("key" to key,"tags" to localMeta.getJSONArray(field)))
                        else -> api.request("api/folder-move","POST",json("docKey" to key,"folderId" to localMeta.getString(field)))
                    }
                } catch(e: ApiException) {
                    if(field == "pinned") clearUncertain(op)
                    throw e
                }
                val previousField=json(field to finalMeta.get(field))
                finalMeta.put(field,localMeta.get(field))
                db.withTransaction {
                    val latest=store.doc(d.id) ?: return@withTransaction
                    val base=JSONObject(latest.baseMetadata).put(field,finalMeta.get(field))
                    val e=store.evidence(d.id) ?: RemoteEvidence(d.id)
                    val versions=JSONArray(e.versions).put(json("metadata" to previousField))
                    store.put(e.copy(versions=versions.toString(),metadata=JSONObject(e.metadata).put(field,finalMeta.get(field)).toString(),metadataAt=System.currentTimeMillis()))
                    store.put(latest.copy(baseMetadata=base.toString()))
                    clearUncertain(op)
                }
            }
        }
        val finalPinned=finalMeta.optBoolean("pinned")
        val finalTags=finalMeta.optJSONArray("tags") ?: JSONArray()
        val finalFolder=finalMeta.optString("folderId")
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
    private suspend fun clearUncertain(op: PendingOperation) {
        store.operations(op.account).find {it.id==op.id}?.let {store.put(it.copy(uncertain=false))}
    }
    private fun metadata(item: JSONObject) = json("pinned" to item.optBoolean("pinned"),"tags" to (item.optJSONArray("tags") ?: JSONArray()),"folderId" to item.optString("folderId"))
    private suspend fun localMetadata(d: Document) = json("pinned" to d.pinned,"tags" to JSONArray(d.tags),"folderId" to remoteFolderId(d))
    private fun equalField(a: JSONObject,b: JSONObject,key: String): Boolean = when(key) {
        "tags" -> (a.optJSONArray(key) ?: JSONArray()).strings().toSet() == (b.optJSONArray(key) ?: JSONArray()).strings().toSet()
        "pinned" -> a.optBoolean(key) == b.optBoolean(key)
        else -> a.optString(key) == b.optString(key)
    }
    private fun sameMetadata(a: JSONObject,b: JSONObject) = listOf("pinned","tags","folderId").all {equalField(a,b,it)}
    private suspend fun remoteFolderId(d: Document): String = if(d.folder.isEmpty()) "" else store.folders(d.account).find {it.id==d.folder}?.remoteId ?: error("文件夹尚未同步")
    private suspend fun pull(api: Api, account: String, list: List<JSONObject>, folderList: List<JSONObject>) {
        val now=System.currentTimeMillis()
        for(r in folderList) {
            val id=r.getString("id"); val existing=store.folders(account).find { it.remoteId==id }
            if(existing==null) store.put(Folder(account=account,name=r.getString("name"),remoteId=id))
            else db.withTransaction {
                val latest=store.folders(account).find {it.id==existing.id}
                if(latest==existing && store.operations(account).none {it.target==existing.id}) store.put(latest.copy(name=r.getString("name")))
            }
        }
        for(item in list) {
            val key=item.getString("key"); val ts=item.optLong("ts"); val local=store.docs(account).find { it.remoteKey==key || (it.remoteKey==null && it.name==key) }
            val folder=store.folders(account).find { it.remoteId==item.optString("folderId") }?.id ?: ""
            if(local==null) {
                store.put(Document(account=account,name=key,remoteKey=key,loaded=false,revision=0,syncedRevision=0,baseTimestamp=ts,pinned=item.optBoolean("pinned"),folder=folder,tags=(item.optJSONArray("tags") ?: JSONArray()).toString(),baseMetadata=json("pinned" to item.optBoolean("pinned"),"tags" to (item.optJSONArray("tags") ?: JSONArray()),"folderId" to item.optString("folderId")).toString(),summary=item.optString("summary"),initials=initials(key),updatedAt=ts))
            } else {
                if(local.deleted || local.conflict || local.revision!=local.syncedRevision) continue
                if(staleMetadata(local.id,metadata(item))) continue
                val metadata = json("pinned" to item.optBoolean("pinned"), "tags" to (item.optJSONArray("tags") ?: JSONArray()), "folderId" to item.optString("folderId")).toString()
                var next=local.copy(pinned=item.optBoolean("pinned"),folder=folder,tags=(item.optJSONArray("tags") ?: JSONArray()).toString(),summary=item.optString("summary"),baseMetadata=metadata)
                val r=if(local.loaded && (ts!=local.baseTimestamp || now-local.verifiedAt>86400000)) api.read(key) else null
                db.withTransaction {
                    val current=store.doc(local.id) ?: return@withTransaction
                    if(current.revision != local.revision || current.baseContent != local.baseContent || current.baseTimestamp != local.baseTimestamp || draftTexts[local.id]?.let {it != current.content} == true) return@withTransaction
                    if(r != null) {
                        if(stale(current,r)) return@withTransaction
                        observe(current,r.value,r.timestamp)
                        next=next.copy(content=r.value,baseContent=r.value,baseTimestamp=r.timestamp,verifiedAt=now,updatedAt=r.timestamp)
                    } else if(!local.loaded) next=next.copy(baseTimestamp=ts)
                    store.put(next)
                }
            }
        }
        // Absence is considered only after a complete list and a separate 404; never silently discard content.
        for(d in store.docs(account).filter { it.remoteKey!=null && !it.deleted && !it.conflict && now-it.acknowledgedAt>120000 }) {
            if(list.none { it.getString("key")==d.remoteKey } && api.readOrNull(d.remoteKey!!) == null && !stale(d,null)) conflict(d,null,"远端文档缺失，本地副本已保留")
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
            store.clearEvidence(account);store.clearOperations(account);store.clearConflicts(account);store.clearHistory(account);store.clearShares(account);store.clearFolders(account);store.clearDocuments(account);store.clearRun(account)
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
