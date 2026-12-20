package app.text2kv.ui

import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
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
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.style.TextOverflow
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
    key(settings.account) { AccountAppScreen(repo,settings,dark) }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalFoundationApi::class)
@Composable
private fun AccountAppScreen(repo: Repository,settings: Settings,dark: Boolean) {
    val scope=rememberCoroutineScope(); val context=LocalContext.current
    val snack=remember { SnackbarHostState() }
    val focusManager=LocalFocusManager.current
    val keyboard=LocalSoftwareKeyboardController.current
    fun releaseInput() { focusManager.clearFocus(); keyboard?.hide() }
    var creating by remember { mutableStateOf(false) }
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
    var selectionMode by rememberSaveable { mutableStateOf(false) }
    var batchBusy by remember { mutableStateOf(false) }
    val toggleSearch=rememberSearchToggle(searchState) { if(!batchBusy) query="" }
    var batchDialog by remember { mutableStateOf("") }
    var batchTargets by remember { mutableStateOf(listOf<String>()) }
    var batchError by remember { mutableStateOf("") }
    var selection by rememberSaveable(settings.account) { mutableStateOf(listOf<String>()) }
    var previousDocumentFilter by remember {mutableStateOf(query to folderFilter)}
    LaunchedEffect(query,folderFilter) {
        val filter=query to folderFilter
        if(filter!=previousDocumentFilter) {
            val hadSelection=selection.isNotEmpty()
            selection=emptyList(); batchDialog=""; batchTargets=emptyList()
            documentListState.scrollToItem(0);searchState.expand();previousDocumentFilter=filter
            if(selectionMode && hadSelection) snack.showSnackbar("搜索或分类已改变，已清空选择")
        }
    }
    var moveTargets by rememberSaveable(settings.account) { mutableStateOf(listOf<String>()) }
    fun toggleSelection(id: String) { if(!batchBusy) {selectionMode=true; selection=if(id in selection) selection-id else selection+id} }
    LaunchedEffect(storedDocs) { selection=selection.filter {id->storedDocs.any {it.id==id && !it.deleted}} }
    var menuDoc by remember { mutableStateOf<Document?>(null) }; var dialog by remember { mutableStateOf("") }
    var input by remember { mutableStateOf("") }; var input2 by remember { mutableStateOf("") }
    var targetFolder by remember { mutableStateOf<Folder?>(null) }; var targetTag by remember { mutableStateOf("") }
    var syncOpen by remember { mutableStateOf(false) }; var conflict by remember { mutableStateOf<SyncConflict?>(null) }
    var merge by remember { mutableStateOf("") }; var qr by remember { mutableStateOf<String?>(null) }
    fun prompt(type: String,value: String="") { releaseInput(); dialog=type; input=value; input2="" }
    fun dismissDialog() { releaseInput(); dialog=""; menuDoc=null }
    fun notify(value: String) { task { snack.showSnackbar(value) } }
    fun shareText(value: String) { context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).apply { type="text/plain"; putExtra(Intent.EXTRA_TEXT,value) },"分享")) }
    var exportTargets by rememberSaveable { mutableStateOf(listOf<String>()) }
    LaunchedEffect(exportTargets) { if(exportTargets.isNotEmpty()) batchBusy=true }
    val exportLauncher=rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        val ids=exportTargets.toSet(); val account=settings.account
        exportTargets=emptyList()
        if(uri==null || ids.isEmpty()) batchBusy=false
        else scope.launch {
            try {
                val content=repo.exportDocuments(account,ids)
                check(repo.settings().account==account) {"账户已切换，本次未导出"}
                withContext(Dispatchers.IO) {
                    val stream=context.contentResolver.openOutputStream(uri,"wt") ?: error("无法打开目标文件")
                    stream.bufferedWriter(Charsets.UTF_8).use {it.write(content)}
                }
                selection=selection.filterNot {it in ids}
                notify("已导出 ${ids.size} 篇文档")
            } catch(e: kotlinx.coroutines.CancellationException) {throw e}
            catch(e: Exception) {batchError=(e.message ?: "导出失败")+"；选择已保留，请重试。目标文件可能为空或不完整，请勿作为有效备份。";notify(batchError)}
            finally {batchBusy=false}
        }
    }
    fun startBatch(kind: String) {
        if(batchBusy || selection.isEmpty()) return
        releaseInput(); batchError=""; batchTargets=selection.toList()
        if(kind=="导出所选 JSON") {
            exportTargets=batchTargets; batchBusy=true
            try {exportLauncher.launch("text2kv-selected.json")}
            catch(e: Exception) {batchBusy=false;exportTargets=emptyList();notify(e.message ?: "无法打开文件选择器")}
        } else batchDialog=kind
    }
    if(batchDialog.isNotEmpty()) BatchActionDialog(batchDialog,batchTargets.map {id->docs.find {it.id==id}?.name ?: id},batchBusy,
        onDismiss={batchDialog=""},onConfirm={action->
            if(!batchBusy) {
                val ids=batchTargets.toSet(); val account=settings.account
                batchBusy=true
                scope.launch {
                    try {
                        val result=repo.batchDocuments(account,ids,action) {id,success->if(success) selection=selection-id}
                        batchDialog=""
                        batchError=result.failures.entries.joinToString("；") {(id,error)->(docs.find {it.id==id}?.name ?: id)+"："+error}
                        notify("已完成 ${result.succeeded.size} 篇；失败 ${result.failures.size} 篇"+
                            result.failures.entries.take(3).joinToString(prefix=if(result.failures.isEmpty()) "" else "：",separator="；") {(id,error)->(docs.find {it.id==id}?.name ?: id)+"："+error})
                    } catch(e: kotlinx.coroutines.CancellationException) {throw e}
                    catch(e: Exception) {notify(e.message ?: "操作失败，请重试")}
                    finally {batchBusy=false}
                }
            }
        })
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
    Scaffold(containerColor=MaterialTheme.colorScheme.surface,snackbarHost={ SnackbarHost(snack) },topBar={
        if(selected==null && !(wide && tab==0)) CompactTopBar(title={ Text(listOf("文档","分类","分享","设置")[tab],maxLines=1,overflow=TextOverflow.Ellipsis) },actions={
            if(tab==0) IconButton(toggleSearch) { Icon(Icons.Default.Search,"搜索文档") }
            IconButton(onClick={ syncOpen=true }) { Icon(if(conflicts.isNotEmpty()) Icons.Default.WarningAmber else Icons.Default.Sync,"同步中心：${operations.size} 项待处理，${conflicts.size} 个冲突",tint=if(conflicts.isNotEmpty()) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant) }
        })
    },bottomBar={ if(selectionMode && tab==0) BatchActionsBar(selection.isNotEmpty() && !batchBusy,batchBusy,
        onMove={moveTargets=selection.toList()},onAction={startBatch(it)})
    else if(selected==null || wide) CompactNavigationBar(tab) { i -> if(tab!=i) {releaseInput();selected=null;tab=i} } },floatingActionButton={ if(selected==null && tab==0 && !selectionMode) FloatingActionButton(onClick={
        if(!creating) {
            releaseInput()
            if(settings.naming=="auto") {
                creating=true
                val destination=folderFilter?.takeUnless {it=="none"} ?: ""
                task {try {selected=repo.create("文档-"+java.util.UUID.randomUUID().toString().take(8),folder=destination)} finally {creating=false}}
            } else prompt("新建文档")
        }
    }) { if(creating) CircularProgressIndicator(Modifier.size(24.dp),strokeWidth=2.dp) else Icon(Icons.Default.Add,"新建文档") } }) { padding ->
        Box(Modifier.padding(padding).fillMaxSize()) {
            if(selected!=null && !(wide && tab==0)) {
                val doc=docs.find { it.id==selected }
                if(doc!=null) key(doc.id) {EditorScreen(repo,doc,settings,dark,onBack={selected=null},onMore={menuDoc=doc},onError={notify(it)},onSync={syncOpen=true})} else Text("正在加载文档…")
            } else when(tab) {
                0 -> Row(Modifier.fillMaxSize()) {
                    Column((if(wide) Modifier.width(360.dp).fillMaxHeight() else Modifier.fillMaxSize()).collapsingSearchScroll(searchState)) {
                    if(wide) CompactTopBar(title={Text("文档",maxLines=1,overflow=TextOverflow.Ellipsis)},actions={
                        IconButton(toggleSearch) {Icon(Icons.Default.Search,"搜索文档")}
                        IconButton({syncOpen=true}) {Icon(Icons.Default.Sync,"同步中心")}
                    })
                    CollapsingSearch(query,{if(!batchBusy) query=it},"搜索标题、正文、拼音首字母；tag:标签",searchState,Modifier.padding(horizontal=16.dp))
                    Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal=12.dp)) {
                        FilterChip(folderFilter==null,{folderFilter=null},label={Text("全部")},enabled=!batchBusy)
                        Spacer(Modifier.width(8.dp)); FilterChip(folderFilter=="none",{folderFilter="none"},label={Text("未分组")},enabled=!batchBusy)
                        folders.filter { !it.deleted }.forEach { f -> Spacer(Modifier.width(8.dp)); FilterChip(folderFilter==f.id,{folderFilter=f.id},label={Text(f.name)},enabled=!batchBusy) }
                    }
                    if(searchState.visible && query.isBlank() && settings.recent.isNotBlank()) Row(Modifier.horizontalScroll(rememberScrollState())) { settings.recent.split('\n').filter { it.isNotBlank() }.forEach { recent -> TextButton({query=recent},enabled=!batchBusy) {Text(recent)} }; TextButton({task { repo.preferences.save(settings.copy(recent="")) }},enabled=!batchBusy) {Text("清空最近搜索")} }
                    val visible=docs.filter { d -> !d.deleted && (folderFilter==null || if(folderFilter=="none") d.folder.isEmpty() else d.folder==folderFilter) && matches(d,query) }
                    Row(Modifier.fillMaxWidth().padding(horizontal=16.dp),verticalAlignment=Alignment.CenterVertically) {
                        Text(if(!selectionMode) "${visible.size} 篇" else "已选 ${selection.size} 篇",Modifier.weight(1f),style=MaterialTheme.typography.labelMedium)
                        if(!selectionMode) TextButton({selectionMode=true;selection=emptyList();selected=null}) {Text("多选")}
                        else {
                            IconButton({selection=visible.map {it.id}},enabled=!batchBusy) {Icon(Icons.Default.SelectAll,"全选当前结果")}
                            IconButton({selection=emptyList()},enabled=!batchBusy) {Icon(Icons.Default.Deselect,"清空选择")}
                            IconButton({selection=emptyList();selectionMode=false},enabled=!batchBusy) {Icon(Icons.Default.Close,"取消多选")}
                        }
                        IconButton({syncOpen=true}) {Icon(if(conflicts.isNotEmpty()) Icons.Default.WarningAmber else if(operations.isNotEmpty()) Icons.Default.CloudUpload else Icons.Default.CloudDone,
                            "打开同步中心：${operations.size} 项待同步，${conflicts.size} 个冲突。"+(run?.status ?: "离线草稿可用；在设置连接服务器"),
                            tint=if(conflicts.isNotEmpty()) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant)}
                    }
                    if(selectionMode && batchError.isNotEmpty()) Text(batchError,Modifier.fillMaxWidth().heightIn(max=120.dp).verticalScroll(rememberScrollState()).padding(horizontal=16.dp),color=MaterialTheme.colorScheme.error,style=MaterialTheme.typography.bodySmall)
                    Box(Modifier.weight(1f).fillMaxWidth()) {
                        val liveDocs=docs.count { !it.deleted }
                        LazyColumn(Modifier.fillMaxSize(),state=documentListState,contentPadding=PaddingValues(start=16.dp,end=16.dp,bottom=88.dp),verticalArrangement=Arrangement.spacedBy(8.dp)) {
                            if(visible.isEmpty()) item(key="documents:empty") {
                                val folderName=if(folderFilter=="none") "未分组" else folders.find {it.id==folderFilter}?.name ?: "当前分类"
                                val filterParts=buildList { if(query.isNotBlank()) add("关键词「${query.trim().take(24)}」"); if(folderFilter!=null) add("分类「$folderName」") }
                                if(liveDocs==0) {
                                    EmptyState(Icons.Default.Description,"还没有文档","可先离线新建文档，草稿保存在本机；连接服务器后再同步。") {
                                        Button({prompt("新建文档")},enabled=!batchBusy) {Icon(Icons.Default.Add,null); Spacer(Modifier.width(6.dp)); Text("新建文档")}
                                        TextButton({syncOpen=true},enabled=!batchBusy) {Text("打开同步中心")}
                                    }
                                } else {
                                    EmptyState(if(query.isNotBlank()) Icons.Default.SearchOff else Icons.Default.FolderOpen,if(query.isNotBlank()) "没有匹配的文档" else "该分类下暂无文档","当前筛选："+filterParts.joinToString(" + ")+"。可调整筛选条件，或新建文档。") {
                                        if(query.isNotBlank()) OutlinedButton({query=""},enabled=!batchBusy) {Icon(Icons.Default.Clear,null); Spacer(Modifier.width(6.dp)); Text("清空搜索")}
                                        if(folderFilter!=null) OutlinedButton({folderFilter=null},enabled=!batchBusy) {Icon(Icons.Default.FolderOpen,null); Spacer(Modifier.width(6.dp)); Text("查看全部")}
                                        TextButton({prompt("新建文档")},enabled=!batchBusy) {Icon(Icons.Default.Add,null); Spacer(Modifier.width(6.dp)); Text("新建文档")}
                                    }
                                }
                            }
                            items(visible,key={"document:${it.id}"}) { d -> AppCard(Modifier.fillMaxWidth().combinedClickable(enabled=!batchBusy,onClick={if(selectionMode) toggleSelection(d.id) else if(selected!=d.id) {releaseInput();selected=d.id; if(query.isNotBlank()) task { repo.preferences.save(settings.copy(recent=(listOf(query)+settings.recent.split('\n')).filter { it.isNotBlank() }.distinct().take(10).joinToString("\n"))) }; task {repo.load(d.id)}}},onLongClick={releaseInput();selected=null;toggleSelection(d.id)})) {
                                Row(Modifier.padding(12.dp)) {
                                    if(selectionMode) Checkbox(d.id in selection,{toggleSelection(d.id)},enabled=!batchBusy)
                                    Column(Modifier.weight(1f)) {
                                    Text(searchHighlight((if(d.pinned) "★ " else "")+d.name,query),fontWeight=FontWeight.SemiBold)
                                    Text(searchHighlight(d.summary.ifBlank { "空文档" },query),maxLines=2,style=MaterialTheme.typography.bodyMedium)
                                    Text(searchHighlight(JSONArray(d.tags).strings().joinToString(" ") { "#$it" },query),style=MaterialTheme.typography.labelMedium,color=MaterialTheme.colorScheme.primary)
                                    if(query.isNotBlank() && d.loaded && SearchText.ranges(d.summary,query).isEmpty()) {
                                        val excerpt=SearchText.excerpt(d.content,query)
                                        if(excerpt.isNotEmpty()) Text(searchHighlight(excerpt,query),maxLines=3,style=MaterialTheme.typography.bodySmall)
                                    }
                                }
                                    if(!selectionMode) IconButton({menuDoc=d}) {Icon(Icons.Default.MoreVert,"${d.name} 的操作")} }
                            } }
                        }
                        val showTop by remember(documentListState) { derivedStateOf { documentListState.firstVisibleItemIndex > 4 } }
                        if(showTop) FilledTonalButton(onClick={scope.launch {documentListState.animateScrollToItem(0)}},modifier=Modifier.align(Alignment.BottomCenter).padding(bottom=8.dp)) {
                            Icon(Icons.Default.KeyboardArrowUp,null,Modifier.size(18.dp)); Spacer(Modifier.width(4.dp)); Text("回到顶部")
                        }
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
                    val liveFolders=folders.filter { !it.deleted }
                    item(key="section:folders") {
                        Row(Modifier.fillMaxWidth().heightIn(min=56.dp),verticalAlignment=Alignment.CenterVertically) {
                            Text("文件夹",Modifier.weight(1f),style=MaterialTheme.typography.titleLarge)
                            TextButton({prompt("新建文件夹")},Modifier.heightIn(min=48.dp)) {Icon(Icons.Default.Add,null);Text("新建")}
                        }
                    }
                    items(liveFolders,key={"folder:${it.id}"}) { f ->
                        OrganizationCard(f.name,docs.count {it.folder==f.id && !it.deleted},Icons.Default.Folder,
                            onOpen={folderFilter=f.id;tab=0},
                            onRename={targetFolder=f;prompt("重命名文件夹",f.name)},
                            onDelete={targetFolder=f;prompt("删除文件夹")},
                            onOffline={task {repo.offline(f.id) {i,n->notify("缓存 $i/$n")};notify("离线包已缓存")}})
                    }
                    if(liveFolders.isEmpty()) item(key="folders:empty") {
                        EmptyState(Icons.Default.Folder,"还没有分类","用分类给文档分组；可离线新建文件夹，连接后同步。") {
                            OutlinedButton({prompt("新建文件夹")},Modifier.heightIn(min=48.dp)) {Icon(Icons.Default.Add,null); Spacer(Modifier.width(6.dp)); Text("新建文件夹")}
                        }
                    }
                    item(key="section:tags") {
                        Column(Modifier.fillMaxWidth().padding(top=8.dp)) {
                            Box(Modifier.fillMaxWidth().heightIn(min=56.dp),contentAlignment=Alignment.CenterStart) {
                                Text("标签",style=MaterialTheme.typography.titleLarge)
                            }
                            Text("点击筛选，重命名可合并标签",style=MaterialTheme.typography.bodySmall,
                                color=MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                    val tags=docs.filter { !it.deleted }.flatMap { JSONArray(it.tags).strings() }.groupingBy {it}.eachCount().toSortedMap()
                    if(tags.isEmpty()) item(key="tags:empty") {
                        EmptyState(Icons.Default.Label,"还没有标签","在文档菜单的「编辑标签」中为文档添加标签，可在此按标签筛选、合并或删除。")
                    } else items(tags.entries.toList(),key={"tag:${it.key}"}) { (tag,count) ->
                        OrganizationCard("#$tag",count,Icons.Default.Label,renameLabel="重命名／合并",
                            onOpen={query="tag:$tag";tab=0},
                            onRename={targetTag=tag;prompt("重命名或合并标签",tag)},
                            onDelete={targetTag=tag;prompt("删除标签")})
                    }
                }
                2 -> SharesScreen(repo,settings,onError={notify(it)},onQr={qr=it},onShare={shareText(it)},onOpen={key-> docs.find {it.remoteKey==key}?.let {selected=it.id}})
                3 -> SettingsScreen(repo,settings,onError={notify(it)},onStatus={notify(it)},onSync={syncOpen=true})
            }
        }
    }
    BackHandler(selected!=null) { selected=null }
    BackHandler(selectionMode && moveTargets.isEmpty()) {if(!batchBusy) {batchDialog="";selection=emptyList();selectionMode=false}}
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
                    "编辑标签" -> prompt(action)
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
    if(dialog=="编辑标签" && menuDoc!=null) {
        val doc=menuDoc!!
        TagEditDialog(JSONArray(doc.tags).strings(),docs.filter {!it.deleted}.flatMap {JSONArray(it.tags).strings()}.distinct(),onDismiss={dismissDialog()},onConfirm={tags->
            dialog=""; menuDoc=null
            task {repo.mutate(doc.id) {it.copy(tags=JSONArray(tags).toString())}}
        })
    }
    if(dialog.isNotEmpty() && dialog !in listOf("历史版本","导出文档","重命名","编辑标签")) AlertDialog(onDismissRequest={dismissDialog()},title={Text(dialog)},text={
        Column(Modifier.heightIn(max=480.dp).verticalScroll(rememberScrollState()).imePadding()) {
            when(dialog) {
                "删除文档" -> Text("确认删除？本地保留恢复副本；远端删除会注销相关分享。")
                "删除文件夹" -> Text("确认删除文件夹？文档移回未分组。")
                "删除标签" -> Text("从所有缓存文档移除此标签；各项独立排队同步。")
                else -> { OutlinedTextField(input,{input=it},label={Text(if(dialog=="分享链接") "有效天数，0 为永久" else "名称或内容")}); if(dialog=="分享链接") { Row { Checkbox(input2=="force",{input2=if(it) "force" else ""}); Text("强制换链接（旧链接立即失效）") } } }
            }
        }
    },confirmButton={ TextButton({ val type=dialog; val value=input; val force=input2=="force"; val doc=menuDoc; dialog=""; menuDoc=null
        task { when(type) {
            "新建文档" -> selected=repo.create(value,folder=folderFilter?.takeUnless {it=="none"} ?: "")
            "新建文件夹" -> repo.createFolder(value)
            "重命名文件夹" -> repo.changeFolder(targetFolder!!,value)
            "删除文件夹" -> repo.changeFolder(targetFolder!!,delete=true)
            "重命名" -> {Repository.validateName(value); repo.mutate(doc!!.id) {it.copy(name=value.trim())}}
            "删除文档" -> repo.mutate(doc!!.id) {it.copy(deleted=true)}
            "分享链接" -> {val days=value.toIntOrNull() ?: error("天数无效"); require(days in 0..3650); shareText(repo.share(doc!!,days,force))}
            "重命名或合并标签","删除标签" -> {val failures=repo.renameTag(targetTag,if(type=="删除标签") null else value) {i,n-> notify("标签处理 $i/$n")}; notify("标签已在本地排队；失败 ${failures.size} 项"+failures.joinToString())}
        } }
    }) {Text("确认")} },dismissButton={TextButton({dismissDialog()}) {Text("取消")}})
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
    qr?.let { value -> QrDialog(value,onDismiss={qr=null},onShare={shareText(value)}) }
}
@Composable
private fun QrDialog(link: String,onDismiss: ()->Unit,onShare: ()->Unit) {
    // Encoding a 640px QR is CPU work; keep it off the main thread and render a spinner meanwhile.
    var bitmap by remember(link) {mutableStateOf<Bitmap?>(null)}
    LaunchedEffect(link) {bitmap=withContext(Dispatchers.Default) {qrBitmap(link,640)}}
    AlertDialog(onDismissRequest=onDismiss,title={Text("本地二维码")},text={Column {
        val image=bitmap
        if(image!=null) Image(image.asImageBitmap(),"分享链接二维码",Modifier.fillMaxWidth().aspectRatio(1f))
        else Box(Modifier.fillMaxWidth().aspectRatio(1f),contentAlignment=Alignment.Center) {CircularProgressIndicator()}
        Spacer(Modifier.height(8.dp)); Text(link)
    }},confirmButton={TextButton(onClick=onShare) {Text("分享链接")}},dismissButton={TextButton(onClick=onDismiss) {Text("关闭")}})
}
/** One pixel-buffer write instead of 409,600 setPixel calls. */
private fun qrBitmap(text: String,size: Int): Bitmap {
    val bits=MultiFormatWriter().encode(text,BarcodeFormat.QR_CODE,size,size)
    val pixels=IntArray(size*size)
    for(y in 0 until size) { val row=y*size; for(x in 0 until size) pixels[row+x]=if(bits[x,y]) android.graphics.Color.BLACK else android.graphics.Color.WHITE }
    return Bitmap.createBitmap(pixels,size,size,Bitmap.Config.ARGB_8888)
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
