package app.text2kv.ui

import android.content.Intent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.text2kv.data.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

@Composable
fun ExportDialog(doc: Document,defaultExt: String,onDismiss: ()->Unit,onError: (String)->Unit) {
    val context=LocalContext.current; val scope=rememberCoroutineScope()
    var ext by remember {mutableStateOf(defaultExt)}
    val launcher=rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")) { uri -> if(uri!=null) scope.launch {try {check(doc.loaded) {"正文尚未缓存"}; withContext(Dispatchers.IO) {context.contentResolver.openOutputStream(uri,"wt")!!.bufferedWriter(Charsets.UTF_8).use {it.write(doc.content)}};onDismiss()} catch(e:Exception) {onError(e.message ?: "导出失败")}} }
    AlertDialog(onDismissRequest=onDismiss,title={Text("导出文档")},text={Column {
        OutlinedTextField(ext,{ext=it},label={Text("扩展名")}); Text("txt / md / json / csv / xml / html / js / css / yaml。正文按原样导出。")
    }},confirmButton={TextButton({if(ext.matches(Regex("[a-zA-Z0-9]{1,10}"))) launcher.launch(doc.name.replace(Regex("[/\\\\]"),"_")+"."+ext) else onError("扩展名无效")}) {Text("选择保存位置")}},dismissButton={TextButton({
        try {check(doc.loaded); val directory=File(context.cacheDir,"exports").apply {mkdirs()}; val file=File(directory,"document."+ext.takeIf {it.matches(Regex("[a-zA-Z0-9]{1,10}"))}.orEmpty().ifBlank {"txt"}); file.writeText(doc.content); val uri=FileProvider.getUriForFile(context,context.packageName+".files",file); context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).apply {type="application/octet-stream";putExtra(Intent.EXTRA_STREAM,uri);addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)},"分享文件"));onDismiss() } catch(_:Exception) {onError("文件分享失败，请先下载正文")}
    }) {Text("系统分享文件")}})
}
@Composable
fun HistoryDialog(repo: Repository,doc: Document,onDismiss: ()->Unit,onError: (String)->Unit) {
    val versions by remember(doc.id) {repo.store.history(doc.id)}.collectAsStateWithLifecycle(emptyList())
    var preview by remember {mutableStateOf<HistorySnapshot?>(null)}
    val scope=rememberCoroutineScope()
    AlertDialog(onDismissRequest=onDismiss,title={Text("历史版本 · ${doc.name}")},text={Column(Modifier.heightIn(max=500.dp)) {
        TextButton({scope.launch {try {repo.remoteHistory(doc)} catch(e:Exception) {onError(e.message ?: "历史加载失败，已有缓存仍可查看")}}}) {Text("在线获取历史（服务端可能不完整）")}
        LazyColumn(Modifier.weight(1f,false)) {
            items(versions,key={it.id}) { snap -> Column {
                TextButton({preview=if(preview?.id==snap.id) null else snap}) {Text("${snap.source} · ${date(snap.timestamp)}")}
                if(preview?.id==snap.id) { Text(snap.content,Modifier.heightIn(max=220.dp).verticalScroll(rememberScrollState())); TextButton({scope.launch {try {repo.load(doc.id);repo.edit(doc.id,snap.content);onDismiss()} catch(e:Exception) {onError(e.message ?: "恢复失败")}}}) {Text("恢复为本地新修订（同步时检查版本）")} }
            } }
            if(versions.isEmpty()) item {Text("暂无缓存快照；正文修改前会自动保留本地版本。")}
        }
    }},confirmButton={TextButton(onDismiss) {Text("关闭")}})
}
