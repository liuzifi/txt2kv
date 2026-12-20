package app.text2kv.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Clear
import androidx.compose.material.icons.filled.CloudOff
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.SearchOff
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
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
    val toggleSearch=rememberSearchToggle(searchState) { query="" }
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
    // A new page starts at its first card instead of inheriting the previous page's scroll offset.
    var shownPage by remember(settings.account) {mutableStateOf(page)}
    LaunchedEffect(page) {if(page!=shownPage) {shownPage=page;listState.scrollToItem(0)}}
    val visible=filtered.drop(page*count).take(count)
    val filterActive=filter.isNotEmpty()
    val summary=if(filterActive) "筛选 ${filtered.size} 条 / 共 ${shares.size} 条" else "共 ${shares.size} 条分享"
    val pageDetail=if(filterActive) "筛选 ${filtered.size} / 共 ${shares.size} 条" else "第 ${page*count+1}–${page*count+visible.size} 条 · 共 ${filtered.size} 条"
    fun refresh() {
        if(busy) return
        busy=true
        scope.launch {
            try {repo.refreshShares()}
            catch(e: kotlinx.coroutines.CancellationException) {throw e}
            catch(e: Exception) {onError(e.message ?: "刷新失败，保留缓存")}
            finally {busy=false}
        }
    }
    Column(Modifier.fillMaxSize().collapsingSearchScroll(searchState)) {
        Row(Modifier.fillMaxWidth().padding(start=16.dp,end=4.dp,top=4.dp),verticalAlignment=Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("分享管理",style=MaterialTheme.typography.titleLarge,maxLines=1,overflow=TextOverflow.Ellipsis)
                Text(if(busy) "正在刷新分享缓存…" else summary,style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant,maxLines=1,overflow=TextOverflow.Ellipsis)
            }
            IconButton({refresh()},enabled=!busy,modifier=Modifier.semantics {contentDescription=if(busy) "正在刷新分享缓存" else "在线刷新分享缓存"}) {
                if(busy) CircularProgressIndicator(Modifier.size(22.dp),strokeWidth=2.dp) else Icon(Icons.Default.Refresh,null)
            }
            IconButton(toggleSearch) {Icon(Icons.Default.Search,"搜索分享")}
        }
        CollapsingSearch(query,{query=it},"本地搜索名称、链接或分享 key",searchState,Modifier.padding(horizontal=16.dp))
        LazyColumn(Modifier.weight(1f).fillMaxWidth(),state=listState,
            contentPadding=PaddingValues(start=16.dp,end=16.dp,top=8.dp,bottom=8.dp),
            verticalArrangement=Arrangement.spacedBy(8.dp)) {
            if(visible.isEmpty()) {
                item(key="empty") {
                    if(shares.isEmpty()) {
                        EmptyState(Icons.Default.CloudOff,"暂无缓存的分享","点下方按钮在线拉取分享记录；缓存不保证链接有效。") {
                            OutlinedButton({refresh()},enabled=!busy) {
                                Icon(Icons.Default.Refresh,null); Spacer(Modifier.width(6.dp)); Text(if(busy) "正在刷新…" else "在线刷新")
                            }
                        }
                    } else {
                        EmptyState(Icons.Default.SearchOff,"没有匹配的分享","搜索只使用本地缓存，可更换关键词或清空搜索。") {
                            if(query.isNotBlank()) OutlinedButton({query=""},Modifier.heightIn(min=48.dp)) {
                                Icon(Icons.Default.Clear,null); Spacer(Modifier.width(6.dp)); Text("清空搜索")
                            }
                        }
                    }
                }
            }
            items(visible,key={it.id}) { share ->
                val url=settings.server+"s/"+share.id+"."+settings.extension
                ShareCard(share,url,onShare={onShare(url)},onQr={onQr(url)},onOpen={onOpen(share.docKey)},onRevoke={revoke=share})
            }
            if(visible.isNotEmpty()) item(key="caveat") {
                Text("缓存链接的有效性需在线核实；服务端全局分享目录可能不完整。",Modifier.fillMaxWidth().padding(start=2.dp,end=2.dp,top=4.dp),style=MaterialTheme.typography.labelSmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        if(pages>1) {
            HorizontalDivider(color=MaterialTheme.colorScheme.outlineVariant)
            SharePager(page,pages,pageDetail,onPrevious={if(page>0) page--},onNext={if(page+1<pages) page++})
        }
    }
    revoke?.let { share -> AlertDialog(onDismissRequest={revoke=null},title={Text("注销分享？")},text={Text("已有链接将失效。此操作需要在线完成。")},confirmButton={TextButton({scope.launch {try {repo.revoke(share.id)} catch(e:Exception) {onError(e.message ?: "注销结果不确定，请在线刷新核实")}};revoke=null}) {Text("确认注销")}},dismissButton={TextButton({revoke=null}) {Text("取消")}}) }
}

/** Dense share card: title, one-line URL well, expiry/verification meta and four equal actions. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ShareCard(share: ShareCache,url: String,onShare: ()->Unit,onQr: ()->Unit,onOpen: ()->Unit,onRevoke: ()->Unit) {
    AppCard(Modifier.fillMaxWidth()) {
        Column(Modifier.fillMaxWidth().padding(start=12.dp,end=12.dp,top=12.dp,bottom=4.dp)) {
            Text(share.docKey.ifBlank {share.id},style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.SemiBold,maxLines=1,overflow=TextOverflow.Ellipsis)
            Spacer(Modifier.height(6.dp))
            Surface(color=MaterialTheme.colorScheme.surfaceContainerHigh,shape=RoundedCornerShape(8.dp),modifier=Modifier.fillMaxWidth()) {
                Text(url,Modifier.padding(horizontal=10.dp,vertical=6.dp),style=MaterialTheme.typography.bodySmall.copy(fontFamily=FontFamily.Monospace),color=MaterialTheme.colorScheme.onSurfaceVariant,maxLines=1,overflow=TextOverflow.Ellipsis)
            }
            Spacer(Modifier.height(6.dp))
            // Wraps to a second line on narrow phones instead of cutting off the expiry.
            FlowRow(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(12.dp),verticalArrangement=Arrangement.spacedBy(2.dp)) {
                Text("有效期 ${share.expiration.ifBlank {"—"}}",style=MaterialTheme.typography.labelSmall,color=MaterialTheme.colorScheme.onSurfaceVariant,maxLines=1,overflow=TextOverflow.Ellipsis)
                Text("最后核实 ${date(share.checkedAt)}",style=MaterialTheme.typography.labelSmall,color=MaterialTheme.colorScheme.onSurfaceVariant,maxLines=1,overflow=TextOverflow.Ellipsis)
            }
            Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
                ShareAction("分享",false,onShare,Modifier.weight(1f))
                ShareAction("二维码",false,onQr,Modifier.weight(1f))
                ShareAction("文档",false,onOpen,Modifier.weight(1f))
                ShareAction("注销",true,onRevoke,Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun ShareAction(label: String,isError: Boolean,onClick: ()->Unit,modifier: Modifier=Modifier) {
    TextButton(onClick,modifier=modifier.heightIn(min=48.dp),contentPadding=PaddingValues(horizontal=4.dp)) {
        Text(label,color=if(isError) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary,maxLines=1,softWrap=false)
    }
}

/** Balanced footer: previous/next anchored at the edges, page number and range centered. */
@Composable
private fun SharePager(page: Int,pages: Int,detail: String,onPrevious: ()->Unit,onNext: ()->Unit) {
    Row(Modifier.fillMaxWidth().padding(horizontal=8.dp,vertical=4.dp),verticalAlignment=Alignment.CenterVertically) {
        TextButton(onPrevious,Modifier.weight(1f).heightIn(min=48.dp),enabled=page>0,contentPadding=PaddingValues(horizontal=8.dp)) {Text("上一页",maxLines=1,softWrap=false)}
        Column(Modifier.weight(1.5f),horizontalAlignment=Alignment.CenterHorizontally) {
            Text("第 ${page+1} / $pages 页",style=MaterialTheme.typography.labelLarge,maxLines=1,softWrap=false)
            Text(detail,style=MaterialTheme.typography.labelSmall,color=MaterialTheme.colorScheme.onSurfaceVariant,maxLines=1,overflow=TextOverflow.Ellipsis)
        }
        TextButton(onNext,Modifier.weight(1f).heightIn(min=48.dp),enabled=page+1<pages,contentPadding=PaddingValues(horizontal=8.dp)) {Text("下一页",maxLines=1,softWrap=false)}
    }
}
