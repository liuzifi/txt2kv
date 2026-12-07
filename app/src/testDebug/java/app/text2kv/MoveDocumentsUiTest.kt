package app.text2kv

import android.app.Application
import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import app.text2kv.data.Folder
import app.text2kv.ui.MoveDocumentsScreen
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk=[30],application=Application::class)
class MoveDocumentsUiTest {
    @get:Rule val compose=createComposeRule()

    @Test fun selectedDestinationIsPassedAndOnlySuccessfulMoveDismisses() {
        var attempts=0;var dismissed=false;var destination=""
        compose.setContent { MaterialTheme {
            MoveDocumentsScreen(3,listOf(Folder(id="folder",account="test",name="工作")),
                onDismiss={dismissed=true},onCreate={"new"},onMove={
                    destination=it;attempts++
                    if(attempts==1) error("暂时无法移动，请重试")
                })
        } }
        compose.onNodeWithText("已选择 3 篇文档").assertIsDisplayed()
        compose.onNodeWithText("工作").performClick()
        compose.onNodeWithText("移动到此处").performClick()
        compose.onNodeWithText("暂时无法移动，请重试").assertIsDisplayed()
        compose.runOnIdle {assertFalse(dismissed);assertEquals("folder",destination)}
        compose.onNodeWithText("移动到此处").performClick()
        compose.runOnIdle {assertTrue(dismissed);assertEquals(2,attempts)}
    }

    @Test fun newlyCreatedCategoryBecomesTheMoveDestination() {
        var created="";var destination="";var dismissed=false
        compose.setContent { MaterialTheme {
            MoveDocumentsScreen(1,emptyList(),onDismiss={dismissed=true},
                onCreate={created=it;"created-id"},onMove={destination=it})
        } }
        compose.onNodeWithText("新建分类").performClick()
        compose.onNode(hasSetTextAction()).performTextInput("新分类")
        compose.onNodeWithText("创建",useUnmergedTree=true).performClick()
        compose.waitForIdle()
        compose.onNodeWithText("移动到此处").performClick()
        compose.runOnIdle {assertEquals("新分类",created);assertEquals("created-id",destination);assertTrue(dismissed)}
    }
}
