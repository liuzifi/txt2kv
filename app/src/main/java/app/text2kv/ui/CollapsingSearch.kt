package app.text2kv.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Clear
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusEvent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import kotlin.math.roundToInt

/**
 * UI-only state: scrolling never recreates the field's query or the list position.
 *
 * The field reports its full height through [measure]; the emitted layout height is
 * `heightPx - offsetPx`, so a fully folded state is a real zero-height row instead of a
 * reserved strip. Once folded the host stops composing the field at all, which guarantees
 * that neither an invisible input nor a leftover icon button can intercept list touches.
 */
@Stable
class CollapsingSearchState internal constructor(private val listState: LazyListState) {
    /** Explicit user intent owned by the toolbar search button; closed until opened. */
    var visible by mutableStateOf(false)
        private set
    var offsetPx by mutableFloatStateOf(0f)
        private set
    var heightPx by mutableFloatStateOf(0f)
        private set
    private var focusHeld by mutableStateOf(false)
    private var imeHeld by mutableStateOf(false)
    private val heldOpen: Boolean get() = focusHeld || imeHeld
    /** One-shot request from the page toolbar: expand, then focus the field. */
    internal var focusPending by mutableStateOf(false)
        private set
    val collapsed: Boolean get() = !visible || (heightPx > 0f && offsetPx >= heightPx)

    internal fun measure(height: Int) {
        heightPx = height.toFloat()
        offsetPx = offsetPx.coerceIn(0f, heightPx)
    }
    internal fun holdOpen(value: Boolean) {
        focusHeld = value
        if(heldOpen) expand()
    }
    /** Observed at the host so a fold cannot outlive a visible IME. */
    internal fun holdIme(value: Boolean) {
        imeHeld = value
        if(heldOpen) expand()
    }
    /** Unfold a visible field; automatic hooks never reopen a closed one. */
    fun expand() { if(visible) offsetPx = 0f }
    /** Toolbar entry: reveal the field and focus it. */
    fun open() {
        visible = true
        offsetPx = 0f
        focusPending = true
    }
    /** Explicit close must survive scroll-to-top, focus/IME callbacks and delayed IME updates. */
    fun close() {
        visible = false
        focusPending = false
        focusHeld = false
        offsetPx = heightPx
    }
    /** Folded-by-scroll still counts as shown, so the next tap reopens instead of clearing. */
    fun toggle() { if(collapsed) open() else close() }
    internal fun consumeFocus() { focusPending = false }

    // Observe, rather than consume, drag deltas: the LazyColumn keeps its own scroll position.
    val connection = object : NestedScrollConnection {
        override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
            if(!visible || source != NestedScrollSource.UserInput) return Offset.Zero
            // Dragging down at the top always restores the field, folded or not.
            if(heldOpen || (!listState.canScrollBackward && available.y > 0f)) expand()
            else offsetPx = (offsetPx - available.y).coerceIn(0f, heightPx)
            return Offset.Zero
        }
        override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
            if(visible && !listState.canScrollBackward) expand()
            return Offset.Zero
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun rememberCollapsingSearchState(listState: LazyListState): CollapsingSearchState {
    val state = remember(listState) { CollapsingSearchState(listState) }
    LaunchedEffect(listState, state) {
        snapshotFlow { listState.canScrollBackward }.collect { if(!it) state.expand() }
    }
    val imeVisible = WindowInsets.isImeVisible
    LaunchedEffect(state, imeVisible) { state.holdIme(imeVisible) }
    return state
}

/** Attach only to the list pane, never to the adjacent editor on wide screens. */
fun Modifier.collapsingSearchScroll(state: CollapsingSearchState): Modifier = nestedScroll(state.connection)

/**
 * Toolbar entry shared by the document and share pages. The first tap opens and focuses the
 * field; a tap while it is shown closes it, hides the keyboard and clears the query so no
 * invisible filter remains. A field folded by scrolling is still "shown", so that tap reopens it.
 */
@Composable
fun rememberSearchToggle(state: CollapsingSearchState, clearQuery: () -> Unit): () -> Unit {
    val focusManager = LocalFocusManager.current
    val keyboardController = LocalSoftwareKeyboardController.current
    return {
        val closing = !state.collapsed
        if(closing) {
            focusManager.clearFocus(force=true)
            keyboardController?.hide()
        }
        state.toggle()
        if(closing) clearQuery()
    }
}

/**
 * Height-safe collapsing field. While folded it composes nothing: no zero-height wrapper with a
 * translated child that could still receive touches, and no per-frame animation.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CollapsingSearch(
    query: String,
    onQueryChange: (String) -> Unit,
    label: String,
    state: CollapsingSearchState,
    modifier: Modifier = Modifier
) {
    val focusRequester = remember { FocusRequester() }
    val focusManager = LocalFocusManager.current
    val keyboardController = LocalSoftwareKeyboardController.current
    var focused by remember { mutableStateOf(false) }
    SideEffect { state.holdOpen(focused) }
    LaunchedEffect(state.focusPending, state.collapsed) {
        if(state.focusPending && !state.collapsed) {
            state.consumeFocus()
            focusRequester.requestFocus()
        }
    }
    // Folded: emit no layout at all so the following list moves up by the full field height.
    if(state.collapsed) return
    // No animations, including on restore: reduced-motion settings need no special case.
    Box(modifier.fillMaxWidth().testTag("collapsing-search").clipToBounds().layout { measurable, constraints ->
        val placeable = measurable.measure(constraints.copy(minHeight=0))
        state.measure(placeable.height)
        val offset = state.offsetPx.roundToInt()
        layout(placeable.width, (placeable.height-offset).coerceAtLeast(0)) {
            placeable.placeRelative(0, -offset)
        }
    }) {
        Row(Modifier.fillMaxWidth().padding(bottom=8.dp), verticalAlignment=Alignment.CenterVertically) {
            OutlinedTextField(query, onQueryChange, label={ Text(label) }, singleLine=true,
                trailingIcon={
                    if(query.isNotEmpty()) {
                        IconButton(onClick={
                            onQueryChange("")
                            focusRequester.requestFocus()
                        }, modifier=Modifier.sizeIn(minWidth=48.dp, minHeight=48.dp)) {
                            Icon(Icons.Default.Clear, contentDescription="清除搜索内容")
                        }
                    }
                },
                modifier=Modifier.weight(1f)
                    .focusRequester(focusRequester).onFocusEvent {
                        focused = it.isFocused
                        state.holdOpen(it.isFocused)
                    })
            Spacer(Modifier.width(4.dp))
            TextButton(onClick={
                focused = false
                focusManager.clearFocus(force=true)
                keyboardController?.hide()
                state.close()
                onQueryChange("")
            }, modifier=Modifier.heightIn(min=48.dp).testTag("cancel-search")) {
                Text("取消", maxLines=1)
            }
        }
    }
}
