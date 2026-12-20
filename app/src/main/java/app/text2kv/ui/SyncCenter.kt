package app.text2kv.ui

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import app.text2kv.data.*

/** The list has one bounded viewport; every section owns its key namespace. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SyncCenter(
    settings: Settings, timing: SyncTiming, status: String?, docs: List<Document>,
    folders: List<Folder>, operations: List<PendingOperation>, conflicts: List<SyncConflict>,
    onDismiss: () -> Unit, onSync: (Boolean) -> Unit, onReconcile: (PendingOperation) -> Unit,
    onConflict: (SyncConflict) -> Unit, onRestore: (Document) -> Unit
) {
    Dialog(onDismissRequest=onDismiss, properties=DialogProperties(usePlatformDefaultWidth=false)) {
        Surface(Modifier.fillMaxSize()) {
            Column(Modifier.fillMaxSize().navigationBarsPadding()) {
                CompactTopBar(title={Text("同步中心")}, navigationIcon={IconButton(onDismiss) {Icon(Icons.AutoMirrored.Filled.ArrowBack,"返回")}},actions={})
                LazyColumn(Modifier.fillMaxWidth().weight(1f), contentPadding=PaddingValues(16.dp), verticalArrangement=Arrangement.spacedBy(8.dp)) {
                    item(key="header:status") {
                        Column {
                            Text(status ?: "尚未同步")
                            Text("上次尝试：" + if(timing.lastAttempt==0L) "尚无" else date(timing.lastAttempt))
                            Text("上次成功：" + if(timing.lastSuccess==0L) "尚无" else date(timing.lastSuccess))
                            val nextTime=if(timing.nextAt>0L) timing.nextAt else SyncPolicy.next(settings.syncMinutes,timing.lastAttempt,timing.blockedUntil,System.currentTimeMillis())
                            Text(if(timing.authRequired) "认证已过期，请在设置重新登录" else if(settings.syncMinutes==0) "仅手动同步；本地草稿仍自动保存" else "下次最早："+date(nextTime)+"（系统可能延后）")
                            Row(Modifier.horizontalScroll(rememberScrollState())) {
                                Button({onSync(false)},enabled=settings.server.isNotBlank() && !timing.authRequired) {Text("立即同步")}
                                Spacer(Modifier.width(8.dp))
                                OutlinedButton({onSync(true)},enabled=settings.server.isNotBlank() && operations.isNotEmpty() && !timing.authRequired) {Text("仅上传待处理")}
                            }
                            Text("同一时刻仅保留一个手动任务；网络限制同样适用。仅上传仍需读取目录及目标版本以避免覆盖。",style=MaterialTheme.typography.bodySmall)
                            HorizontalDivider()
                            Text("待处理 / 失败 · ${operations.size} 项",style=MaterialTheme.typography.titleMedium)
                            if(operations.isEmpty()) Text("没有待处理操作",style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant,modifier=Modifier.padding(vertical=4.dp))
                        }
                    }
                    items(operations,key={"operation:${it.id}"}) { op ->
                        val target=docs.find {it.id==op.target}?.name ?: folders.find {it.id==op.target}?.name ?: op.target
                        val kindLabel=when(op.kind) {"folder"->"文件夹";"document"->"文档";else->op.kind}
                        Column(Modifier.padding(vertical=8.dp),verticalArrangement=Arrangement.spacedBy(2.dp)) {
                            Text("$target · $kindLabel · 尝试 ${op.attempts}",style=MaterialTheme.typography.bodyMedium)
                            if(op.error.isNotBlank()) Text(op.error,style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.error)
                            if(op.kind=="folder" && op.uncertain) TextButton({onReconcile(op)},Modifier.heightIn(min=48.dp)) {Text("核对并映射唯一同名远端文件夹")}
                        }
                    }
                    item(key="header:conflicts") {
                        Column {HorizontalDivider(); Text("冲突 · ${conflicts.size} 项",style=MaterialTheme.typography.titleMedium)}
                    }
                    if(conflicts.isEmpty()) item(key="conflicts:empty") {
                        Text("没有待同步冲突",style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant,modifier=Modifier.padding(vertical=4.dp))
                    }
                    items(conflicts,key={"conflict:${it.docId}"}) { c ->
                        TextButton({onConflict(c)},Modifier.heightIn(min=48.dp)) {Text("处理冲突："+(docs.find {it.id==c.docId}?.name ?: "文档已不在本地目录"))}
                    }
                    val deletedDocs=docs.filter {it.deleted}
                    item(key="header:deleted") { Text("删除恢复副本 · ${deletedDocs.size} 项",style=MaterialTheme.typography.titleMedium) }
                    if(deletedDocs.isEmpty()) item(key="deleted:empty") {
                        Text("没有删除恢复副本",style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant,modifier=Modifier.padding(vertical=4.dp))
                    }
                    items(deletedDocs,key={"deleted:${it.id}"}) { d ->
                        TextButton({onRestore(d)},Modifier.heightIn(min=48.dp)) {Text("恢复删除副本：${d.name}")}
                    }
                }
            }
        }
    }
}
