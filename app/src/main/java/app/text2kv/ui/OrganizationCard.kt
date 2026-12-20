package app.text2kv.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.FolderOpen
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

/** Shared row geometry keeps folder and tag names, counts and action buttons aligned. */
@Composable
fun OrganizationCard(
    name: String,
    count: Int,
    icon: ImageVector,
    renameLabel: String = "重命名",
    onOpen: () -> Unit,
    onRename: () -> Unit,
    onDelete: () -> Unit,
    onOffline: (() -> Unit)? = null
) {
    var expanded by remember(name) { mutableStateOf(false) }
    AppCard(Modifier.fillMaxWidth()) {
        Row(Modifier.fillMaxWidth().padding(8.dp), verticalAlignment=Alignment.CenterVertically) {
            Row(Modifier.weight(1f).heightIn(min=64.dp).clickable(onClick=onOpen).padding(8.dp),
                verticalAlignment=Alignment.CenterVertically) {
                Icon(icon,null,Modifier.size(24.dp),tint=MaterialTheme.colorScheme.primary)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(4.dp)) {
                    Text(name,fontWeight=FontWeight.SemiBold,maxLines=2,overflow=TextOverflow.Ellipsis)
                    Text("$count 篇文档",style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            Box {
                IconButton({expanded=true},Modifier.size(48.dp)) {Icon(Icons.Default.MoreVert,"$name 的操作")}
                DropdownMenu(expanded,{expanded=false}) {
                    DropdownMenuItem(text={Text("打开")},leadingIcon={Icon(Icons.Default.FolderOpen,null)},
                        onClick={expanded=false;onOpen()})
                    DropdownMenuItem(text={Text(renameLabel)},leadingIcon={Icon(Icons.Default.Edit,null)},
                        onClick={expanded=false;onRename()})
                    onOffline?.let { action ->
                        DropdownMenuItem(text={Text("下载离线包")},leadingIcon={Icon(Icons.Default.Download,null)},
                            onClick={expanded=false;action()})
                    }
                    HorizontalDivider()
                    DropdownMenuItem(text={Text("删除",color=MaterialTheme.colorScheme.error)},
                        leadingIcon={Icon(Icons.Default.Delete,null,tint=MaterialTheme.colorScheme.error)},
                        onClick={expanded=false;onDelete()})
                }
            }
        }
    }
}
