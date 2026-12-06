package app.text2kv

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.focusable
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusManager
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalView
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.unit.dp
import app.text2kv.ui.*
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk=[30], application=android.app.Application::class)
class CollapsingSearchUiTest {
    @get:Rule val compose=createComposeRule()
    private lateinit var search: CollapsingSearchState
    private lateinit var list: LazyListState
    private lateinit var focus: FocusManager
    private lateinit var scope: CoroutineScope
    private val listFocus=FocusRequester()
    private lateinit var view: android.view.View
    private var query by mutableStateOf("保留的查询")
    private var imeVisible=false

    @OptIn(ExperimentalLayoutApi::class)
    private fun content() {
        compose.setContent {
            MaterialTheme {
                list=rememberLazyListState()
                search=rememberCollapsingSearchState(list)
                focus=LocalFocusManager.current
                view=LocalView.current
                imeVisible=WindowInsets.isImeVisible
                scope=rememberCoroutineScope()
                Column(Modifier.width(360.dp).height(560.dp).collapsingSearchScroll(search)) {
                    CollapsingSearch(query,{query=it},"搜索",search)
                    LazyColumn(Modifier.weight(1f).testTag("list").focusRequester(listFocus).focusable(),state=list) {
                        items(100,key={it}) { Text("文档 $it",Modifier.fillMaxWidth().height(64.dp)) }
                    }
                }
            }
        }
        compose.waitForIdle()
        // API 30 supports explicit IME visibility; older Robolectric windows infer it
        // from missing window geometry. Drive real insets, never the state's guard.
        ime(false)
    }

    private fun ime(visible: Boolean) {
        compose.runOnIdle {
            ViewCompat.dispatchApplyWindowInsets(view, WindowInsetsCompat.Builder()
                .setInsets(WindowInsetsCompat.Type.ime(), if(visible) Insets.of(0,0,0,200) else Insets.NONE)
                .setVisible(WindowInsetsCompat.Type.ime(), visible)
                .build())
        }
        compose.waitForIdle()
        compose.runOnIdle { assertEquals("IME insets must reach the real component",visible,imeVisible) }
    }

    private fun up() {
        compose.onNodeWithTag("list").performTouchInput {
            swipe(start=center.copy(y=height*0.8f),end=center.copy(y=height*0.2f),durationMillis=600)
        }
        compose.waitForIdle()
    }

    @Test fun upwardDragCollapsesWithinBoundsAndRetainsQuery() {
        content()
        up()
        compose.onNodeWithContentDescription("展开搜索").assertIsDisplayed()
        compose.onNode(hasSetTextAction()).assertDoesNotExist()
        compose.runOnIdle {
            assertTrue(list.firstVisibleItemIndex>0)
            assertTrue(search.heightPx>0f)
            assertEquals(search.heightPx,search.offsetPx,0.5f)
            assertEquals("保留的查询",query)
        }
        up()
        compose.runOnIdle { assertEquals(search.heightPx,search.offsetPx,0.5f) }
    }

    @Test fun downwardDragExpandsBeforeReachingTop() {
        content()
        repeat(3) {up()}
        compose.onNodeWithContentDescription("展开搜索").assertIsDisplayed()
        compose.onNodeWithTag("list").performTouchInput {
            swipe(start=center.copy(y=height*0.2f),end=center.copy(y=height*0.6f),durationMillis=600)
        }
        compose.waitForIdle()
        compose.runOnIdle {
            assertTrue(list.canScrollBackward)
            assertEquals(0f,search.offsetPx,0.5f)
        }
        compose.onNode(hasSetTextAction()).assertIsDisplayed()
    }

    @Test fun returningToTopExpandsWithoutChangingQuery() {
        content()
        up()
        compose.onNodeWithContentDescription("展开搜索").assertIsDisplayed()
        compose.runOnIdle {scope.launch {list.scrollToItem(0)}}
        compose.waitForIdle()
        compose.runOnIdle {
            assertFalse(list.canScrollBackward)
            assertEquals(0f,search.offsetPx,0.5f)
            assertEquals("保留的查询",query)
        }
        compose.onNode(hasSetTextAction()).assertIsDisplayed()
    }

    @Test fun restoreButtonPreservesExactListPositionAndFocusKeepsSearchVisible() {
        content()
        up()
        var index=0; var offset=0
        compose.runOnIdle {index=list.firstVisibleItemIndex;offset=list.firstVisibleItemScrollOffset}
        compose.onNodeWithContentDescription("展开搜索").assertHeightIsAtLeast(48.dp).assertWidthIsAtLeast(48.dp).performClick()
        compose.onNode(hasSetTextAction()).assertIsFocused().assertTextContains("保留的查询")
        compose.runOnIdle {
            assertEquals(index,list.firstVisibleItemIndex)
            assertEquals(offset,list.firstVisibleItemScrollOffset)
        }
        up()
        compose.onNode(hasSetTextAction()).assertIsDisplayed().assertIsFocused()
        compose.runOnIdle {assertEquals(0f,search.offsetPx,0.5f)}
    }

    @Test fun heldOpenForImeRejectsCollapseUntilReleased() {
        content()
        up()
        compose.onNodeWithContentDescription("展开搜索").assertIsDisplayed()
        ime(true)
        compose.onNode(hasSetTextAction()).assertIsDisplayed().assertIsNotFocused()
        var index=0
        compose.runOnIdle { index=list.firstVisibleItemIndex }
        up()
        compose.runOnIdle {
            assertTrue("The list must still respond to a real drag",list.firstVisibleItemIndex>index)
            assertEquals(0f,search.offsetPx,0.5f)
            assertEquals("保留的查询",query)
        }
        ime(false)
        up()
        compose.onNodeWithContentDescription("展开搜索").assertIsDisplayed()
        compose.runOnIdle { assertEquals(search.heightPx,search.offsetPx,0.5f) }
    }

    @Test fun programmaticScrollDoesNotCollapseSearch() {
        content()
        compose.runOnIdle { scope.launch { list.scrollToItem(20,17) } }
        compose.waitForIdle()
        compose.onNode(hasSetTextAction()).assertIsDisplayed()
        compose.runOnIdle {
            assertEquals(20,list.firstVisibleItemIndex)
            assertEquals(17,list.firstVisibleItemScrollOffset)
            assertEquals(0f,search.offsetPx,0.5f)
            assertEquals("保留的查询",query)
        }
        up()
        compose.onNodeWithContentDescription("展开搜索").assertIsDisplayed()
    }

    @Test fun editingQueryDoesNotLetComponentResetOrClearList() {
        content()
        up()
        compose.onNodeWithContentDescription("展开搜索").performClick()
        var index=0; var offset=0
        compose.runOnIdle {index=list.firstVisibleItemIndex;offset=list.firstVisibleItemScrollOffset}
        compose.onNode(hasSetTextAction()).performTextReplacement("新查询")
        compose.runOnIdle {
            assertEquals("新查询",query)
            assertEquals(index,list.firstVisibleItemIndex)
            assertEquals(offset,list.firstVisibleItemScrollOffset)
            focus.clearFocus(force=true)
            listFocus.requestFocus()
        }
        compose.waitForIdle()
        ime(false)
        compose.onNode(hasSetTextAction()).assertIsNotFocused()
        up()
        compose.runOnIdle { assertEquals("After focus release: ime=$imeVisible list=${list.firstVisibleItemIndex}:${list.firstVisibleItemScrollOffset}",search.heightPx,search.offsetPx,0.5f) }
        compose.onNodeWithContentDescription("展开搜索").assertIsDisplayed()
        compose.runOnIdle {assertEquals("新查询",query)}
    }
}
