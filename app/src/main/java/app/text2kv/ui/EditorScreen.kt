package app.text2kv.ui

import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.webkit.*
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.*
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import app.text2kv.data.*
import app.text2kv.editor.*
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EditorScreen(repo: Repository,doc: Document,settings: Settings,dark: Boolean,onBack: ()->Unit,onMore: ()->Unit,onError: (String)->Unit,onSync: ()->Unit) {
    val context=LocalContext.current
    var value by rememberSaveable(doc.id,stateSaver=TextFieldValue.Saver) { mutableStateOf(TextFieldValue(doc.content)) }
    var mode by rememberSaveable(doc.id) { mutableStateOf(settings.layout) }
    var lastPersisted by remember(doc.id) { mutableStateOf(doc.content) }
    var status by remember(doc.id) { mutableStateOf("本地已保存") }
    var dirty by remember(doc.id) { mutableStateOf(false) }
    var localFailure by remember(doc.id) { mutableStateOf(false) }
    var more by remember { mutableStateOf(false) }; var tools by remember { mutableStateOf(false) }; var find by rememberSaveable { mutableStateOf(false) }
    var renameOpen by remember(doc.id) { mutableStateOf(false) }
    if(renameOpen) RenameDocumentDialog(doc.name,onDismiss={renameOpen=false},onRename={name->repo.mutate(doc.id) {it.copy(name=name)}})
    var dialog by remember { mutableStateOf("") }; var first by remember { mutableStateOf("") }; var second by remember { mutableStateOf("") }; var third by remember { mutableStateOf("") }
    var layout by remember { mutableStateOf<androidx.compose.ui.text.TextLayoutResult?>(null) }
    val undo=remember(doc.id) { mutableStateListOf<TextFieldValue>() }; val redo=remember(doc.id) { mutableStateListOf<TextFieldValue>() }
    val scope=rememberCoroutineScope()
    val scroll=rememberScrollState()
    // Writer lifetime survives composition disposal; completion is reported only after Room commits.
    val currentError by rememberUpdatedState(onError)
    val writer=remember(repo,doc.id) { DraftWriter(repo,doc.id,{localFailure=true;status=it;currentError(it)}) { saved ->
        if(value.text==saved) {lastPersisted=saved;dirty=false;localFailure=false;status="本地已保存"}
    } }
    fun save() { if(dirty) { writer.offer(value.text); status="正在写入本地" } }
    fun update(next: TextFieldValue,history: Boolean=true) {
        if(history && next.text!=value.text && value.composition==null) { undo.add(value); if(undo.size>100) undo.removeAt(0); redo.clear() }
        val textChanged=SyncPolicy.shouldPersist(value.text,next.text)
        value=next
        if(textChanged) { dirty=true;status="本地草稿保存中"; writer.offer(next.text) }
    }
    fun apply(edit: Edit) { if(value.composition==null) update(TextFieldValue(edit.text,TextRange(edit.start,edit.end))) }
    fun command(name: String) { apply(Formatting.command(value.text,value.selection.min,value.selection.max,name)) }
    fun undoAction() { if(undo.isNotEmpty()) { redo.add(value); val previous=undo.removeAt(undo.lastIndex); update(previous,false) } }
    fun redoAction() { if(redo.isNotEmpty()) { undo.add(value); update(redo.removeAt(redo.lastIndex),false) } }
    fun back() { save(); onBack() }
    LaunchedEffect(doc.content,doc.loaded,dirty) { if(doc.loaded && value.composition==null && !dirty && value.text!=doc.content && !writer.pending) {
        value=value.copy(text=doc.content,selection=TextRange(value.selection.start.coerceIn(0,doc.content.length),value.selection.end.coerceIn(0,doc.content.length)),composition=null)
        lastPersisted=doc.content
    } }
    LaunchedEffect(value.text) { delay(settings.autosaveMs.toLong()); if(value.text!=lastPersisted) save() }
    val lifecycle=LocalLifecycleOwner.current
    val currentSave by rememberUpdatedState({save()})
    DisposableEffect(lifecycle,doc.id) {
        repo.beginEditing(doc.id)
        val observer=LifecycleEventObserver { _,event -> if(event==Lifecycle.Event.ON_STOP) currentSave() }
        lifecycle.lifecycle.addObserver(observer)
        onDispose { currentSave(); writer.close(); repo.endEditing(doc.id); lifecycle.lifecycle.removeObserver(observer) }
    }
    BackHandler {back()}
    Column(Modifier.fillMaxSize().imePadding().onPreviewKeyEvent { event ->
        if(value.composition!=null || event.type!=KeyEventType.KeyDown) false
        else if(event.isCtrlPressed || event.isMetaPressed) when(event.key) {
            Key.S -> {save();true}; Key.F -> {find=!find;true}; Key.Z -> {if(event.isShiftPressed) redoAction() else undoAction();true}; Key.Y -> {redoAction();true}; Key.B -> {command("粗体");true}; Key.I -> {command("斜体");true}; Key.K -> {dialog="链接";true}; else -> false
        } else if(event.key==Key.Tab) {command(if(event.isShiftPressed) "反缩进" else "缩进");true}
        else if(event.key==Key.Enter && !event.isShiftPressed && value.selection.collapsed) {apply(Formatting.newline(value.text,value.selection.start));true} else false
    }) {
        val clipboard=LocalClipboardManager.current
        CompactTopBar(title={
            Row(Modifier.heightIn(min=48.dp).clickable(role=androidx.compose.ui.semantics.Role.Button,onClickLabel="重命名文档") {renameOpen=true},verticalAlignment=androidx.compose.ui.Alignment.CenterVertically) {
                Text(doc.name,Modifier.weight(1f,false),maxLines=1,overflow=TextOverflow.Ellipsis)
                Spacer(Modifier.width(4.dp)); Icon(Icons.Default.Edit,"编辑文档名",Modifier.size(18.dp))
            }
        },
            navigationIcon={IconButton({back()}) {Icon(Icons.AutoMirrored.Filled.ArrowBack,"返回")}},
            actions={
                IconButton(onSync,Modifier.size(48.dp)) {Icon(
                    if(localFailure || doc.conflict) Icons.Default.WarningAmber else if(dirty) Icons.Default.Save else if(doc.revision!=doc.syncedRevision) Icons.Default.CloudUpload else Icons.Default.CloudDone,
                    "$status；"+(if(doc.conflict) "有同步冲突" else if(doc.revision!=doc.syncedRevision) "待远端同步" else "远端已同步")+"；打开同步中心",
                    tint=if(localFailure || doc.conflict) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier=Modifier.size(20.dp))}
                IconButton({mode=if(mode=="preview") "edit" else "preview"}) {Icon(if(mode=="preview") Icons.Default.Edit else Icons.Default.Visibility,"切换编辑与预览")}
                Box {IconButton({tools=true}) {Icon(Icons.Default.MoreVert,"更多操作")}
                    DropdownMenu(tools,{tools=false}) {
                        DropdownMenuItem(text={Text("文档操作")},leadingIcon={Icon(Icons.Default.Description,null)},onClick={tools=false;save();onMore()})
                        DropdownMenuItem(text={Text("保存本地草稿")},leadingIcon={Icon(Icons.Default.Save,null)},onClick={tools=false;save()})
                        DropdownMenuItem(text={Text("复制选区 / 全文")},leadingIcon={Icon(Icons.Default.ContentCopy,null)},onClick={tools=false;clipboard.setText(AnnotatedString(value.text.substring(value.selection.min,value.selection.max).ifEmpty {value.text}))})
                        DropdownMenuItem(text={Text("编辑预览分屏")},leadingIcon={Icon(Icons.Default.VerticalSplit,null)},onClick={tools=false;mode="split"})
                        DropdownMenuItem(text={Text("查找替换")},leadingIcon={Icon(Icons.Default.Search,null)},onClick={tools=false;find=!find})
                    }
                }
            })
        if(localFailure) Text("本地草稿写入失败，请保留内容并点击保存重试",Modifier.padding(horizontal=16.dp),color=MaterialTheme.colorScheme.error,style=MaterialTheme.typography.labelSmall)
        if(find) FindBar(value,onChange={update(it)},onClose={find=false},onError=onError)
        if(!doc.loaded) { Text("正文尚未缓存，联网加载成功后可编辑。",Modifier.padding(16.dp)); TextButton({scope.launch {try {repo.load(doc.id)} catch(e:Exception) {onError(e.message ?: "加载失败")}}}) {Text("加载正文")}; return@Column }
        BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()) {
            val split=mode=="split" && maxWidth>=700.dp
            // Shared editor scroll state also drives large-screen preview scroll.
            Row(Modifier.fillMaxSize()) {
                if(mode!="preview" || split) {
                    val line=remember(value.text,value.selection) {value.text.take(value.selection.start).count {it=='\n'}+1}
                    Column(Modifier.weight(1f).fillMaxHeight()) {
                        Row(Modifier.weight(1f).verticalScroll(scroll).padding(12.dp)) {
                            if(settings.lineNumbers) Column(Modifier.widthIn(min=36.dp).padding(end=8.dp)) {
                                val textLayout=layout
                                if(textLayout!=null) {
                                    val density=androidx.compose.ui.platform.LocalDensity.current
                                    val starts=remember(value.text) {listOf(0)+value.text.indices.filter {value.text[it]=='\n'}.map {it+1}}
                                    Box(Modifier.height(with(density) {textLayout.size.height.toDp()})) { starts.forEachIndexed { index,offset ->
                                        val y=with(density) {textLayout.getLineTop(textLayout.getLineForOffset(offset.coerceAtMost(value.text.length))).toDp()}
                                        Text("${index+1}",Modifier.offset(y=y),fontSize=settings.fontSize.sp,color=if(index+1==line) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
                                    } }
                                } else Text("1",fontSize=settings.fontSize.sp)
                            }
                            val highlight=MaterialTheme.colorScheme.primary.copy(alpha=.07f)
                            BasicTextField(value,onValueChange={ next ->
                                if(next.composition==null && value.composition==null && value.selection.collapsed && next.text.length==value.text.length+1 && next.text.getOrNull(value.selection.start)=='\n' && next.text.removeRange(value.selection.start,value.selection.start+1)==value.text) apply(Formatting.newline(value.text,value.selection.start)) else update(next)
                            },textStyle=TextStyle(fontSize=settings.fontSize.sp,lineHeight=(settings.fontSize*1.6).sp,color=MaterialTheme.colorScheme.onSurface,fontFamily=FontFamily.Monospace),onTextLayout={layout=it},modifier=Modifier.weight(1f).heightIn(min=400.dp).drawBehind {
                                layout?.let { l -> val n=l.getLineForOffset(value.selection.start.coerceIn(0,value.text.length)); drawRect(highlight,Offset(0f,l.getLineTop(n)),Size(size.width,l.getLineBottom(n)-l.getLineTop(n))) }
                            })
                        }
                        Text("行 $line · ${value.text.length} 字符",Modifier.padding(horizontal=12.dp),style=MaterialTheme.typography.labelSmall)
                    }
                }
                if(mode=="preview" || split) MarkdownPreview(value.text,dark,settings.fontSize,Modifier.weight(1f),if(split) scroll else null,settings.cacheMb)
            }
            if(mode=="split" && !split) Text("窄屏使用单栏；点击预览切换",Modifier.padding(8.dp),style=MaterialTheme.typography.labelSmall)
        }
        Surface(color=MaterialTheme.colorScheme.surface,tonalElevation=0.dp) {
            Row(Modifier.fillMaxWidth().navigationBarsPadding().horizontalScroll(rememberScrollState())) {
                TextButton({undoAction()},enabled=undo.isNotEmpty()) {Text("撤销")}; TextButton({redoAction()},enabled=redo.isNotEmpty()) {Text("重做")}
                listOf("粗体","斜体","高亮","任务").forEach { name -> TextButton({command(name)},enabled=value.composition==null) {Text(name)} }
                TextButton({more=true}) {Text("更多格式")}
            }
        }
    }
    if(more) ModalBottomSheet(onDismissRequest={more=false}) {
        Column(Modifier.navigationBarsPadding().verticalScroll(rememberScrollState())) {
            val commands=listOf("H1","H2","H3","H4","H5","H6","删除线","行内代码","无序","有序","引用","代码块","分隔线","折叠块","缩进","反缩进","清除格式","退出格式","时间","red","blue","green","yellow","orange","purple","gray","😀","🚀","✅","❤️","链接","图片","表格","跳转行")
            commands.chunked(4).forEach { row -> Row(Modifier.fillMaxWidth()) {row.forEach { name -> TextButton({if(name in listOf("链接","图片","表格","跳转行")) {dialog=name; first="";second="";third=""} else command(name); more=false},Modifier.weight(1f).heightIn(min=48.dp)) {Text(name)} } } }
        }
    }
    if(dialog.isNotBlank()) AlertDialog(onDismissRequest={dialog=""},title={Text(dialog,maxLines=2,overflow=TextOverflow.Ellipsis)},text={Column(Modifier.heightIn(max=420.dp).verticalScroll(rememberScrollState()).imePadding()) {
        OutlinedTextField(first,{first=it},label={Text(when(dialog) {"图片","链接"->"HTTPS URL"; "表格"->"行数（1–50）";else->"行号"})})
        if(dialog in listOf("图片","链接","表格")) OutlinedTextField(second,{second=it},label={Text(if(dialog=="表格") "列数（1–20）" else "说明")})
        if(dialog=="图片") OutlinedTextField(third,{third=it},label={Text("title（可选）")})
    }},confirmButton={TextButton({
        try {
            when(dialog) {
            "跳转行" -> {val n=(first.toInt()-1).coerceIn(0,value.text.count {it=='\n'}); val offset=value.text.lines().take(n).sumOf {it.length+1}; value=value.copy(selection=TextRange(offset)); scope.launch {delay(20); layout?.let {l-> scroll.animateScrollTo(l.getLineTop(l.getLineForOffset(offset)).toInt()) } }}
            "表格" -> apply(Formatting.block(value.text,value.selection.min,value.selection.max,Formatting.table(first.toInt(),second.toInt())))
            else -> {
                require(Uri.parse(first).scheme == "https") { "仅允许 HTTPS URL" }
                val url = first.replace("(", "%28").replace(")", "%29")
                val alt = second.replace("]", "\\]")
                val title = third.replace("\"", "").replace("\n", " ")
                val body = if (dialog == "图片") "![$alt]($url" + (if (title.isBlank()) "" else " \"$title\"") + ")" else "[$alt]($url)"
                apply(Formatting.insert(value.text, value.selection.min, value.selection.max, body))
            }
            }
            dialog = ""
        } catch (_: Exception) { onError("输入格式不正确") }
    }) {Text("插入/跳转")}},dismissButton={TextButton({dialog=""}) {Text("取消")}})
}
internal class DraftWriter(private val repo: Repository,private val id: String,onError: (String)->Unit,onSaved: (String)->Unit) {
    private val session=repo.openDraft(id)
    private val channel=Channel<String>(Channel.CONFLATED)
    private val job=SupervisorJob()
    @Volatile var pending=false
        private set
    @Volatile private var latest=""
    init { CoroutineScope(job+Dispatchers.IO).launch {
        try {
            for(content in channel) try {
                if(repo.persistDraft(id,session,content)) {
                    withContext(Dispatchers.Main) {if(latest==content) {pending=false;onSaved(content)}}
                }
            } catch(e:CancellationException) {throw e} catch(_:Exception) {withContext(Dispatchers.Main) {onError("本地草稿写入失败，请保留编辑器内容并重试")}}
        } finally {job.complete()}
    } }
    private var closed=false
    @Synchronized fun offer(value: String) {
        if(closed) return
        latest=value;pending=true;repo.offerDraft(id,session,value);channel.trySend(value)
    }
    /** Closing drains the final conflated value before completing the owned job. */
    @Synchronized fun close() {closed=true;channel.close()}
    internal suspend fun awaitClosed() {job.join()}
}
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun MarkdownPreview(text: String,dark: Boolean,fontSize: Int,modifier: Modifier=Modifier,editorScroll: ScrollState?=null,cacheMb: Int=32) {
    val context=LocalContext.current
    val imageCache=remember(context) { ImageCache(context,cacheMb) }
    val scope=rememberCoroutineScope()
    DisposableEffect(imageCache) {onDispose {imageCache.close()} }
    // Typing stays responsive: parse/render runs off the main thread and coalesces rapid edits.
    var rendered by remember { mutableStateOf<Markdown.Rendered?>(null) }
    LaunchedEffect(text, dark, fontSize) {
        if (text.isNotEmpty()) delay(60)
        val result = withContext(Dispatchers.Default) { Markdown.render(text, dark, fontSize) }
        rendered = result
    }
    val html = rendered?.html
    val blocks = rendered?.blocks.orEmpty()
    var showCode by remember { mutableStateOf(false) }
    val clipboard=LocalClipboardManager.current
    var copied by remember(text) {mutableIntStateOf(-1)}
    var web by remember {mutableStateOf<WebView?>(null)}
    LaunchedEffect(editorScroll?.value) {if(editorScroll!=null) web?.scrollTo(0,editorScroll.value)}
    Column(modifier.fillMaxHeight()) {
    if(blocks.isNotEmpty()) TextButton({showCode=true}) {Text("代码块列表 · ${blocks.size} 段 · 独立复制")}
    AndroidView(modifier=Modifier.fillMaxWidth().weight(1f),factory={ WebView(it).apply {
        settings.javaScriptEnabled=false; settings.allowFileAccess=false; settings.allowContentAccess=false; settings.domStorageEnabled=false; settings.mixedContentMode=WebSettings.MIXED_CONTENT_NEVER_ALLOW
        webViewClient=object: WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView,request: WebResourceRequest): Boolean {val uri=request.url; if(uri.scheme in listOf("https","http","mailto")) runCatching {context.startActivity(Intent(Intent.ACTION_VIEW,uri))}; return true}
            override fun shouldInterceptRequest(view: WebView,request: WebResourceRequest): WebResourceResponse? = if(request.isForMainFrame) null else imageCache.response(request.url.toString())
        }
        setOnScrollChangeListener { _,_,y,_,_ -> if(editorScroll!=null && kotlin.math.abs(editorScroll.value-y)>4 && !editorScroll.isScrollInProgress) scope.launch {editorScroll.scrollTo(y)} }
        web=this
    } },update={view-> if(html!=null && view.tag!=html) {view.tag=html;view.loadDataWithBaseURL("https://offline.invalid/",html,"text/html","UTF-8",null)} },onRelease={it.destroy()})
    }
    if(showCode) AlertDialog(onDismissRequest={showCode=false},title={Text("代码块 · 原生复制")},text={
        androidx.compose.foundation.lazy.LazyColumn(Modifier.fillMaxWidth().heightIn(max=480.dp)) {
            items(blocks.size) {index -> val block=blocks[index]
                Text("${index+1}. ${block.language.ifBlank {"纯文本"}}",style=MaterialTheme.typography.titleSmall)
                androidx.compose.foundation.text.selection.SelectionContainer {Text(block.content.take(2000),fontFamily=FontFamily.Monospace)}
                TextButton({clipboard.setText(AnnotatedString(block.content));copied=index}) {Text(if(copied==index) "已复制完整代码块 ${index+1}" else "复制完整代码块 ${index+1}")}
                if(block.content.length>2000) Text("预览仅显示前 2000 字符，复制包含完整内容。",style=MaterialTheme.typography.labelSmall)
                HorizontalDivider()
            }
        }
    },confirmButton={TextButton({showCode=false}) {Text("关闭")}})
}
@Composable
private fun FindBar(value: TextFieldValue,onChange: (TextFieldValue)->Unit,onClose: ()->Unit,onError: (String)->Unit) {
    var query by rememberSaveable {mutableStateOf("")}; var replacement by rememberSaveable {mutableStateOf("")}; var options by remember {mutableStateOf(FindOptions())}; var index by remember {mutableIntStateOf(-1)}
    val result=remember(value.text,query,options) {runCatching {FindReplace.matches(value.text,query,options)}}
    val matches=result.getOrDefault(emptyList())
    fun move(delta: Int) {if(matches.isNotEmpty()) {index=(index+delta+matches.size)%matches.size; val found=matches[index]; onChange(value.copy(selection=TextRange(found.start,found.end)))}}
    Column(Modifier.padding(horizontal=12.dp)) {
        Row {OutlinedTextField(query,{query=it;index=-1},label={Text("查找")},modifier=Modifier.weight(1f)); OutlinedTextField(replacement,{replacement=it},label={Text("替换")},modifier=Modifier.weight(1f))}
        Row(Modifier.horizontalScroll(rememberScrollState())) {
            FilterChip(options.regex,{options=options.copy(regex=!options.regex)},label={Text("正则")}); FilterChip(options.matchCase,{options=options.copy(matchCase=!options.matchCase)},label={Text("大小写")}); FilterChip(options.wholeWord,{options=options.copy(wholeWord=!options.wholeWord)},label={Text("全字")})
            TextButton({move(-1)}) {Text("上一个")}; TextButton({move(1)}) {Text("下一个")}
            TextButton({try {val text=FindReplace.replace(value.text,query,replacement,options,index.coerceAtLeast(0));onChange(TextFieldValue(text))}catch(_:Exception){onError("替换表达式无效")}}) {Text("替换")}
            TextButton({try {onChange(TextFieldValue(FindReplace.replace(value.text,query,replacement,options)))}catch(_:Exception){onError("正则表达式无效")}}) {Text("全部")}; TextButton(onClose) {Text("关闭")}
        }
        Text(if(result.isFailure) "正则语法错误" else "${if(matches.isEmpty()) 0 else index+1}/${matches.size}；捕获组支持 \$1、\$&",style=MaterialTheme.typography.labelSmall)
    }
}
