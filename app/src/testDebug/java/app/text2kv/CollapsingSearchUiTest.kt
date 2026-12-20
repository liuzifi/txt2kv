package app.text2kv

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.focusable
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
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

    /** Mirrors the real pages: a toolbar row owns the search entry, the field is inside the list column. */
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
                    Row(Modifier.fillMaxWidth().height(56.dp)) {
                        Spacer(Modifier.weight(1f))
                        IconButton(rememberSearchToggle(search) {query=""}) {Icon(Icons.Default.Search,"工具栏搜索")}
                    }
                    CollapsingSearch(query,{query=it},"搜索",search)
                    Text("计数行",Modifier.fillMaxWidth().height(40.dp))
                    LazyColumn(Modifier.weight(1f).testTag("list").focusRequester(listFocus).focusable(),state=list) {
                        items(100,key={it}) { Text("文档 $it",Modifier.fillMaxWidth().height(64.dp).testTag("row-$it")) }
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

    private fun openField() {
        compose.onNodeWithContentDescription("工具栏搜索").performClick()
        compose.waitForIdle()
    }

    /** Toolbar open followed by focus/IME release: a visible but unfocused field, as on entry before. */
    private fun openUnfocused() {
        openField()
        // Hand focus to the list explicitly. clearFocus alone lets the host view request
        // focus again in Robolectric and Compose restores the previously focused field.
        compose.runOnIdle {
            focus.clearFocus(force=true)
            listFocus.requestFocus()
        }
        compose.waitForIdle()
        ime(false)
    }

    private fun up() {
        compose.onNodeWithTag("list").performTouchInput {
            swipe(start=center.copy(y=height*0.8f),end=center.copy(y=height*0.2f),durationMillis=600)
        }
        compose.waitForIdle()
    }

    private fun listTop(): Float = compose.onNodeWithTag("list").getUnclippedBoundsInRoot().top.value

    private fun listHeight(): Float = blockHeight(compose.onNodeWithTag("list").getUnclippedBoundsInRoot())

    private fun blockHeight(bounds: androidx.compose.ui.unit.DpRect): Float = (bounds.bottom - bounds.top).value

    private fun fieldHeightDp(): Float = search.heightPx / compose.density.density

    @Test fun upwardDragCollapsesWithinBoundsAndRetainsQuery() {
        content()
        openUnfocused()
        up()
        // The field is gone, not merely clipped, so no empty strip and no stray button remain.
        compose.onNodeWithTag("collapsing-search").assertDoesNotExist()
        compose.onNode(hasSetTextAction()).assertDoesNotExist()
        compose.onNodeWithContentDescription("展开搜索").assertDoesNotExist()
        compose.runOnIdle {
            assertTrue(list.firstVisibleItemIndex>0)
            assertTrue(search.heightPx>0f)
            assertEquals(search.heightPx,search.offsetPx,0.5f)
            assertEquals("保留的查询",query)
        }
        up()
        compose.runOnIdle { assertEquals(search.heightPx,search.offsetPx,0.5f) }
        compose.onNodeWithTag("collapsing-search").assertDoesNotExist()
    }

    @Test fun foldedFieldReleasesItsHeightAndGrowsTheListViewport() {
        content()
        openUnfocused()
        val expandedTop=listTop(); val expandedHeight=listHeight()
        assertEquals(expandedTop,compose.onNodeWithTag("row-0").getUnclippedBoundsInRoot().top.value,1f)
        compose.runOnIdle {
            assertTrue("The field must be measured while expanded",search.heightPx>0f)
            assertFalse(search.collapsed)
        }
        compose.onNodeWithTag("collapsing-search").assertHeightIsAtLeast(40.dp)
        val fieldDp=fieldHeightDp()
        up()
        compose.onNodeWithTag("collapsing-search").assertDoesNotExist()
        val collapsedTop=listTop(); val collapsedHeight=listHeight()
        println("Search geometry dp: field=$fieldDp expandedTop=$expandedTop collapsedTop=$collapsedTop expandedViewport=$expandedHeight collapsedViewport=$collapsedHeight")
        runOnIdleAsserts {
            // The list moves up by exactly the space the field used to occupy...
            assertEquals(fieldDp,expandedTop-collapsedTop,1f)
            // ...and the viewport grows by the same amount, which is the point of folding.
            assertEquals(fieldDp,collapsedHeight-expandedHeight,1f)
            assertTrue("Folding must actually add visible list height",collapsedHeight>expandedHeight)
            // Nothing remains reserved at the old position.
            assertTrue(list.canScrollBackward)
        }
    }

    @Test fun expandedFieldMatchesMeasuredHeight() {
        content()
        openField()
        compose.runOnIdle {assertFalse(search.collapsed); assertTrue(search.heightPx>0f)}
        val bounds=compose.onNodeWithTag("collapsing-search").getUnclippedBoundsInRoot()
        compose.runOnIdle {assertEquals(fieldHeightDp(),blockHeight(bounds),1f)}
    }

    @Test fun toolbarEntryReopensAndFocusesWithoutMovingTheList() {
        content()
        openUnfocused()
        up()
        compose.onNodeWithTag("collapsing-search").assertDoesNotExist()
        var index=0; var offset=0
        compose.runOnIdle {index=list.firstVisibleItemIndex;offset=list.firstVisibleItemScrollOffset}
        compose.onNodeWithContentDescription("工具栏搜索").performClick()
        compose.onNode(hasSetTextAction()).assertIsDisplayed().assertIsFocused().assertTextContains("保留的查询")
        compose.onNodeWithTag("collapsing-search").assertHeightIsAtLeast(40.dp)
        compose.runOnIdle {
            assertEquals(index,list.firstVisibleItemIndex)
            assertEquals(offset,list.firstVisibleItemScrollOffset)
            assertEquals(0f,search.offsetPx,0.5f)
            assertEquals("保留的查询",query)
        }
        up()
        compose.onNode(hasSetTextAction()).assertIsDisplayed().assertIsFocused()
        compose.runOnIdle {assertEquals(0f,search.offsetPx,0.5f)}
    }

    @Test fun downwardDragExpandsBeforeReachingTop() {
        content()
        openUnfocused()
        repeat(3) {up()}
        compose.onNodeWithTag("collapsing-search").assertDoesNotExist()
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
        openUnfocused()
        up()
        compose.onNodeWithTag("collapsing-search").assertDoesNotExist()
        compose.runOnIdle {scope.launch {list.scrollToItem(0)}}
        compose.waitForIdle()
        compose.runOnIdle {
            assertFalse(list.canScrollBackward)
            assertEquals(0f,search.offsetPx,0.5f)
            assertEquals("保留的查询",query)
        }
        compose.onNode(hasSetTextAction()).assertIsDisplayed()
        compose.onNodeWithTag("collapsing-search").assertHeightIsAtLeast(40.dp)
    }

    @Test fun heldOpenForImeRejectsCollapseUntilReleased() {
        content()
        openUnfocused()
        up()
        compose.onNodeWithTag("collapsing-search").assertDoesNotExist()
        ime(true)
        compose.onNode(hasSetTextAction()).assertIsDisplayed()
        up()
        compose.onNodeWithTag("collapsing-search").assertHeightIsAtLeast(40.dp)
        compose.runOnIdle {
            assertTrue("The list must still respond to a real drag",list.firstVisibleItemIndex>0)
            assertEquals(0f,search.offsetPx,0.5f)
            assertEquals("保留的查询",query)
        }
        ime(false)
        up()
        compose.onNodeWithTag("collapsing-search").assertDoesNotExist()
        compose.runOnIdle { assertEquals(search.heightPx,search.offsetPx,0.5f) }
    }

    @Test fun programmaticScrollDoesNotCollapseSearch() {
        content()
        openUnfocused()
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
        compose.onNodeWithTag("collapsing-search").assertDoesNotExist()
    }

    @Test fun editingQueryDoesNotLetComponentResetOrClearList() {
        content()
        openUnfocused()
        up()
        compose.onNodeWithContentDescription("工具栏搜索").performClick()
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
        compose.onNodeWithTag("collapsing-search").assertDoesNotExist()
        compose.runOnIdle {assertEquals("新查询",query)}
    }

    @Test fun clearButtonIsInsideFieldAndKeepsSearchFocused() {
        content()
        compose.onNodeWithContentDescription("工具栏搜索").performClick()
        val field=compose.onNode(hasSetTextAction()).getUnclippedBoundsInRoot()
        val clear=compose.onNodeWithContentDescription("清除搜索内容").getUnclippedBoundsInRoot()
        val cancel=compose.onNodeWithTag("cancel-search").getUnclippedBoundsInRoot()
        assertTrue(clear.left>=field.left && clear.right<=field.right)
        assertTrue(cancel.left>=field.right)
        compose.onNodeWithContentDescription("清除搜索内容").performClick()
        compose.runOnIdle {assertEquals("",query); assertFalse(search.collapsed)}
        compose.onNode(hasSetTextAction()).assertIsDisplayed().assertIsFocused()
        compose.onNodeWithContentDescription("清除搜索内容").assertDoesNotExist()
        compose.onNodeWithText("取消").assertIsDisplayed()
    }

    @Test fun cancelExitsSearchUntilExplicitlyReopenedDespiteImeAndScroll() {
        content()
        compose.onNodeWithContentDescription("工具栏搜索").performClick()
        ime(true)
        compose.onNodeWithText("取消").performClick()
        compose.onNodeWithTag("collapsing-search").assertDoesNotExist()
        compose.runOnIdle {assertEquals("",query); assertFalse(search.focusPending)}
        // A delayed IME update and the query reset's scroll-to-top must not reopen it.
        ime(false)
        ime(true)
        compose.runOnIdle {scope.launch {list.scrollToItem(0)}; search.expand()}
        up()
        compose.onNodeWithTag("collapsing-search").assertDoesNotExist()
        ime(false)
        compose.onNodeWithContentDescription("工具栏搜索").performClick()
        compose.onNode(hasSetTextAction()).assertIsDisplayed().assertIsFocused()
        compose.runOnIdle {assertFalse(search.collapsed); assertEquals("",query)}
    }

    @Test fun defaultClosedAndToolbarTogglesOpenThenClosed() {
        content()
        // Closed on entry: no field, nothing focused, no height reserved.
        compose.onNodeWithTag("collapsing-search").assertDoesNotExist()
        compose.onNode(hasSetTextAction()).assertDoesNotExist()
        compose.runOnIdle {assertTrue(search.collapsed); assertFalse(search.visible); assertEquals("保留的查询",query)}
        // First tap opens and focuses the existing query.
        openField()
        compose.onNodeWithTag("collapsing-search").assertIsDisplayed().assertHeightIsAtLeast(40.dp)
        compose.onNode(hasSetTextAction()).assertIsDisplayed().assertIsFocused()
        compose.runOnIdle {assertTrue(search.visible); assertFalse(search.collapsed); assertEquals("保留的查询",query)}
        // Second tap on the same button closes it and clears the query.
        compose.onNodeWithContentDescription("工具栏搜索").performClick()
        compose.waitForIdle()
        compose.onNodeWithTag("collapsing-search").assertDoesNotExist()
        compose.onNode(hasSetTextAction()).assertDoesNotExist()
        compose.runOnIdle {
            assertFalse(search.visible); assertTrue(search.collapsed)
            assertFalse(search.focusPending)
            assertEquals("",query)
        }
        // Late IME updates and scroll-to-top must not reopen a closed field.
        ime(true)
        up()
        compose.runOnIdle {scope.launch {list.scrollToItem(0)}; search.expand()}
        compose.waitForIdle()
        ime(false)
        compose.onNodeWithTag("collapsing-search").assertDoesNotExist()
        compose.runOnIdle {assertFalse(search.visible); assertTrue(search.collapsed)}
    }

    @Test fun foldedSearchReopensOnToolbarTapBeforeClosing() {
        content()
        openUnfocused()
        up()
        compose.onNodeWithTag("collapsing-search").assertDoesNotExist()
        compose.runOnIdle {assertTrue(search.visible); assertTrue(search.collapsed)}
        // Folded by scrolling is not closed: the first tap restores it instead of clearing.
        openField()
        compose.onNode(hasSetTextAction()).assertIsDisplayed().assertIsFocused()
        compose.runOnIdle {assertTrue(search.visible); assertFalse(search.collapsed); assertEquals("保留的查询",query)}
        compose.onNodeWithContentDescription("工具栏搜索").performClick()
        compose.waitForIdle()
        compose.onNodeWithTag("collapsing-search").assertDoesNotExist()
        compose.runOnIdle {assertFalse(search.visible); assertTrue(search.collapsed); assertEquals("",query)}
    }

    private fun runOnIdleAsserts(block: () -> Unit) = compose.runOnIdle(block)
}
