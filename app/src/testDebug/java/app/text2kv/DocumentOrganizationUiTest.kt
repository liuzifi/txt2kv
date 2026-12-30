package app.text2kv

import android.app.Application
import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import app.text2kv.data.*
import app.text2kv.ui.AppScreen
import kotlinx.coroutines.runBlocking
import org.junit.*
import org.junit.Assert.*
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk=[30],application=Application::class)
class DocumentOrganizationUiTest {
    @get:Rule val compose=createComposeRule()
    private lateinit var db: AppDatabase
    private lateinit var repo: Repository
    @Before fun setup()=runBlocking {
        val context=ApplicationProvider.getApplicationContext<Application>()
        db=Room.inMemoryDatabaseBuilder(context,AppDatabase::class.java).allowMainThreadQueries().build()
        val prefs=Preferences(context)
        prefs.save(Settings(account="organize-test",syncMinutes=0))
        repo=Repository(db,prefs,CredentialVault(context)) {}
        for(id in listOf("first","second")) db.store().put(Document(id=id,account="organize-test",name=id,content="正文",loaded=true))
        db.store().put(Folder(id="folder",account="organize-test",name="目标分类"))
    }
    @After fun close() {db.close()}

    @Test fun explicitSelectionStartsEmptyAndRemovingLastItemKeepsMode() {
        compose.setContent {MaterialTheme {AppScreen(repo,Settings(account="organize-test",syncMinutes=0),false)}}
        compose.waitUntil(10_000) {compose.onAllNodesWithText("first").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithText("多选").performClick()
        compose.onNodeWithText("已选 0 篇").assertIsDisplayed()
        compose.onNodeWithContentDescription("新建文档").assertDoesNotExist()
        compose.onNodeWithText("first").performClick()
        compose.onNodeWithText("已选 1 篇").assertIsDisplayed()
        compose.onNodeWithText("first").performClick()
        compose.onNodeWithText("已选 0 篇").assertIsDisplayed()
        compose.onNodeWithContentDescription("全选当前结果").performClick()
        compose.onNodeWithContentDescription("清空选择").performClick()
        compose.onNodeWithText("已选 0 篇").assertIsDisplayed()
        compose.onNodeWithContentDescription("取消多选").performClick()
        compose.onNodeWithText("多选").assertIsDisplayed()
        compose.onNodeWithContentDescription("新建文档").assertExists()
    }

    @Test fun filterChangeClearsSelectionButKeepsSelectionMode() {
        compose.setContent {MaterialTheme {AppScreen(repo,Settings(account="organize-test",syncMinutes=0),false)}}
        compose.waitUntil(10_000) {compose.onAllNodesWithText("first").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithText("first").performTouchInput {longClick()}
        compose.onNodeWithText("已选 1 篇").assertIsDisplayed()
        compose.onNodeWithText("未分组").performClick()
        compose.onNodeWithText("已选 0 篇").assertIsDisplayed()
        compose.onNodeWithText("搜索或分类已改变，已清空选择").assertExists()
    }

    @Test fun batchDeleteKeepsFailedItemSelectedAndRetryOnlyDeletesThatItem() {
        runBlocking {repo.beginEditing("second")}
        compose.setContent {MaterialTheme {AppScreen(repo,Settings(account="organize-test",syncMinutes=0),false)}}
        compose.waitUntil(10_000) {compose.onAllNodesWithText("first").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithText("多选").performClick()
        compose.onNodeWithContentDescription("全选当前结果").performClick()
        compose.onNodeWithText("删除").performClick()
        compose.onNodeWithText("删除 2 篇文档").assertExists()
        compose.onNodeWithText("确认").performClick()
        compose.waitUntil(10_000) {runBlocking {db.store().doc("first")!!.deleted}}
        compose.onNodeWithText("已选 1 篇").assertIsDisplayed()
        compose.runOnIdle {repo.endEditing("second")}
        compose.onNodeWithText("删除").performClick()
        compose.onNodeWithText("删除 1 篇文档").assertExists()
        compose.onNodeWithText("确认").performClick()
        compose.waitUntil(10_000) {runBlocking {db.store().doc("second")!!.deleted}}
        compose.onNodeWithText("已选 0 篇").assertIsDisplayed()
    }

    @Test fun cancellingDocumentDialogDoesNotReopenItsMenu() {
        compose.setContent {MaterialTheme {AppScreen(repo,Settings(account="organize-test",syncMinutes=0),false)}}
        compose.waitUntil(10_000) {compose.onAllNodesWithText("first").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithContentDescription("first 的操作").performClick()
        compose.onNode(hasText("编辑标签") and hasClickAction())
            .performScrollTo().performSemanticsAction(SemanticsActions.OnClick)
        compose.onNode(hasText("取消") and hasAnyAncestor(isDialog())).performClick()
        compose.onNodeWithText("编辑标签").assertDoesNotExist()
        compose.onNodeWithText("系统分享正文").assertDoesNotExist()
        compose.onNodeWithContentDescription("first 的操作").assertIsDisplayed()
    }

    @Test fun singleDocumentMenuOpensMovePickerAndRetainsTargetAfterMenuCloses() {
        compose.setContent {MaterialTheme {AppScreen(repo,Settings(account="organize-test",syncMinutes=0),false)}}
        compose.waitUntil(10_000) {compose.onAllNodesWithText("first").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithContentDescription("first 的操作").performClick()
        compose.waitForIdle()
        // Robolectric 不向 ModalBottomSheet 的独立窗口派发触摸坐标，performClick 在此无效；
        // 语义 OnClick 仍会执行真实的 clickable onClick，因此用它触发菜单项。
        compose.onNode(hasText("移动到") and hasClickAction())
            .performScrollTo()
            .performSemanticsAction(SemanticsActions.OnClick)
        compose.waitUntil(10_000) {compose.onAllNodesWithText("已选择 1 篇文档").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithText("已选择 1 篇文档").assertIsDisplayed()
        compose.waitUntil(10_000) {compose.onAllNodesWithText("目标分类").fetchSemanticsNodes().isNotEmpty()}
        compose.onAllNodesWithText("目标分类").onLast().performClick()
        compose.onNodeWithText("移动到此处").performClick()
        compose.waitUntil(10_000) {runBlocking {db.store().doc("first")!!.folder=="folder"}}
        compose.runOnIdle {runBlocking {assertEquals("",db.store().doc("second")!!.folder)}}
    }

    @Test fun longPressSelectAllAndMoveUpdatesBothDocuments() {
        compose.setContent {MaterialTheme {AppScreen(repo,Settings(account="organize-test",syncMinutes=0),false)}}
        compose.waitUntil(10_000) {compose.onAllNodesWithText("first").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithText("first").performTouchInput {longClick()}
        compose.onNodeWithContentDescription("全选当前结果").performClick()
        compose.onNodeWithText("已选 2 篇").assertIsDisplayed()
        compose.onNodeWithContentDescription("批量移动到").performClick()
        compose.onNodeWithText("已选择 2 篇文档").assertIsDisplayed()
        compose.waitUntil(10_000) {compose.onAllNodesWithText("目标分类").fetchSemanticsNodes().isNotEmpty()}
        compose.onAllNodesWithText("目标分类").onLast().performClick()
        compose.onNodeWithText("移动到此处").performClick()
        compose.waitUntil(10_000) {runBlocking {db.store().docs("organize-test").all {it.folder=="folder"}}}
        compose.onNodeWithText("已选 0 篇").assertIsDisplayed()
        compose.onNodeWithContentDescription("新建文档").assertDoesNotExist()
        compose.runOnIdle {runBlocking {
            assertEquals(2,db.store().operations("organize-test").count {it.kind=="document"})
            assertTrue(db.store().docs("organize-test").all {it.content=="正文"})
        }}
    }
}
