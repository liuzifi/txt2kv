package app.text2kv.ui

import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Folder
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.activity.compose.BackHandler
import app.text2kv.data.Folder
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** A bounded full-screen destination picker shared by single and multi-document moves. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MoveDocumentsScreen(
    count: Int,
    folders: List<Folder>,
    onDismiss: () -> Unit,
    onCreate: suspend (String) -> String,
    onMove: suspend (String) -> Unit
) {
    val scope = rememberCoroutineScope()
    var destination by rememberSaveable { mutableStateOf("") }
    var creating by rememberSaveable { mutableStateOf(false) }
    var name by rememberSaveable { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    fun submit(action: suspend () -> Unit) {
        if(busy) return
        busy = true
        error = null
        scope.launch {
            try { action() }
            catch(e: CancellationException) { throw e }
            catch(e: Exception) { error = e.message ?: "操作失败，请重试" }
            finally { busy = false }
        }
    }
    BackHandler { if(!busy) onDismiss() }
    Box(Modifier.fillMaxSize()) {
        Surface(Modifier.fillMaxSize()) {
            Column(Modifier.fillMaxSize().navigationBarsPadding().imePadding()) {
                CompactTopBar(title={ Text("移动到") },navigationIcon={
                    IconButton(onClick=onDismiss,enabled=!busy) { Icon(Icons.AutoMirrored.Filled.ArrowBack,"返回") }
                },actions={
                    TextButton(onClick={ creating=true; error=null },enabled=!busy) {
                        Icon(Icons.Default.Add,null); Text("新建分类")
                    }
                })
                Text("已选择 $count 篇文档",Modifier.padding(horizontal=16.dp,vertical=8.dp))
                LazyColumn(Modifier.weight(1f).fillMaxWidth()) {
                    item(key="destination:ungrouped") {
                        ListItem(headlineContent={Text("未分组")},leadingContent={Icon(Icons.Default.Folder,null)},
                            trailingContent={RadioButton(destination.isEmpty(),null,enabled=!busy)},
                            modifier=Modifier.fillMaxWidth().selectable(selected=destination.isEmpty(),enabled=!busy,role=Role.RadioButton) {destination=""})
                    }
                    items(folders.filter { !it.deleted },key={"destination:${it.id}"}) { folder ->
                        ListItem(headlineContent={Text(folder.name)},leadingContent={Icon(Icons.Default.Folder,null)},
                            trailingContent={RadioButton(destination==folder.id,null,enabled=!busy)},
                            modifier=Modifier.fillMaxWidth().selectable(selected=destination==folder.id,enabled=!busy,role=Role.RadioButton) {destination=folder.id})
                    }
                }
                if(error!=null) Text(error!!,Modifier.padding(16.dp),color=MaterialTheme.colorScheme.error)
                Button(onClick={ submit {onMove(destination);onDismiss()} },enabled=!busy,
                    modifier=Modifier.fillMaxWidth().padding(16.dp)) {Text(if(busy) "正在处理…" else "移动到此处")}
            }
        }
        if(creating) AlertDialog(onDismissRequest={if(!busy) creating=false},title={Text("新建分类")},text={
            Column {
                OutlinedTextField(name,{name=it},label={Text("分类名称")},singleLine=true,enabled=!busy)
                if(error!=null) Text(error!!,color=MaterialTheme.colorScheme.error)
            }
        },confirmButton={TextButton(onClick={submit {destination=onCreate(name.trim());creating=false;name=""}},enabled=!busy && name.isNotBlank()) {Text("创建")}},
            dismissButton={TextButton(onClick={creating=false;error=null},enabled=!busy) {Text("取消")}})
    }
}
