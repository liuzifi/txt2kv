package app.text2kv.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

/** Splits comma-separated input (ASCII or full-width comma) into trimmed, distinct tags. */
internal fun parseTags(value: String): List<String> =
    value.split(',', '，').map { it.trim() }.filter { it.isNotBlank() }.distinct()

/** Tag editor with quick toggles for existing tags and a live preview of the parsed result. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TagEditDialog(
    current: List<String>,
    suggestions: List<String>,
    onDismiss: () -> Unit,
    onConfirm: (List<String>) -> Unit
) {
    var input by remember(current) { mutableStateOf(current.joinToString(", ")) }
    val parsed = remember(input) { parseTags(input) }
    fun update(tags: List<String>) { input = tags.joinToString(", ") }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("编辑标签") },
        text = {
            Column(
                Modifier.heightIn(max = 420.dp).verticalScroll(rememberScrollState()).imePadding(),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedTextField(
                    input,
                    { input = it },
                    label = { Text("标签") },
                    supportingText = {
                        Text(if (parsed.isEmpty()) "逗号分隔；留空保存将移除全部标签" else "已识别 ${parsed.size} 个标签，逗号或中文逗号分隔")
                    },
                    modifier = Modifier.fillMaxWidth()
                )
                if (parsed.isNotEmpty()) {
                    Text("预览", style = MaterialTheme.typography.labelLarge)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        parsed.forEach { tag ->
                            InputChip(
                                selected = true,
                                onClick = { update(parsed - tag) },
                                label = { Text("#$tag", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                                trailingIcon = { Icon(Icons.Default.Close, "移除 $tag", Modifier.size(16.dp)) }
                            )
                        }
                    }
                }
                if (suggestions.isNotEmpty()) {
                    Text("已有标签", style = MaterialTheme.typography.labelLarge)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        suggestions.forEach { tag ->
                            val selected = tag in parsed
                            FilterChip(
                                selected = selected,
                                onClick = { update(if (selected) parsed - tag else parsed + tag) },
                                label = { Text("#$tag", maxLines = 1, overflow = TextOverflow.Ellipsis) }
                            )
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = { onConfirm(parsed) }) { Text("确认") } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消") } }
    )
}
