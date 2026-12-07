package app.text2kv.ui

import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.ui.Alignment
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.DriveFileMove
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.SpanStyle
import app.text2kv.editor.SearchText
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.text2kv.data.*
import app.text2kv.network.*
import com.google.zxing.BarcodeFormat
import com.google.zxing.MultiFormatWriter
import kotlinx.coroutines.launch
import org.json.JSONArray
import app.text2kv.SyncWorker

@OptIn(ExperimentalMaterial3Api::class, ExperimentalFoundationApi::class)
@Composable
fun AppScreen(repo: Repository,settings: Settings,dark: Boolean) {
    val scope=rememberCoroutineScope(); val context=LocalContext.current
    val snack=remember { SnackbarHostState() }
    fun task(action: suspend () -> Unit) { scope.launch { try { action() } catch(e: kotlinx.coroutines.CancellationException) { throw e } catch(e: Exception) { snack.showSnackbar(e.message ?: "操作失败；本地内容已保留") } } }
    val storedDocs by remember(settings.account) { repo.store.observeDocs(settings.account) }.collectAsStateWithLifecycle(emptyList())
    val docs=remember(storedDocs) {storedDocs.map {it.copy(initials=Repository.initials(it.name)+" "+Repository.initials(it.summary))}}
    val wide=androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp>=1000
    val folders by remember(settings.account) { repo.store.observeFolders(settings.account) }.collectAsStateWithLifecycle(emptyList())
    val operations by remember(settings.account) { repo.store.observeOperations(settings.account) }.collectAsStateWithLifecycle(emptyList())
    val conflicts by remember(settings.account) { repo.store.observeConflicts(settings.account) }.collectAsStateWithLifecycle(emptyList())
    val run by remember(settings.account) { repo.store.run(settings.account) }.collectAsStateWithLifecycle(null)
    val timing by repo.preferences.syncTiming.collectAsStateWithLifecycle(SyncTiming())
    var tab by rememberSaveable { mutableIntStateOf(0) }; var selected by rememberSaveable(settings.account) { mutableStateOf<String?>(null) }
    var query by rememberSaveable { mutableStateOf("") }; var folderFilter by rememberSaveable { mutableStateOf<String?>(null) }
    val documentListState=rememberLazyListState()
    val searchState=rememberCollapsingSearchState(documentListState)
    val documentFilter=query.trim().lowercase(java.util.Locale.ROOT).split(Regex("\\s+")).filter {it.isNotBlank()}.toSet()
    var previousDocumentFilter by remember {mutableStateOf(documentFilter to folderFilter)}
    LaunchedEffect(documentFilter,folderFilter) {
        val filter=documentFilter to folderFilter
        if(filter!=previousDocumentFilter) {documentListState.scrollToItem(0);searchState.expand();previousDocumentFilter=filter}
    }
    var selection by rememberSaveable(settings.account) { mutableStateOf(listOf<String>()) }
    var moveTargets by rememberSaveable(settings.account) { mutableStateOf(listOf<String>()) }
    fun toggleSelection(id: String) { selection=if(id in selection) selection-id else selection+id }
    LaunchedEffect(storedDocs) { selection=selection.filter {id->storedDocs.any {it.id==id && !it.deleted}} }
    var menuDoc by remember { mutableStateOf<Document?>(null) }; var dialog by remember { mutableStateOf("") }
    var input by remember { mutableStateOf("") }; var input2 by remember { mutableStateOf("") }
    var targetFolder by remember { mutableStateOf<Folder?>(null) }; var targetTag by remember { mutableStateOf("") }
    var syncOpen by remember { mutableStateOf(false) }; var conflict by remember { mutableStateOf<SyncConflict?>(null) }
    var merge by remember { mutableStateOf("") }; var qr by remember { mutableStateOf<String?>(null) }
    fun prompt(type: String,value: String="") { dialog=type; input=value; input2="" }
    fun notify(value: String) { task { snack.showSnackbar(value) } }
    fun shareText(value: String) { context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).apply { type="text/plain"; putExtra(Intent.EXTRA_TEXT,value) },"分享")) }
    if(moveTargets.isNotEmpty()) {
        val ids=moveTargets.toSet()
        val account=settings.account
        MoveDocumentsScreen(ids.size,folders,onDismiss={moveTargets=emptyList()},
            onCreate={name->check(repo.settings().account==account) {"账户已切换，请重新选择"};repo.createFolder(name)},
            onMove={destination->
                val changed=repo.moveDocuments(account,ids,destination)
                selection=selection.filterNot {it in ids}
                notify("已移动 $changed 篇文档；已在本地排队同步")
            })
        return
    }
    Scaffold(snackbarHost={ SnackbarHost(snack) },topBar={
        if(selected==null && !(wide && tab==0)) TopAppBar(title={ Text("TEXT2KV") },actions={
            if(tab==0) IconButton({ searchState.expandAndFocus() }) { Icon(Icons.Default.Search,"搜索文档") }
            IconButton(onClick={ syncOpen=true }) { Icon(if(conflicts.isNotEmpty()) Icons.Default.WarningAmber else Icons.Default.Sync,"同步中心：${operations.size} 项待处理，${conflicts.size} 个冲突",tint=if(conflicts.isNotEmpty()) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant) }
        })
    },bottomBar={ if(selected==null || wide) NavigationBar {
        listOf("文档" to Icons.Default.Description,"分类" to Icons.Default.Folder,"分享" to Icons.Default.Share,"设置" to Icons.Default.Settings).forEachIndexed { i,(name,icon) -> NavigationBarItem(selected=tab==i,onClick={selected=null;tab=i},icon={Icon(icon,name)},label={Text(name)}) }
    } },floatingActionButton={ if(selected==null && tab==0) FloatingActionButton(onClick={ if(settings.naming=="auto") task { selected=repo.create("文档-"+java.util.UUID.randomUUID().toString().take(8),folder=folderFilter?.takeUnless { it=="none" } ?: "") } else prompt("新建文档") }) { Icon(Icons.Default.Add,"新建文档") } }) { padding ->
        Box(Modifier.padding(padding).fillMaxSize()) {
            if(selected!=null && !(wide && tab==0)) {
                val doc=docs.find { it.id==selected }
                if(doc!=null) key(doc.id) {EditorScreen(repo,doc,settings,dark,onBack={selected=null},onMore={menuDoc=doc},onError={notify(it)},onSync={syncOpen=true})} else Text("正在加载文档…")
            } else when(tab) {
                0 -> Row(Modifier.fillMaxSize()) {
                    Column((if(wide) Modifier.width(360.dp).fillMaxHeight() else Modifier.fillMaxSize()).collapsingSearchScroll(searchState)) {
                    if(wide) TopAppBar(title={Text("文档")},actions={
                        IconButton({searchState.expandAndFocus()}) {Icon(Icons.Default.Search,"搜索文档")}
                        IconButton({syncOpen=true}) {Icon(Icons.Default.Sync,"同步中心")}
                    })
                    CollapsingSearch(query,{query=it},"搜索标题、正文、拼音首字母；tag:标签",searchState,Modifier.padding(horizontal=16.dp))
                    Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal=12.dp)) {
                        FilterChip(folderFilter==null,{folderFilter=null},label={Text("全部")})
                        Spacer(Modifier.width(8.dp)); FilterChip(folderFilter=="none",{folderFilter="none"},label={Text("未分组")})
                        folders.filter { !it.deleted }.forEach { f -> Spacer(Modifier.width(8.dp)); FilterChip(folderFilter==f.id,{folderFilter=f.id},label={Text(f.name)}) }
                    }
                    if(query.isBlank() && settings.recent.isNotBlank()) Row(Modifier.horizontalScroll(rememberScrollState())) { settings.recent.split('\n').filter { it.isNotBlank() }.forEach { recent -> TextButton({query=recent}) {Text(recent)} }; TextButton({task { repo.preferences.save(settings.copy(recent="")) }}) {Text("清空最近搜索")} }
                    val visible=docs.filter { d -> !d.deleted && (folderFilter==null || if(folderFilter=="none") d.folder.isEmpty() else d.folder==folderFilter) && matches(d,query) }
                    Row(Modifier.fillMaxWidth().padding(horizontal=16.dp),verticalAlignment=Alignment.CenterVertically) {
                        Text(if(selection.isEmpty()) "${visible.size} 篇" else "已选 ${selection.size} 篇",Modifier.weight(1f),style=MaterialTheme.typography.labelMedium)
                        if(selection.isEmpty()) TextButton({visible.firstOrNull()?.let {selection=listOf(it.id)}} ,enabled=visible.isNotEmpty()) {Text("多选")}
                        else {
                            IconButton({selection=visible.map {it.id}}) {Icon(Icons.Default.SelectAll,"全选当前结果")}
                            IconButton({moveTargets=selection.toList()}) {Icon(Icons.AutoMirrored.Filled.DriveFileMove,"批量移动到")}
                            IconButton({selection=emptyList()}) {Icon(Icons.Default.Close,"取消多选")}
                        }
                        IconButton({syncOpen=true}) {Icon(if(conflicts.isNotEmpty()) Icons.Default.WarningAmber else if(operations.isNotEmpty()) Icons.Default.CloudUpload else Icons.Default.CloudDone,
                            "打开同步中心：${operations.size} 项待同步，${conflicts.size} 个冲突。"+(run?.status ?: "离线草稿可用；在设置连接服务器"),
                            tint=if(conflicts.isNotEmpty()) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant)}
                    }
                    LazyColumn(Modifier.weight(1f),state=documentListState,contentPadding=PaddingValues(start=16.dp,end=16.dp,bottom=88.dp),verticalArrangement=Arrangement.spacedBy(8.dp)) {
                        if(visible.isEmpty()) item { Text("没有匹配文档。可离线新建，连接后同步。",Modifier.padding(24.dp)) }
                        items(visible,key={"document:${it.id}"}) { d -> Card(Modifier.fillMaxWidth().combinedClickable(onClick={if(selection.isNotEmpty()) toggleSelection(d.id) else {selected=d.id; if(query.isNotBlank()) task { repo.preferences.save(settings.copy(recent=(listOf(query)+settings.recent.split('\n')).filter { it.isNotBlank() }.distinct().take(10).joinToString("\n"))) }; task {repo.load(d.id)}}},onLongClick={toggleSelection(d.id)})) {
                            Row(Modifier.padding(12.dp)) {
                                if(selection.isNotEmpty()) Checkbox(d.id in selection,{toggleSelection(d.id)})
                                Column(Modifier.weight(1f)) {
                                Text(searchHighlight((if(d.pinned) "★ " else "")+d.name,query),fontWeight=FontWeight.SemiBold)
                                Text(searchHighlight(d.summary.ifBlank { "空文档" },query),maxLines=2,style=MaterialTheme.typography.bodyMedium)
                                Text(searchHighlight(JSONArray(d.tags).strings().joinToString(" ") { "#$it" },query),style=MaterialTheme.typography.labelMedium,color=MaterialTheme.colorScheme.primary)
                                if(query.isNotBlank() && d.loaded && SearchText.ranges(d.summary,query).isEmpty()) {
                                    val excerpt=SearchText.excerpt(d.content,query)
                                    if(excerpt.isNotEmpty()) Text(searchHighlight(excerpt,query),maxLines=3,style=MaterialTheme.typography.bodySmall)
                                }
                            }
                                IconButton({syncOpen=true}) {Icon(
                                    if(d.conflict || conflicts.any {it.docId==d.id}) Icons.Default.WarningAmber else if(!d.loaded) Icons.Default.CloudDownload else if(d.revision==d.syncedRevision) Icons.Default.CloudDone else Icons.Default.CloudUpload,
                                    "${d.name}："+(if(d.conflict || conflicts.any {it.docId==d.id}) "需要处理冲突" else if(!d.loaded) "仅目录，正文未缓存" else if(d.revision==d.syncedRevision) "已同步 · "+date(d.updatedAt) else "本地已保存 · 待同步")+"；打开同步中心",
                                    tint=if(d.conflict || conflicts.any {it.docId==d.id}) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier=Modifier.size(18.dp))}
                                IconButton({menuDoc=d}) {Icon(Icons.Default.MoreVert,"${d.name} 的操作")} }
                        } }
                    }
                    }
                    if(wide) {
                        VerticalDivider()
                        Box(Modifier.weight(1f).fillMaxHeight()) {
                            val doc=docs.find {it.id==selected}
                            if(doc!=null) key(doc.id) {EditorScreen(repo,doc,settings,dark,onBack={selected=null},onMore={menuDoc=doc},onError={notify(it)},onSync={syncOpen=true})}
                            else Text("选择左侧文档阅读或编辑",Modifier.padding(24.dp))
                        }
                    }
                }
                1 -> LazyColumn(contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)) {
                    item { Text("文件夹",style=MaterialTheme.typography.titleLarge); TextButton({prompt("新建文件夹")}) {Text("新建文件夹")} }
                    items(folders.filter { !it.deleted },key={it.id}) { f -> Card { Column(Modifier.padding(12.dp)) {
                        Text("${f.name} · ${docs.count { it.folder==f.id && !it.deleted }} 篇")
                        Row(Modifier.horizontalScroll(rememberScrollState())) {
                            TextButton({folderFilter=f.id; tab=0}) {Text("打开")}
                            TextButton({targetFolder=f; prompt("重命名文件夹",f.name)}) {Text("改名")}
                            TextButton({task {repo.offline(f.id) {i,n-> notify("缓存 $i/$n")}; notify("离线包已缓存")}}) {Text("离线包")}
                            TextButton({targetFolder=f; prompt("删除文件夹")}) {Text("删除")}
                        }
                    } } }
                    item { Text("标签 · 点击筛选，改名可合并",style=MaterialTheme.typography.titleLarge) }
                    val tags=docs.filter { !it.deleted }.flatMap { JSONArray(it.tags).strings() }.groupingBy {it}.eachCount().toSortedMap()
                    items(tags.entries.toList(),key={it.key}) { (tag,count) -> Row(Modifier.fillMaxWidth()) {
                        TextButton({query="tag:$tag"; tab=0},Modifier.weight(1f)) {Text("#$tag · $count")}
                        TextButton({targetTag=tag; prompt("重命名或合并标签",tag)}) {Text("改名/合并")}
                        TextButton({targetTag=tag; prompt("删除标签")}) {Text("删除")}
                    } }
                }
                2 -> SharesScreen(repo,settings,onError={notify(it)},onQr={qr=it},onShare={shareText(it)},onOpen={key-> docs.find {it.remoteKey==key}?.let {selected=it.id}})
                3 -> SettingsScreen(repo,settings,onError={notify(it)},onStatus={notify(it)},onSync={syncOpen=true})
            }
        }
    }
    BackHandler(selected!=null) { selected=null }
    BackHandler(selection.isNotEmpty() && moveTargets.isEmpty()) {selection=emptyList()}
    menuDoc?.takeIf { dialog.isEmpty() }?.let { d -> ModalBottomSheet(onDismissRequest={menuDoc=null}) {
        LazyColumn(Modifier.navigationBarsPadding()) {
            item { Column(Modifier.padding(16.dp)) {Text(d.name,style=MaterialTheme.typography.titleLarge,maxLines=3);Text(if(d.conflict) "存在冲突" else if(d.revision!=d.syncedRevision) "本地已保存 · 待同步" else "远端已同步",style=MaterialTheme.typography.labelMedium)} }
            val actions=listOf("重命名",if(d.pinned) "取消置顶" else "置顶","编辑标签","移动到","分享链接","历史版本","导出文档","系统分享正文","原文直链","删除文档")
            items(actions) { action ->
                if(action in listOf("分享链接","删除文档")) HorizontalDivider()
                val icon=when(action) {"重命名"->Icons.Default.Edit;"置顶","取消置顶"->Icons.Default.PushPin;"编辑标签"->Icons.Default.Label;"移动到"->Icons.Default.Folder;"分享链接","系统分享正文"->Icons.Default.Share;"历史版本"->Icons.Default.History;"导出文档"->Icons.Default.Download;"原文直链"->Icons.Default.Link;else->Icons.Default.Delete}
                ListItem(headlineContent={Text(action,color=if(action=="删除文档") MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface)},leadingContent={Icon(icon,null,tint=if(action=="删除文档") MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant)},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).clickable {
                when(action) {
                    "重命名" -> prompt(action,d.name)
                    "置顶","取消置顶" -> {task {repo.mutate(d.id) {it.copy(pinned=!it.pinned)}}; menuDoc=null}
                    "编辑标签" -> prompt(action,JSONArray(d.tags).strings().joinToString(","))
                    "移动到" -> {moveTargets=listOf(d.id);menuDoc=null}
                    "分享链接" -> prompt(action,"0")
                    "历史版本" -> dialog=action
                    "导出文档" -> dialog=action
                    "系统分享正文" -> {if(d.loaded) shareText(d.content) else notify("正文未缓存"); menuDoc=null}
                    "原文直链" -> {task {shareText(repo.api().rawUrl(d.remoteKey ?: d.name,settings.extension))}; menuDoc=null}
                    "删除文档" -> prompt(action)
                }
            }) }
        }
    } }
    if(dialog=="重命名" && menuDoc!=null) RenameDocumentDialog(menuDoc!!.name,onDismiss={dialog="";menuDoc=null},onRename={name->repo.mutate(menuDoc!!.id) {it.copy(name=name)}})
    if(dialog.isNotEmpty() && dialog !in listOf("历史版本","导出文档","重命名")) AlertDialog(onDismissRequest={dialog=""},title={Text(dialog)},text={
        Column(Modifier.heightIn(max=480.dp).verticalScroll(rememberScrollState()).imePadding()) {
            when(dialog) {
                "删除文档" -> Text("确认删除？本地保留恢复副本；远端删除会注销相关分享。")
                "删除文件夹" -> Text("确认删除文件夹？文档移回未分组。")
                "删除标签" -> Text("从所有缓存文档移除此标签；各项独立排队同步。")
                else -> { OutlinedTextField(input,{input=it},label={Text(if(dialog=="分享链接") "有效天数，0 为永久" else "名称或内容")}); if(dialog=="分享链接") { Row { Checkbox(input2=="force",{input2=if(it) "force" else ""}); Text("强制换链接（旧链接立即失效）") } }; if(dialog=="编辑标签") Text("逗号分隔。建议："+docs.flatMap {JSONArray(it.tags).strings()}.distinct().joinToString(", ")) }
            }
        }
    },confirmButton={ TextButton({ val type=dialog; val value=input; val force=input2=="force"; val doc=menuDoc; dialog=""; menuDoc=null
        task { when(type) {
            "新建文档" -> selected=repo.create(value,folder=folderFilter?.takeUnless {it=="none"} ?: "")
            "新建文件夹" -> repo.createFolder(value)
            "重命名文件夹" -> repo.changeFolder(targetFolder!!,value)
            "删除文件夹" -> repo.changeFolder(targetFolder!!,delete=true)
            "重命名" -> {Repository.validateName(value); repo.mutate(doc!!.id) {it.copy(name=value.trim())}}
            "编辑标签" -> repo.mutate(doc!!.id) {it.copy(tags=JSONArray(value.split(',', '，').map {t->t.trim()}.filter {t->t.isNotBlank()}.distinct()).toString())}
            "删除文档" -> repo.mutate(doc!!.id) {it.copy(deleted=true)}
            "分享链接" -> {val days=value.toIntOrNull() ?: error("天数无效"); require(days in 0..3650); shareText(repo.share(doc!!,days,force))}
            "重命名或合并标签","删除标签" -> {val failures=repo.renameTag(targetTag,if(type=="删除标签") null else value) {i,n-> notify("标签处理 $i/$n")}; notify("标签已在本地排队；失败 ${failures.size} 项"+failures.joinToString())}
        } }
    }) {Text("确认")} },dismissButton={TextButton({dialog=""}) {Text("取消")}})
    if(dialog=="历史版本" && menuDoc!=null) HistoryDialog(repo,menuDoc!!,onDismiss={dialog="";menuDoc=null},onError={notify(it)})
    if(dialog=="导出文档" && menuDoc!=null) ExportDialog(menuDoc!!,settings.extension,onDismiss={dialog="";menuDoc=null},onError={notify(it)})
    if(syncOpen && conflict==null) SyncCenter(settings,timing,run?.status,docs,folders,operations,conflicts,
        onDismiss={syncOpen=false},onSync={uploadOnly->SyncWorker.manual(context,settings,uploadOnly)},
        onReconcile={op->task {val remotes=repo.api().folders(); val candidates=remotes.filter {it.getString("name")==folders.find {f->f.id==op.target}?.name}; check(candidates.size==1) {"远端同名文件夹不唯一，请先在服务端核对"}; repo.reconcileFolder(op.target,candidates.single().getString("id"))}},
        onConflict={c->conflict=c; merge=docs.find {it.id==c.docId}?.content ?: c.local},
        onRestore={d->task {repo.mutate(d.id) {it.copy(deleted=false)}}})
    conflict?.let { c -> AlertDialog(onDismissRequest={conflict=null},title={Text("冲突保留 · ${c.reason}")},text={Column(Modifier.heightIn(max=480.dp).verticalScroll(rememberScrollState())) {
        Text("基线\n${c.base}"); HorizontalDivider(); Text("远端\n${c.remote}"); HorizontalDivider(); OutlinedTextField(merge,{merge=it},label={Text("本地 / 人工合并")})
    }},confirmButton={TextButton({task {repo.resolve(c.docId,merge,false)};conflict=null}) {Text("提交合并修订")}},dismissButton={Row {TextButton({task {repo.resolve(c.docId,c.remote,true)};conflict=null}) {Text("保留两份")}; TextButton({task {repo.resolve(c.docId,c.remote,false)};conflict=null}) {Text("选远端")}}}) }
    qr?.let { value -> val bitmap=remember(value) { val bits=MultiFormatWriter().encode(value,BarcodeFormat.QR_CODE,640,640); Bitmap.createBitmap(640,640,Bitmap.Config.ARGB_8888).apply { for(y in 0 until 640) for(x in 0 until 640) setPixel(x,y,if(bits[x,y]) android.graphics.Color.BLACK else android.graphics.Color.WHITE) } }
        AlertDialog(onDismissRequest={qr=null},title={Text("本地二维码")},text={Column {Image(bitmap.asImageBitmap(),"分享链接二维码",Modifier.fillMaxWidth().aspectRatio(1f));Text(value)}},confirmButton={TextButton({shareText(value)}) {Text("分享链接")}},dismissButton={TextButton({qr=null}) {Text("关闭")}})
    }
}
@Composable
private fun searchHighlight(text: String,query: String): androidx.compose.ui.text.AnnotatedString {
    val style=SpanStyle(background=MaterialTheme.colorScheme.tertiaryContainer,color=MaterialTheme.colorScheme.onTertiaryContainer,fontWeight=FontWeight.Bold)
    return remember(text,query,style) {buildAnnotatedString {append(text);SearchText.ranges(text,query).forEach {addStyle(style,it.first,it.last+1)}}}
}
fun date(timestamp: Long): String = java.time.Instant.ofEpochMilli(timestamp).atZone(java.time.ZoneId.systemDefault()).format(java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm"))
fun matches(d: Document,query: String): Boolean {
    val parts=query.trim().split(Regex("\\s+")).filter {it.isNotEmpty()}
    val tags=JSONArray(d.tags).strings()
    return parts.all { q -> if(q.startsWith("tag:",true)) tags.any {it.equals(q.substring(4),true)} else listOf(d.name,d.summary,d.initials,if(d.loaded) d.content else "",tags.joinToString(" ")).any {it.contains(q,true)} }
}
