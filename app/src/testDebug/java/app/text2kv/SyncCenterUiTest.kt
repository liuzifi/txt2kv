package app.text2kv

import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.*
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import app.text2kv.data.*
import app.text2kv.ui.SyncCenter
import app.text2kv.ui.RenameDocumentDialog
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk=[28], application=android.app.Application::class)
class SyncCenterUiTest {
    @get:Rule val compose=createComposeRule()
    @Test fun emptyQueueRendersAndDismisses() {
        var dismissed=false
        compose.setContent { MaterialTheme {SyncCenter(Settings(),SyncTiming(),null,emptyList(),emptyList(),emptyList(),emptyList(),{dismissed=true},{},{},{},{})} }
        compose.onNodeWithText("没有待处理操作").assertExists()
        compose.onNodeWithContentDescription("返回").performClick()
        compose.runOnIdle {assertTrue(dismissed)}
    }
    @Test fun failedConflictAndDeletedSameIdRenderAndOperate() {
        val doc=Document(id="same",account="a",name="草稿",deleted=true,conflict=true)
        val conflict=SyncConflict("same","a","","本地","远端",1,"冲突")
        val op=PendingOperation("same","a","same","document",1,attempts=2,error="上传失败")
        var restored=false; var opened=false; var uploaded=false
        compose.setContent {MaterialTheme {SyncCenter(Settings(server="https://example.com"),SyncTiming(),null,listOf(doc),emptyList(),listOf(op),listOf(conflict),{},{uploaded=it},{},{opened=true},{restored=true})} }
        compose.onNodeWithText("仅上传待处理").performClick()
        compose.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("处理冲突：草稿"))
        compose.onNodeWithText("处理冲突：草稿").performClick()
        compose.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("恢复删除副本：草稿"))
        compose.onNodeWithText("恢复删除副本：草稿").performClick()
        compose.runOnIdle {assertTrue(uploaded);assertTrue(opened);assertTrue(restored)}
    }
    @Test fun queueTransitionsKeepNamespacesIndependent() {
        val doc=Document(id="doc:x",account="a",name="草稿",deleted=true)
        var populated by mutableStateOf(false)
        compose.setContent {MaterialTheme {SyncCenter(Settings(),SyncTiming(),null,if(populated) listOf(doc) else emptyList(),emptyList(),if(populated) listOf(PendingOperation("doc:x","a",doc.id,"document",1)) else emptyList(),if(populated) listOf(SyncConflict(doc.id,"a","","","",0,"")) else emptyList(),{},{},{},{},{})} }
        compose.runOnIdle {populated=true}
        compose.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("恢复删除副本：草稿"))
        compose.onNodeWithText("恢复删除副本：草稿").assertExists()
        compose.runOnIdle {populated=false}
        compose.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("没有待处理操作"))
        compose.onNodeWithText("没有待处理操作").assertExists()
    }
    @Test fun renameNoOpAndCancelNeverSave() {
        var saved=0; var dismissed=0
        compose.setContent {MaterialTheme {RenameDocumentDialog("当前名",{dismissed++},{saved++})} }
        compose.onNodeWithText("确认").performClick()
        compose.runOnIdle {assertEquals(0,saved);assertEquals(1,dismissed)}
        compose.onNodeWithText("取消").performClick()
        compose.runOnIdle {assertEquals(0,saved)}
    }
    @Test fun renameRejectsBlankAndKeepsDialogOpen() {
        var saved=0
        compose.setContent {MaterialTheme {RenameDocumentDialog("当前名",{},{saved++})} }
        compose.onNode(hasSetTextAction()).performTextReplacement(" ")
        compose.onNodeWithText("确认").performClick()
        compose.onNodeWithText("请输入文档名").assertExists()
        compose.runOnIdle {assertEquals(0,saved)}
    }
    @Test fun renameShowsTransactionCollisionAndCanRetry() {
        var saved=""
        compose.setContent {MaterialTheme {RenameDocumentDialog("当前名",{},{name->if(name=="重复") throw IllegalArgumentException("同名文档已存在");saved=name})} }
        compose.onNode(hasSetTextAction()).performTextReplacement("重复")
        compose.onNodeWithText("确认").performClick()
        compose.onNodeWithText("同名文档已存在").assertExists()
        compose.onNode(hasSetTextAction()).performTextReplacement(" 新名称 ")
        compose.onNodeWithText("确认").performClick()
        compose.runOnIdle {assertEquals("新名称",saved)}
    }
}
