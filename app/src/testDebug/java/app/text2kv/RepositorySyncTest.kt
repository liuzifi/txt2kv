package app.text2kv

import android.app.Application
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import app.text2kv.data.*
import app.text2kv.network.*
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.test.*
import app.text2kv.ui.DraftWriter
import org.json.*
import org.junit.*
import org.junit.Assert.*
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk=[28], application=Application::class)
class RepositorySyncTest {
    private lateinit var db: AppDatabase
    private lateinit var repo: Repository
    private lateinit var fake: FakeApi
    private val meta get() = json("pinned" to false,"tags" to JSONArray(),"folderId" to "")
    @Before fun setup() = runBlocking {
        val context=ApplicationProvider.getApplicationContext<Application>()
        db=Room.inMemoryDatabaseBuilder(context,AppDatabase::class.java).allowMainThreadQueries().build()
        val prefs=Preferences(context)
        prefs.save(Settings(server="https://example.com/",account="test",syncMinutes=0))
        prefs.timing("test",SyncTiming())
        val vault=CredentialVault(context)
        fake=FakeApi(vault)
        repo=Repository(db,prefs,vault,{fake}) {}
    }
    @After fun close() {db.close()}
    private suspend fun seed(local: String="base",base: String="base",remote: String="base",timestamp: Long=10): Document {
        val d=Document(id="d",account="test",name="doc",remoteKey="doc",content=local,baseContent=base,baseTimestamp=10,revision=2,syncedRevision=1,baseMetadata=meta.toString())
        db.store().put(d);db.store().put(PendingOperation("doc:d","test","d","document",2))
        fake.docs["doc"]=RemoteDoc(remote,timestamp,meta)
        return d
    }
    private suspend fun sync() {repo.preferences.timing("test",SyncTiming());repo.sync(manual=true,uploadOnly=true)}
    private suspend fun current()=db.store().doc("d")!!
    @Test fun batchDeleteLoadsBodyAndCommitsRecoveryWithQueue()=runBlocking {
        seed(remote="完整远端正文")
        db.store().put(current().copy(loaded=false,content="",baseContent=""))
        val result=repo.batchDocuments("test",setOf("d"),BatchAction.Delete)
        assertEquals(setOf("d"),result.succeeded)
        assertTrue(current().deleted)
        assertEquals("完整远端正文",current().content)
        assertEquals("完整远端正文",db.store().history("d").first().single().content)
        assertEquals(current().revision,db.store().operations("test").single().revision)
    }
    @Test fun missingBodyCannotCreateEmptyRecoveryAndOtherItemsCanSucceed()=runBlocking {
        seed()
        db.store().put(Document(id="missing",account="test",name="missing",remoteKey="missing",loaded=false))
        val result=repo.batchDocuments("test",linkedSetOf("missing","d"),BatchAction.Delete)
        assertEquals(setOf("d"),result.succeeded)
        assertEquals(setOf("missing"),result.failures.keys)
        assertFalse(db.store().doc("missing")!!.deleted)
        assertTrue(db.store().history("missing").first().isEmpty())
        assertTrue(db.store().operations("test").none {it.target=="missing"})
    }
    @Test fun queueFailureRollsBackDeleteAndRecoveryTogether()=runBlocking {
        seed()
        db.openHelper.writableDatabase.execSQL("CREATE TRIGGER fail_batch_queue BEFORE INSERT ON PendingOperation BEGIN SELECT RAISE(ABORT, 'queue unavailable'); END")
        val result=repo.batchDocuments("test",setOf("d"),BatchAction.Delete)
        assertTrue(result.succeeded.isEmpty())
        assertFalse(current().deleted);assertEquals(2,current().revision)
        assertTrue(db.store().history("d").first().isEmpty())
        assertEquals(2,db.store().operations("test").single().revision)
    }
    @Test fun accountChangeDuringBodyReadCannotDeleteOrExport()=runBlocking {
        seed()
        db.store().put(current().copy(loaded=false,content=""))
        fake.onRead={repo.preferences.save(repo.settings().copy(account="other"))}
        val result=repo.batchDocuments("test",setOf("d"),BatchAction.Delete)
        assertTrue(result.succeeded.isEmpty());assertFalse(current().deleted)
        assertTrue(db.store().history("d").first().isEmpty())
    }
    @Test fun cancellationDuringBodyReadDoesNotCreateRecovery()=runBlocking {
        seed()
        db.store().put(current().copy(loaded=false,content=""))
        fake.onRead={throw kotlinx.coroutines.CancellationException("cancel")}
        try {repo.batchDocuments("test",setOf("d"),BatchAction.Delete);fail("Must propagate cancellation")}
        catch(_:kotlinx.coroutines.CancellationException) {}
        assertFalse(current().deleted);assertTrue(db.store().history("d").first().isEmpty())
    }
    @Test fun batchTagsPreserveOtherTagsAndPinIsAnExplicitDesiredState()=runBlocking {
        seed()
        db.store().put(current().copy(tags="[\"保留\",\"移除\"]"))
        repo.batchDocuments("test",setOf("d"),BatchAction.Tags(listOf("新增","保留"),false))
        repo.batchDocuments("test",setOf("d"),BatchAction.Tags(listOf("移除"),true))
        assertEquals(setOf("保留","新增"),JSONArray(current().tags).strings().toSet())
        repo.batchDocuments("test",setOf("d"),BatchAction.Pin(true))
        val revision=current().revision
        repo.batchDocuments("test",setOf("d"),BatchAction.Pin(true))
        assertTrue(current().pinned);assertEquals(revision,current().revision)
        repo.batchDocuments("test",setOf("d"),BatchAction.Pin(false))
        assertFalse(current().pinned)
    }
    @Test fun batchRejectsEditingConflictAndForeignAccountWithoutMutation()=runBlocking {
        seed()
        repo.beginEditing("d")
        assertTrue(repo.batchDocuments("test",setOf("d"),BatchAction.Delete).succeeded.isEmpty())
        repo.endEditing("d")
        db.store().put(current().copy(conflict=true))
        assertTrue(repo.batchDocuments("test",setOf("d"),BatchAction.Delete).succeeded.isEmpty())
        assertTrue(repo.batchDocuments("other",setOf("d"),BatchAction.Delete).succeeded.isEmpty())
        assertFalse(current().deleted);assertEquals(2,current().revision)
        assertTrue(db.store().history("d").first().isEmpty())
    }
    @Test fun selectedExportRoundTripsAndMissingBodyNeverSucceeds()=runBlocking {
        seed(local="正文")
        val folder=repo.createFolder("分类")
        db.store().put(current().copy(folder=folder,tags="[\"标签\"]",pinned=true))
        val entry=Backup.parse(repo.exportDocuments("test",setOf("d"))).single()
        assertEquals("doc",entry.name);assertEquals("正文",entry.content)
        assertEquals("分类",entry.folder);assertTrue(entry.pinned)
        assertEquals(listOf("标签"),JSONArray(entry.tags).strings())
        db.store().put(Document(id="missing",account="test",name="missing",loaded=false))
        try {repo.exportDocuments("test",setOf("d","missing"));fail("Missing body must fail the complete export")}
        catch(_:Exception) {}
    }
    @Test fun batchMoveQueuesEveryDocumentAndPreservesBodyAndBaseline()=runBlocking {
        val first=seed()
        val second=first.copy(id="second",name="second",remoteKey="second",content="second body")
        db.store().put(second)
        val folder=repo.createFolder("分类")
        assertEquals(2,repo.moveDocuments("test",setOf(first.id,second.id),folder))
        for(id in listOf(first.id,second.id)) {
            val next=db.store().doc(id)!!
            assertEquals(folder,next.folder);assertEquals(3,next.revision)
            assertEquals(meta.toString(),next.baseMetadata)
            assertEquals(3,db.store().operations("test").single {it.id=="doc:$id"}.revision)
        }
        assertEquals("base",current().content)
        assertEquals("second body",db.store().doc("second")!!.content)
        assertEquals(0,repo.moveDocuments("test",setOf(first.id,second.id),folder))
        assertEquals(3,current().revision)
    }
    @Test fun invalidBatchTargetDoesNotPartiallyMoveDocuments()=runBlocking {
        seed()
        val folder=repo.createFolder("分类")
        try {repo.moveDocuments("test",setOf("d","missing"),folder);fail("Expected missing document")}
        catch(_:IllegalStateException) {}
        assertEquals("",current().folder);assertEquals(2,current().revision)
        try {repo.moveDocuments("test",setOf("d"),"missing-folder");fail("Expected missing destination")}
        catch(_:IllegalArgumentException) {}
        assertEquals("",current().folder);assertEquals(2,current().revision)
    }
    @Test fun moveLoadsDirectoryOnlyBodyBeforeQueuingAndCanUngroup()=runBlocking {
        val d=seed(remote="remote body",timestamp=20)
        db.store().put(d.copy(loaded=false,content="",baseContent=""))
        val folder=repo.createFolder("分类")
        repo.moveDocuments("test",setOf("d"),folder)
        assertTrue(current().loaded);assertEquals("remote body",current().content)
        assertEquals("remote body",current().baseContent)
        repo.moveDocuments("test",setOf("d"),"")
        assertEquals("",current().folder);assertEquals("remote body",current().content)
    }
    @Test fun moveRejectsForeignAccountAndDuplicateCategory()=runBlocking {
        seed()
        try {repo.moveDocuments("other",setOf("d"),"");fail("Expected account guard")}
        catch(_:IllegalStateException) {}
        repo.createFolder("分类")
        try {repo.createFolder(" 分类 ");fail("Expected duplicate category")}
        catch(_:IllegalArgumentException) {}
        assertEquals(1,db.store().folders("test").size)
        assertEquals(2,current().revision)
    }
    @Test fun equalLocalRemoteConvergesWithoutWrite()=runBlocking {
        seed("same",remote="same",timestamp=20);sync()
        assertEquals(0,fake.saves);assertEquals(20,current().baseTimestamp);assertEquals(2,current().syncedRevision)
        sync();assertEquals(0,fake.saves);assertTrue(db.store().operations("test").isEmpty())
    }
    @Test fun metadataOnlyEditAdoptsRemoteBodyThenUploadsMetadata()=runBlocking {
        val d=seed(remote="new remote",timestamp=20);db.store().put(d.copy(tags="[\"local\"]"))
        sync();assertEquals("new remote",current().content);assertFalse(current().conflict);assertEquals(0,fake.saves)
        sync();assertEquals("[\"local\"]",fake.docs["doc"]!!.metadata.getJSONArray("tags").toString())
    }
    @Test fun remoteEqualsBaseUploadsLocal()=runBlocking {
        seed("local");sync();assertEquals("local",fake.docs["doc"]!!.value);assertEquals(1,fake.saves)
    }
    @Test fun uploadDuringEditAdvancesOnlySnapshotBaseline()=runBlocking {
        seed("upload");fake.onSave={repo.edit("d","later")};sync()
        assertEquals("later",current().content);assertEquals("upload",current().baseContent)
        assertEquals(3,current().revision);assertEquals(2,current().syncedRevision)
        assertEquals(3,db.store().operations("test").single().revision)
        fake.onSave={};sync();assertEquals("later",fake.docs["doc"]!!.value)
    }
    @Test fun timestampOnlyDifferenceIsNotDeleteConflict()=runBlocking {
        val d=seed(timestamp=20);db.store().put(d.copy(deleted=true));sync()
        assertFalse(current().conflict);assertNull(fake.docs["doc"])
    }
    @Test fun deleteDetectsIndependentRemoteMetadata()=runBlocking {
        val d=seed();db.store().put(d.copy(deleted=true));fake.docs["doc"]!!.metadata.put("tags",JSONArray("[\"remote\"]"));sync()
        assertTrue(current().conflict);assertNotNull(fake.docs["doc"])
    }
    @Test fun renameDetectsIndependentRemoteMetadata()=runBlocking {
        val d=seed();db.store().put(d.copy(name="renamed"));fake.docs["doc"]!!.metadata.put("pinned",true);sync()
        assertTrue(current().conflict);assertNotNull(fake.docs["doc"]);assertNull(fake.docs["renamed"])
    }
    @Test fun unmodifiedMetadataPreservesRemoteDelta()=runBlocking {
        seed("local");fake.docs["doc"]!!.metadata.put("tags",JSONArray("[\"remote\"]"));sync()
        assertEquals("[\"remote\"]",current().tags)
    }
    @Test fun metadataFailureDoesNotRepeatSuccessfulPinOrBody()=runBlocking {
        val d=seed("local");db.store().put(d.copy(pinned=true,tags="[\"tag\"]"));fake.failTags=true
        try {sync();fail("expected failure")}catch(_:ApiException) {}
        assertEquals(1,fake.pins);assertEquals(1,fake.saves)
        fake.failTags=false;sync();assertEquals(1,fake.pins);assertEquals(1,fake.saves);assertEquals(2,current().syncedRevision)
    }
    @Test fun conflict409ReadsLatestAndConvergesWhenSame()=runBlocking {
        seed("local");fake.save409=true;sync()
        assertFalse(current().conflict);assertEquals("local",current().baseContent);assertTrue(db.store().operations("test").isEmpty())
    }
    @Test fun trueConflict409PreservesBothAndIsNotUncertain()=runBlocking {
        seed("local");fake.save409=true;fake.conflicting409=true
        try {sync();fail("expected 409")}catch(_:ApiException) {}
        assertTrue(current().conflict);assertEquals("local",current().content)
        assertEquals("other",db.store().conflict("d")!!.remote);assertFalse(db.store().operations("test").single().uncertain)
    }
    @Test fun oldReadCannotOverwriteAfterTwoMinutesOrRepositoryRestart()=runBlocking {
        seed("new");sync();val committed=current();db.store().put(committed.copy(acknowledgedAt=1))
        fake.docs["doc"]=RemoteDoc("base",10,meta)
        repo=Repository(db,repo.preferences,repo.vault,{fake}) {}
        repo.load("d",true);assertEquals("new",current().content)
        fake.docs["doc"]=RemoteDoc("reasonable newer",1000,meta)
        repo.load("d",true);assertEquals("reasonable newer",current().content)
    }
    @Test fun timestampZeroConflictStillExistsWhenResolved()=runBlocking {
        val d=seed("local",remote="other",timestamp=0);db.store().put(d.copy(conflict=true))
        db.store().put(SyncConflict("d","test","base","local","other",0,"真实冲突",true))
        repo.resolve("d","merged",false);assertEquals("doc",current().remoteKey)
    }
    @Test fun oldSameBodyConflictClearsOnlyWhenMetadataSafe()=runBlocking {
        val d=seed("same",remote="same");db.store().put(d.copy(conflict=true));db.store().put(SyncConflict("d","test","base","same","same",10,"旧误报"))
        sync();assertFalse(current().conflict);assertNull(db.store().conflict("d"))
    }
    @Test fun sameBodyConflictWithChangedMetadataStays()=runBlocking {
        val d=seed("same",remote="same");db.store().put(d.copy(conflict=true));db.store().put(SyncConflict("d","test","base","same","same",10,"分类冲突"))
        fake.docs["doc"]!!.metadata.put("pinned",true);sync();assertTrue(current().conflict)
    }
    @Test fun offeredDraftBlocksLatePullAndOldSessionCannotRevive()=runBlocking {
        seed();val first=repo.openDraft("d");repo.offerDraft("d",first,"old input")
        fake.docs["doc"]=RemoteDoc("remote",20,meta);repo.load("d",true);assertEquals("base",current().content)
        val next=repo.openDraft("d");repo.offerDraft("d",next,"new input")
        assertFalse(repo.persistDraft("d",first,"old input"));assertTrue(repo.persistDraft("d",next,"new input"))
        assertEquals("new input",current().content)
    }
    @Test fun noOpDraftDoesNotIncrementRevision()=runBlocking {
        seed();val session=repo.openDraft("d");repo.offerDraft("d",session,"base");repo.persistDraft("d",session,"base")
        assertEquals(2,current().revision)
    }
    @Test fun cleanOpenEditorAcceptsRemoteAndNoInputDoesNotResurrectSnapshot()=runBlocking {
        seed();repo.beginEditing("d");repo.openDraft("d")
        fake.docs["doc"]=RemoteDoc("remote",20,meta);repo.load("d",true)
        repo.endEditing("d");assertEquals("remote",current().content)
    }
    @Test fun lateReadCannotOverwriteCommittedEdit()=runBlocking {
        seed();fake.docs["doc"]=RemoteDoc("remote",20,meta)
        fake.onRead={repo.edit("d","typed while reading")}
        repo.load("d",true);assertEquals("typed while reading",current().content);assertEquals("base",current().baseContent)
    }
    @Test fun fullPullAcceptsRemoteWithOpenCleanEditor()=runBlocking {
        val d=seed();db.store().put(d.copy(syncedRevision=2));db.store().removeOperation("doc:d")
        repo.beginEditing("d");repo.openDraft("d");fake.docs["doc"]=RemoteDoc("remote",20,meta)
        repo.sync(manual=true);assertEquals("remote",current().content);assertEquals(20,current().baseTimestamp)
    }
    @Test fun trueBodyConflictRetainsLocalAndRemote()=runBlocking {
        seed("local",remote="other",timestamp=20);sync()
        assertTrue(current().conflict);assertEquals("local",current().content);assertEquals("other",db.store().conflict("d")!!.remote)
    }
    @Test fun timestampOnlyChangeRefreshesBaselineWithoutWrite()=runBlocking {
        seed(timestamp=30);sync();assertEquals(30,current().baseTimestamp);assertEquals(0,fake.saves)
    }
    @Test fun supersededDraftOfferNeverWritesOldText()=runBlocking {
        seed();val session=repo.openDraft("d");repo.offerDraft("d",session,"first");repo.offerDraft("d",session,"last")
        assertFalse(repo.persistDraft("d",session,"first"));assertTrue(repo.persistDraft("d",session,"last"))
        assertEquals("last",current().content);assertEquals(3,current().revision)
    }
    @Test fun disjointConcurrentEditsMergeThenUploadOnce()=runBlocking {
        seed("Xbcdef",base="abcdef",remote="abcdeY",timestamp=20)
        sync();assertEquals("XbcdeY",current().content);assertFalse(current().conflict);assertEquals(0,fake.saves)
        sync();assertEquals("XbcdeY",fake.docs["doc"]!!.value);assertEquals(1,fake.saves)
        sync();assertEquals(1,fake.saves)
    }
    @Test fun successfulRenameRetainsMetadataAndSnapshotBaseline()=runBlocking {
        val d=seed("base");db.store().put(d.copy(name="renamed"));sync()
        assertEquals("renamed",current().remoteKey);assertNull(fake.docs["doc"]);assertNotNull(fake.docs["renamed"])
        assertTrue(db.store().operations("test").isEmpty())
    }
    @Test fun migrationPreservesTimestampZeroExistingConflict() {
        val context=ApplicationProvider.getApplicationContext<Application>()
        val helper=androidx.sqlite.db.framework.FrameworkSQLiteOpenHelperFactory().create(
            androidx.sqlite.db.SupportSQLiteOpenHelper.Configuration.builder(context).name(null)
                .callback(object:androidx.sqlite.db.SupportSQLiteOpenHelper.Callback(1) {
                    override fun onCreate(db:androidx.sqlite.db.SupportSQLiteDatabase) {
                        db.execSQL("CREATE TABLE SyncConflict (docId TEXT NOT NULL PRIMARY KEY, account TEXT NOT NULL, base TEXT NOT NULL, local TEXT NOT NULL, remote TEXT NOT NULL, remoteTimestamp INTEGER NOT NULL, reason TEXT NOT NULL)")
                        db.execSQL("INSERT INTO SyncConflict VALUES ('existing','test','','local','remote',0,'真实冲突')")
                        db.execSQL("INSERT INTO SyncConflict VALUES ('missing','test','','local','',0,'远端已删除；保留副本')")
                    }
                    override fun onUpgrade(db:androidx.sqlite.db.SupportSQLiteDatabase,oldVersion:Int,newVersion:Int) {}
                }).build())
        try {
            val sql=helper.writableDatabase;AppDatabase.MIGRATION_1_2.migrate(sql)
            sql.query("SELECT remoteExists FROM SyncConflict WHERE docId='existing'").use {assertTrue(it.moveToFirst());assertEquals(1,it.getInt(0))}
            sql.query("SELECT remoteExists FROM SyncConflict WHERE docId='missing'").use {assertTrue(it.moveToFirst());assertEquals(0,it.getInt(0))}
            sql.query("SELECT * FROM RemoteEvidence").use {assertEquals(0,it.count)}
        } finally {helper.close()}
    }
    @OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
    @Test fun writerCloseDrainsLatestAndReportsOnlyFinalCallback()=runBlocking {
        seed();Dispatchers.setMain(UnconfinedTestDispatcher())
        try {
            val callbacks=java.util.concurrent.CopyOnWriteArrayList<String>()
            val writer=DraftWriter(repo,"d",{fail(it)},{callbacks.add(it)})
            writer.offer("first");writer.offer("final");writer.close();writer.awaitClosed()
            assertEquals("final",current().content);assertEquals("final",callbacks.last());assertFalse(writer.pending)
        } finally {Dispatchers.resetMain()}
    }
    @Test fun newDocumentUploadsClassification()=runBlocking {
        val d=Document(id="d",account="test",name="doc",content="new",pinned=true,tags="[\"tag\"]")
        db.store().put(d);db.store().put(PendingOperation("doc:d","test","d","document",1));sync()
        assertTrue(fake.docs["doc"]!!.metadata.optBoolean("pinned"));assertEquals("[\"tag\"]",fake.docs["doc"]!!.metadata.getJSONArray("tags").toString())
    }
    @Test fun metadataOldReadRemainsRejectedAfterDayRestartAndNewerBody()=runBlocking {
        val d=seed();db.store().put(d.copy(pinned=true));sync()
        val e=db.store().evidence("d")!!;db.store().put(e.copy(metadataAt=1))
        repo=Repository(db,repo.preferences,repo.vault,{fake}) {}
        // A newer body timestamp is not a version for independently stored classification.
        fake.docs["doc"]=RemoteDoc("new body",1000,meta)
        repo.preferences.timing("test",SyncTiming());repo.sync(manual=true)
        assertTrue(current().pinned);assertEquals(1,fake.pins)
        repo.load("d",true) // Independently verify the new body while classification stays old.
        repo.edit("d","later local")
        try {sync();fail("old metadata must keep the queue")}catch(_:IllegalStateException) {}
        assertTrue(current().pinned);assertFalse(current().conflict)
        assertTrue(db.store().operations("test").isNotEmpty());assertEquals(1,fake.pins)
    }
    @Test fun unknownRemoteClassificationStillAdoptsIndependentlyOfBody()=runBlocking {
        val d=seed();db.store().put(d.copy(tags="[\"first\"]"));sync()
        fake.docs["doc"]!!.metadata.put("tags",JSONArray("[\"genuine remote\"]"))
        repo.preferences.timing("test",SyncTiming());repo.sync(manual=true)
        assertEquals("[\"genuine remote\"]",current().tags)
        assertFalse(current().conflict)
    }
    @Test fun convergedMetadataReadDoesNotForgetOlderEvidence()=runBlocking {
        val d=seed();db.store().put(d.copy(pinned=true));sync()
        repo.edit("d","second");sync() // A fully converged directory must not clear the evidence.
        fake.docs["doc"]!!.metadata.put("pinned",false)
        repo.preferences.timing("test",SyncTiming());repo.sync(manual=true)
        assertTrue(current().pinned);assertEquals(1,fake.pins)
    }
    @Test fun renameTargetChangedAfterRequestKeepsBothBodies()=runBlocking {
        val d=seed("local");db.store().put(d.copy(name="renamed"))
        fake.onRename={fake.docs["renamed"]=RemoteDoc("other writer",30,meta)}
        sync()
        assertTrue(current().conflict);assertEquals("local",current().content)
        assertEquals("renamed",current().remoteKey);assertEquals("other writer",db.store().conflict("d")!!.remote)
        assertEquals("other writer",fake.docs["renamed"]!!.value);assertEquals(0,fake.saves)
    }
    @Test fun genuineRenameBodyConflictNeverMovesRemote()=runBlocking {
        val d=seed("local",remote="other",timestamp=20);db.store().put(d.copy(name="renamed"));sync()
        assertTrue(current().conflict);assertEquals("local",current().content)
        assertEquals("other",fake.docs["doc"]!!.value);assertNull(fake.docs["renamed"])
    }
    @Test fun genuineDeleteBodyConflictNeverDeletesRemote()=runBlocking {
        val d=seed("local",remote="other",timestamp=20);db.store().put(d.copy(deleted=true));sync()
        assertTrue(current().conflict);assertEquals("local",current().content)
        assertEquals("other",db.store().conflict("d")!!.remote);assertEquals("other",fake.docs["doc"]!!.value)
    }
    @OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
    @Test fun closedWriterRejectsLateOfferWithoutBlockingRemoteRead()=runBlocking {
        seed();Dispatchers.setMain(UnconfinedTestDispatcher())
        try {
            val writer=DraftWriter(repo,"d",{fail(it)},{})
            writer.offer("final");writer.close();writer.awaitClosed();writer.offer("disposed stale input")
            fake.docs["doc"]=RemoteDoc("new remote",1000,meta)
            // Commit a clean baseline to isolate the offered-input guard from a real merge conflict.
            db.store().put(current().copy(baseContent="final",baseTimestamp=20))
            repo.load("d",true)
            assertEquals("new remote",current().content);assertFalse(writer.pending)
        } finally {Dispatchers.resetMain()}
    }
    private class FakeApi(vault: CredentialVault):Api("https://example.com/","test",vault) {
        val docs=linkedMapOf<String,RemoteDoc>();var saves=0;var pins=0;var failTags=false;var save409=false;var conflicting409=false
        var onSave:suspend ()->Unit={}
        var onRename:suspend ()->Unit={}
        var onRead:suspend ()->Unit={}
        override suspend fun list()=docs.map {(key,d)->JSONObject(d.metadata.toString()).put("key",key).put("ts",d.timestamp)}
        override suspend fun folders()=emptyList<JSONObject>()
        override suspend fun read(key: String):RemoteDoc {val snapshot=docs[key] ?: throw ApiException(404);onRead();return snapshot}
        override suspend fun save(key: String,value: String,timestamp: Long):Long {
            saves++;val old=docs[key];val ts=(old?.timestamp ?: 0)+10
            docs[key]=RemoteDoc(if(conflicting409) "other" else value,ts,old?.metadata ?: json("pinned" to false,"tags" to JSONArray(),"folderId" to ""))
            onSave();if(save409) throw ApiException(409);return ts
        }
        override suspend fun request(path:String,method:String,body:JSONObject?,version:Long?):Any {
            val b=body!!;val key=b.optString("key",b.optString("docKey"))
            when(path) {
                "api/delete" -> docs.remove(key)
                "api/pin" -> {pins++;docs[key]!!.metadata.put("pinned",!docs[key]!!.metadata.optBoolean("pinned"))}
                "api/save-tags" -> {if(failTags) throw ApiException(500);docs[key]!!.metadata.put("tags",b.getJSONArray("tags"))}
                "api/folder-move" -> docs[key]!!.metadata.put("folderId",b.getString("folderId"))
                "api/rename" -> {docs[b.getString("newKey")]=docs.remove(b.getString("oldKey"))!!;onRename()}
                else -> error("unexpected request $path")
            }
            return json("ok" to true)
        }
    }
}
