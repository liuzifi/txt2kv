package app.text2kv.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.text2kv.data.*
import kotlinx.coroutines.launch

@Composable
fun SharesScreen(repo: Repository,settings: Settings,onError: (String)->Unit,onQr: (String)->Unit,onShare: (String)->Unit,onOpen: (String)->Unit) {
    val shares by remember(settings.account) {repo.store.shares(settings.account)}.collectAsStateWithLifecycle(emptyList())
    val scope=rememberCoroutineScope(); var page by rememberSaveable(settings.account) {mutableIntStateOf(0)}; var revoke by remember {mutableStateOf<ShareCache?>(null)}
    var query by rememberSaveable(settings.account) {mutableStateOf("")}
    var busy by remember {mutableStateOf(false)}
    val listState=rememberLazyListState()
    val searchState=rememberCollapsingSearchState(listState)
    val filter=query.trim().lowercase(java.util.Locale.ROOT)
    var previousFilter by remember(settings.account) {mutableStateOf(filter)}
    LaunchedEffect(filter) {
        if(filter!=previousFilter) {page=0;listState.scrollToItem(0);searchState.expand();previousFilter=filter}
    }
    val filtered=remember(shares,filter,settings.server,settings.extension) {shares.filter { share ->
        val url=settings.server+"s/"+share.id+"."+settings.extension
        listOf(share.docKey,share.id,url).any {it.contains(query.trim(),ignoreCase=true)}
    }}
    val count=settings.pageSize.coerceIn(10,200); val pages=((filtered.size+count-1)/count).coerceAtLeast(1)
    LaunchedEffect(pages) {page=page.coerceAtMost(pages-1)}
    Column(Modifier.fillMaxSize().padding(16.dp).collapsingSearchScroll(searchState)) {
        Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
            Text("分享管理",Modifier.weight(1f),style=MaterialTheme.typography.titleLarge)
            IconButton({ searchState.expandAndFocus() }) { Icon(Icons.Default.Search,"搜索分享") }
        }
        Text("缓存链接的有效性需在线核实；服务端全局分享目录可能不完整。",style=MaterialTheme.typography.labelMedium)
        CollapsingSearch(query,{query=it},"本地搜索名称、链接或分享 key",searchState)
        TextButton({if(!busy) {busy=true;scope.launch {try {repo.refreshShares()} catch(e:kotlinx.coroutines.CancellationException) {throw e} catch(e:Exception) {onError(e.message ?: "刷新失败，保留缓存")} finally {busy=false}}}},enabled=!busy) {Text(if(busy) "刷新中…" else "在线刷新")}
        LazyColumn(Modifier.weight(1f),state=listState,verticalArrangement=Arrangement.spacedBy(8.dp)) {
            if(filtered.isEmpty()) item {Text("没有匹配分享；搜索只使用本地缓存。")}
            items(filtered.drop(page*count).take(count),key={it.id}) { share ->
                val url=settings.server+"s/"+share.id+"."+settings.extension
                Card {Column(Modifier.padding(12.dp)) {
                    Text(share.docKey,style=MaterialTheme.typography.titleMedium); Text(url);Text("有效期：${share.expiration}\n最后核实：${date(share.checkedAt)}（缓存不保证有效）",style=MaterialTheme.typography.labelSmall)
                    Row {TextButton({onShare(url)}) {Text("分享")};TextButton({onQr(url)}) {Text("二维码")};TextButton({onOpen(share.docKey)}) {Text("文档")};TextButton({revoke=share}) {Text("注销")}}
                }}
            }
        }
        Row {TextButton({page--},enabled=page>0) {Text("上一页")};Text("${page+1}/$pages · ${filtered.size}/${shares.size} 条");TextButton({page++},enabled=page+1<pages) {Text("下一页")}}
    }
    revoke?.let { share -> AlertDialog(onDismissRequest={revoke=null},title={Text("注销分享？")},text={Text("已有链接将失效。此操作需要在线完成。")},confirmButton={TextButton({scope.launch {try {repo.revoke(share.id)} catch(e:Exception) {onError(e.message ?: "注销结果不确定，请在线刷新核实")}};revoke=null}) {Text("确认注销")}},dismissButton={TextButton({revoke=null}) {Text("取消")}}) }
}
