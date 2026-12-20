package app.text2kv.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowDropDown
import androidx.compose.material.icons.filled.Check
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.text2kv.BuildConfig
import app.text2kv.data.*
import app.text2kv.network.json
import app.text2kv.update.Updater
import kotlinx.coroutines.*
import androidx.lifecycle.compose.collectAsStateWithLifecycle

@Composable
fun SettingsScreen(repo: Repository,settings: Settings,onError: (String)->Unit,onStatus: (String)->Unit,onSync: ()->Unit) {
    val scope=rememberCoroutineScope(); val context=LocalContext.current
    var server by remember(settings.server) {mutableStateOf(settings.server)}
    var identity by remember {mutableStateOf("默认账户")}; var token by remember {mutableStateOf("")}
    var pendingImport by remember {mutableStateOf<List<Backup.Entry>?>(null)}; var strategy by remember {mutableStateOf("copy")}
    var progress by remember {mutableStateOf("")}; var logout by remember {mutableStateOf(false)}
    var clearCache by remember(settings.account) {mutableStateOf(false)}; var confirmation by remember {mutableStateOf("")}
    var discardPending by remember {mutableStateOf(false)}; var clearing by remember {mutableStateOf(false)}
    val cachedDocs by remember(settings.account) {repo.store.observeDocs(settings.account)}.collectAsStateWithLifecycle(emptyList())
    val pendingOps by remember(settings.account) {repo.store.observeOperations(settings.account)}.collectAsStateWithLifecycle(emptyList())
    val pendingDocs=cachedDocs.count {it.revision!=it.syncedRevision || it.conflict}
    val hasPending=pendingOps.isNotEmpty() || pendingDocs>0
    var update by remember {mutableStateOf<Updater.Release?>(null)}; var updateFile by remember {mutableStateOf<java.io.File?>(null)}
    fun task(action: suspend ()->Unit) {scope.launch {try {action()}catch(e:CancellationException){throw e}catch(e:Exception){onError(e.message ?: "操作失败")}}}
    fun save(s: Settings) {task {repo.preferences.save(s)}}
    val export=rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")) {uri -> if(uri!=null) task {
        val content=Backup.encode(repo.store.docs(settings.account).filter {!it.deleted},repo.store.folders(settings.account))
        withContext(Dispatchers.IO) {context.contentResolver.openOutputStream(uri,"wt")!!.bufferedWriter(Charsets.UTF_8).use {it.write(content)}};onStatus("备份已导出")
    } }
    val import=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) {uri -> if(uri!=null) task {
        val raw=withContext(Dispatchers.IO) {context.contentResolver.openInputStream(uri)!!.use {stream -> String(stream.readLimited(32*1024*1024),Charsets.UTF_8)}}
        pendingImport=Backup.parse(raw)
    } }
    val textImport=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) {uri -> if(uri!=null) task {
        val text=withContext(Dispatchers.IO) {context.contentResolver.openInputStream(uri)!!.use {s->String(s.readLimited(8*1024*1024),Charsets.UTF_8)}}
        repo.create("导入文档-"+System.currentTimeMillis(),text);onStatus("文本已作为离线草稿导入")
    } }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)) {
        Text("连接与认证",style=MaterialTheme.typography.titleLarge)
        OutlinedTextField(server,{server=it},label={Text("HTTPS 服务器根地址")},modifier=Modifier.fillMaxWidth(),singleLine=true)
        OutlinedTextField(identity,{identity=it},label={Text("账户缓存名称（同服务器不同账户需不同名称）")},modifier=Modifier.fillMaxWidth())
        OutlinedTextField(token,{token=it},label={Text("登录口令 / API Key")},visualTransformation=PasswordVisualTransformation(),modifier=Modifier.fillMaxWidth(),singleLine=true)
        Row {Button({val secret=token;token="";task {repo.connect(server,secret,identity);onStatus("登录已持久保存，正在同步")}}) {Text("连接并登录")};TextButton({logout=true}) {Text("退出登录")}}
        Text("凭据由设备 Keystore 加密，禁止备份；离线草稿按服务器与账户缓存名称隔离。",style=MaterialTheme.typography.labelMedium)
        TextButton({confirmation="";discardPending=false;clearCache=true}) {Text("清除当前账户本地缓存与草稿")}
        HorizontalDivider();Text("阅读与编辑",style=MaterialTheme.typography.titleLarge)
        Choices("主题",settings.theme,listOf("system" to "跟随系统","light" to "浅色","dark" to "深色")) {save(settings.copy(theme=it))}
        Choices("默认布局",settings.layout,listOf("edit" to "编辑","preview" to "预览","split" to "分屏")) {save(settings.copy(layout=it))}
        Choices("新建命名",settings.naming,listOf("prompt" to "弹窗命名","auto" to "自动命名")) {save(settings.copy(naming=it))}
        SettingSwitch("行号与当前行",settings.lineNumbers) {save(settings.copy(lineNumbers=it))}
        Text("字号 ${settings.fontSize}");Slider(settings.fontSize.toFloat(),{save(settings.copy(fontSize=it.toInt()))},valueRange=12f..32f,steps=19)
        NumberSetting("本地保存状态间隔（毫秒）",settings.autosaveMs,200..10000) {save(settings.copy(autosaveMs=it))}
        NumberSetting("每页列表 / 分享条数",settings.pageSize,10..200) {save(settings.copy(pageSize=it))}
        ExtensionSetting(settings.extension) {save(settings.copy(extension=it))}
        HorizontalDivider();Text("同步与离线",style=MaterialTheme.typography.titleLarge)
        Text("远端同步",style=MaterialTheme.typography.titleMedium)
        Choices("自动同步间隔",settings.syncMinutes.toString(),listOf("15" to "15 分钟","30" to "30 分钟","60" to "1 小时","120" to "2 小时","360" to "6 小时","0" to "仅手动")) {save(settings.copy(syncMinutes=it.toInt()))}
        Text("单位：分钟；0 表示仅手动。默认 30 分钟。本地草稿持续自动保存，不会每次保存都请求服务器。系统可能因省电或网络推迟后台任务，间隔不是准点承诺。",style=MaterialTheme.typography.bodySmall)
        TextButton(onSync) {Text("打开同步中心")}
        SettingSwitch("仅非计费网络同步（含手动）",settings.wifiOnly) {save(settings.copy(wifiOnly=it))}
        TextButton({task {repo.offline {i,n->progress="下载离线包 $i/$n"};progress="全部正文已缓存"}}) {Text("下载所有正文离线包")}
        Text(progress)
        TextButton({clearCache=true;confirmation=""}) {Text("清除当前账户本地缓存并退出")}
        NumberSetting("本地历史保留天数",settings.historyDays,1..3650) {save(settings.copy(historyDays=it))}
        NumberSetting("每篇本地历史数量",settings.historyCount,1..100) {save(settings.copy(historyCount=it))}
        TextButton({task {repo.api().request("api/history-settings","POST",json("historyDays" to settings.historyDays,"historyMaxVersions" to settings.historyCount));onStatus("服务器历史策略已保存")}}) {Text("将历史策略同步到服务器")}
        NumberSetting("图片缓存上限 MiB",settings.cacheMb,8..256) {save(settings.copy(cacheMb=it))}
        Text("HTTPS 图片经独立无凭据客户端加载；限额缓存，离线未命中显示占位。容量变更重启应用生效。",style=MaterialTheme.typography.labelMedium)
        HorizontalDivider();Text("导入与导出",style=MaterialTheme.typography.titleLarge)
        TextButton({export.launch("text2kv-"+java.time.LocalDate.now()+".json")}) {Text("导出全量版本化 JSON 备份")}
        TextButton({import.launch(arrayOf("application/json","text/plain","application/octet-stream"))}) {Text("导入 JSON（先预览冲突策略）")}
        TextButton({textImport.launch(arrayOf("text/*","application/octet-stream"))}) {Text("导入文本文件")}
        HorizontalDivider();Text("版本与更新",style=MaterialTheme.typography.titleLarge)
        Text("TEXT2KV ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE}) · ${BuildConfig.APPLICATION_ID}\n${if(BuildConfig.DEBUG) "调试构建" else "正式构建"}")
        var releaseSource by remember(settings.releases) {mutableStateOf(settings.releases)}
        OutlinedTextField(releaseSource,{releaseSource=it},label={Text("GitHub 发布来源 owner/repo（由用户配置）")},modifier=Modifier.fillMaxWidth())
        TextButton({task {require(releaseSource.matches(Regex("[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+")));repo.preferences.save(settings.copy(releases=releaseSource));update=Updater.check(releaseSource);onStatus(if(update!!.code>BuildConfig.VERSION_CODE) "发现新版本 ${update!!.version}" else "当前已是最新版本")}}) {Text("检查最新正式版本")}
        Text("正式更新校验包名、版本、SHA-256 和签名连续性，经确认后调用系统安装器。",style=MaterialTheme.typography.labelSmall)
    }
    if(logout) AlertDialog(onDismissRequest={logout=false},title={Text("退出登录？")},text={Text("清除当前账户认证，保留本地草稿、历史与待同步队列；重新连接相同账户缓存名称后继续。")},confirmButton={TextButton({task {repo.api().logout();onStatus("已退出；本地草稿保留")};logout=false}) {Text("退出并保留草稿")}},dismissButton={TextButton({logout=false}) {Text("取消")}})
    if(clearCache) AlertDialog(onDismissRequest={if(!clearing) clearCache=false},title={Text("清除当前账户本地数据？")},text={Column(Modifier.verticalScroll(rememberScrollState())) {
        Text("当前账户缓存 ${cachedDocs.size} 篇；待同步任务 ${pendingOps.size} 项，未同步或冲突文档 $pendingDocs 篇。将永久删除此账户的正文、草稿、队列、文件夹、分享缓存、历史与认证，并断开连接。其他账户不受影响；服务器内容不变。公共无认证图片缓存不在此账户数据范围内。请先导出备份。")
        if(hasPending) Row {Checkbox(discardPending,{discardPending=it},enabled=!clearing);Text("我明确放弃此账户待同步内容与冲突",Modifier.weight(1f))}
        OutlinedTextField(confirmation,{confirmation=it},label={Text("输入：删除本地草稿")},enabled=!clearing)
    }},confirmButton={TextButton({val account=settings.account;clearing=true;task {try {repo.clearAccountCache(account,confirmation,discardPending);clearCache=false;onStatus("当前账户本地数据已清除，连接已断开")} finally {clearing=false}}},enabled=!clearing && confirmation=="删除本地草稿" && (!hasPending || discardPending)) {Text(if(clearing) "正在清除" else "确认清除")}},dismissButton={TextButton({clearCache=false},enabled=!clearing) {Text("取消")}})
    pendingImport?.let {entries -> AlertDialog(onDismissRequest={pendingImport=null},title={Text("导入 ${entries.size} 篇文档")},text={Column {
        Text(entries.take(8).joinToString("\n") {it.name}+if(entries.size>8) "\n…" else "")
        Text("同名文档策略：覆盖仍使用版本检查，远端冲突不会静默覆盖。")
        Choices("策略",strategy,listOf("copy" to "保留副本","skip" to "跳过同名","overwrite" to "覆盖同名")) {strategy=it}
    }},confirmButton={TextButton({pendingImport=null;task {val failed=Backup.import(repo,entries,strategy) {i,n->progress="导入 $i/$n"};progress="导入结束，失败 ${failed.size} 项";onStatus(progress+if(failed.isEmpty()) "" else ": "+failed.joinToString())}}) {Text("确认导入")}},dismissButton={TextButton({pendingImport=null}) {Text("取消")}}) }
    update?.let {release -> if(release.code>BuildConfig.VERSION_CODE) AlertDialog(onDismissRequest={update=null},title={Text("更新到 ${release.version}")},text={Text("${release.notes.take(1200)}\n$progress")},confirmButton={TextButton({task {val file=updateFile ?: Updater.download(context,release) {i->progress="下载 $i%"}.also {updateFile=it};Updater.install(context,file);update=null}}) {Text(if(updateFile==null) "下载并验证" else "打开系统安装器")}},dismissButton={TextButton({update=null}) {Text("稍后")}}) }
}
@Composable private fun Choices(label: String,value: String,options: List<Pair<String,String>>,onChange: (String)->Unit) {
    Text(label,style=MaterialTheme.typography.labelLarge)
    Row(Modifier.horizontalScroll(rememberScrollState())) {
        options.forEach { (item,text) ->
            FilterChip(value==item,{onChange(item)},label={Text(text)},modifier=Modifier.padding(end=6.dp))
        }
    }
}
@Composable private fun SettingSwitch(label: String,value: Boolean,onChange: (Boolean)->Unit) {Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween) {Text(label,Modifier.weight(1f));Switch(value,onChange)}}
@Composable private fun NumberSetting(label: String,value: Int,range: IntRange,onChange: (Int)->Unit) {
    var input by remember(value) {mutableStateOf(value.toString())}
    val parsed=input.toIntOrNull(); val valid=parsed!=null && parsed in range
    OutlinedTextField(input,{ next ->
        input=next.filter {it.isDigit()}.trimStart('0').take(6)
        val n=input.toIntOrNull()
        if(n!=null && n in range && n!=value) onChange(n)
    },label={Text(label)},singleLine=true,isError=input.isNotEmpty() && !valid,
        keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Number),
        supportingText={Text(when {
            input.isEmpty() -> "当前为 $value · 范围 ${range.first}–${range.last}"
            !valid -> "请输入 ${range.first}–${range.last} 的整数，当前仍为 $value"
            else -> "范围 ${range.first}–${range.last} · 有效后自动保存"
        })},
        modifier=Modifier.fillMaxWidth())
}

private val exportExtensions=listOf("txt","md","json","csv","xml","html","js","css","yml","yaml")

@Composable private fun ExtensionSetting(value: String,onSelect: (String)->Unit) {
    var expanded by remember {mutableStateOf(false)}
    Column(verticalArrangement=Arrangement.spacedBy(6.dp)) {
        Text("默认导出与分享扩展名",style=MaterialTheme.typography.labelLarge)
        Box {
            OutlinedButton(onClick={expanded=true},modifier=Modifier.fillMaxWidth().semantics {
                stateDescription=if(expanded) "已展开" else "已折叠"
            }) {
                Text(if(value in exportExtensions) ".$value" else value,Modifier.weight(1f),maxLines=1,overflow=TextOverflow.Ellipsis)
                Icon(Icons.Default.ArrowDropDown,"展开扩展名列表")
            }
            DropdownMenu(expanded=expanded,onDismissRequest={expanded=false}) {
                exportExtensions.forEach { ext ->
                    DropdownMenuItem(text={Text(".$ext")},leadingIcon={if(ext==value) Icon(Icons.Default.Check,"当前扩展名")},
                        onClick={expanded=false; if(ext!=value) onSelect(ext)})
                }
            }
        }
    }
}
