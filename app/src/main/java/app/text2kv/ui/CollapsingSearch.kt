package app.text2kv.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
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
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import kotlin.math.roundToInt

/** UI-only state: scrolling never recreates the field or changes its query/list state. */
@Stable
class CollapsingSearchState internal constructor(private val listState: LazyListState) {
    var offsetPx by mutableFloatStateOf(0f)
        private set
    var heightPx by mutableFloatStateOf(0f)
        private set
    private var heldOpen by mutableStateOf(false)
    val collapsed: Boolean get() = heightPx > 0f && offsetPx >= heightPx

    internal fun measure(height: Int) {
        heightPx = height.toFloat()
        offsetPx = offsetPx.coerceIn(0f, heightPx)
    }
    internal fun holdOpen(value: Boolean) {
        heldOpen = value
        if(value) expand()
    }
    fun expand() { offsetPx = 0f }

    // Observe, rather than consume, drag deltas: the LazyColumn keeps its own scroll position.
    val connection = object : NestedScrollConnection {
        override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
            if(source == NestedScrollSource.UserInput) {
                if(heldOpen || (!listState.canScrollBackward && available.y > 0f)) expand()
                else offsetPx = (offsetPx - available.y).coerceIn(0f, heightPx)
            }
            return Offset.Zero
        }
        override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
            if(!listState.canScrollBackward) expand()
            return Offset.Zero
        }
    }
}

@Composable
fun rememberCollapsingSearchState(listState: LazyListState): CollapsingSearchState {
    val state = remember(listState) { CollapsingSearchState(listState) }
    LaunchedEffect(listState, state) {
        snapshotFlow { listState.canScrollBackward }.collect { if(!it) state.expand() }
    }
    return state
}

/** Attach only to the list pane, never to the adjacent editor on wide screens. */
fun Modifier.collapsingSearchScroll(state: CollapsingSearchState): Modifier = nestedScroll(state.connection)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CollapsingSearch(
    query: String,
    onQueryChange: (String) -> Unit,
    label: String,
    state: CollapsingSearchState,
    modifier: Modifier = Modifier
) {
    var focused by remember { mutableStateOf(false) }
    val imeVisible = WindowInsets.isImeVisible
    val focusRequester = remember { FocusRequester() }
    val currentImeVisible by rememberUpdatedState(imeVisible)
    SideEffect { state.holdOpen(focused || imeVisible) }
    // No animations, including on restore: reduced-motion settings need no special case.
    Box(modifier.fillMaxWidth().heightIn(min=48.dp), contentAlignment=Alignment.TopEnd) {
        Box(Modifier.fillMaxWidth().clipToBounds().layout { measurable, constraints ->
            val placeable = measurable.measure(constraints.copy(minHeight=0))
            state.measure(placeable.height)
            val offset = state.offsetPx.roundToInt()
            layout(placeable.width, (placeable.height-offset).coerceAtLeast(0)) {
                placeable.placeRelative(0, -offset)
            }
        }.then(if(state.collapsed) Modifier.clearAndSetSemantics { } else Modifier)) {
            OutlinedTextField(query, onQueryChange, label={ Text(label) }, singleLine=true,
                modifier=Modifier.fillMaxWidth().padding(bottom=8.dp)
                    .focusRequester(focusRequester).onFocusEvent {
                        focused=it.isFocused
                        state.holdOpen(it.isFocused || currentImeVisible)
                    })
        }
        if(state.collapsed) IconButton(
            onClick={ state.expand(); focusRequester.requestFocus() },
            modifier=Modifier.size(48.dp)
        ) { Icon(Icons.Default.Search, "展开搜索") }
    }
}
