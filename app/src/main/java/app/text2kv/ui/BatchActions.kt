package app.text2kv.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.DriveFileMove
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.text2kv.data.BatchAction

@Composable
fun BatchActionsBar(enabled: Boolean, busy: Boolean, onMove: () -> Unit, onAction: (String) -> Unit) {
    var more by remember { mutableStateOf(false) }
    Surface(color=MaterialTheme.colorScheme.surface,tonalElevation=0.dp) {
        Column(Modifier.navigationBarsPadding()) {
            if(busy) LinearProgressIndicator(Modifier.fillMaxWidth())
            Row(Modifier.fillMaxWidth().padding(horizontal=8.dp),horizontalArrangement=Arrangement.SpaceEvenly) {
                TextButton(onMove,enabled=enabled) { Icon(Icons.AutoMirrored.Filled.DriveFileMove,"批量移动到"); Text("移动") }
                TextButton({onAction("标签")},enabled=enabled) { Icon(Icons.Default.Label,null); Text("标签") }
                TextButton({onAction("删除")},enabled=enabled) { Icon(Icons.Default.Delete,null); Text("删除") }
                Box {
                    TextButton({more=true},enabled=enabled) { Icon(Icons.Default.MoreVert,null); Text("更多") }
                    DropdownMenu(more,{more=false}) {
                        listOf("置顶","取消置顶","导出所选 JSON").forEach { title ->
                            DropdownMenuItem(text={Text(title)},onClick={more=false;onAction(title)})
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun BatchActionDialog(kind: String, names: List<String>, busy: Boolean, onDismiss: () -> Unit, onConfirm: (BatchAction) -> Unit) {
    var tags by remember { mutableStateOf("") }
    var remove by remember { mutableStateOf(false) }
    val values=tags.split(',', '，').map {it.trim()}.filter {it.isNotBlank()}.distinct()
    AlertDialog(onDismissRequest={if(!busy) onDismiss()},title={Text(if(kind=="标签") "批量标签" else "$kind ${names.size} 篇文档")},text={
        Column(Modifier.heightIn(max=400.dp).verticalScroll(rememberScrollState()).imePadding()) {
            Text("已选 ${names.size} 篇："+names.take(5).joinToString("、")+(if(names.size>5) " 等" else ""))
            if(kind=="删除") Text("删除前安全加载正文并保留本地恢复副本；按现有策略排队同步。远端删除会注销相关分享。冲突或正在编辑的文档将保留并提示重试。")
            if(kind=="标签") {
                Row {
                    FilterChip(!remove,{remove=false},label={Text("添加标签")},enabled=!busy)
                    Spacer(Modifier.width(8.dp))
                    FilterChip(remove,{remove=true},label={Text("移除标签")},enabled=!busy)
                }
                OutlinedTextField(tags,{tags=it},label={Text("标签（逗号分隔）")},enabled=!busy)
                Text("仅添加或移除输入的标签，保留其他标签。")
            }
            if(busy) Text("正在处理，请稍候…")
        }
    },confirmButton={TextButton(onClick={onConfirm(when(kind) {
        "删除" -> BatchAction.Delete
        "标签" -> BatchAction.Tags(values,remove)
        else -> BatchAction.Pin(kind=="置顶")
    })},enabled=!busy && (kind!="标签" || values.isNotEmpty())) {Text("确认")}},dismissButton={TextButton(onDismiss,enabled=!busy) {Text("取消")}})
}
