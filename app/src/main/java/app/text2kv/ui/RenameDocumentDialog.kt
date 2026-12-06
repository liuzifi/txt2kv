package app.text2kv.ui

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import app.text2kv.data.DocumentNames
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** Separate title state never replaces the editor's body, selection or scroll. */
@Composable
fun RenameDocumentDialog(currentName: String, onDismiss: () -> Unit, onRename: suspend (String) -> Unit) {
    var value by remember { mutableStateOf(TextFieldValue(currentName,TextRange(0,currentName.length))) }
    var error by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    val scope=rememberCoroutineScope()
    AlertDialog(onDismissRequest={if(!saving) onDismiss()},title={Text("重命名文档")},text={
        OutlinedTextField(value,{value=it;error=null},Modifier.fillMaxWidth(),enabled=!saving,singleLine=true,
            label={Text("文档名")},isError=error!=null,supportingText={Text(error ?: "仅修改名称，正文与编辑位置保留")})
    },confirmButton={TextButton(enabled=!saving,onClick={
        scope.launch {
            saving=true
            try {
                val name=DocumentNames.normalize(value.text)
                if(name!=currentName) onRename(name)
                onDismiss()
            } catch(e: CancellationException) { throw e }
            catch(e: IllegalArgumentException) { error=e.message ?: "文档名无效" }
            catch(e: IllegalStateException) { error=e.message ?: "当前文档无法重命名" }
            finally { saving=false }
        }
    }) {Text(if(saving) "保存中…" else "确认")}},dismissButton={TextButton(onClick=onDismiss,enabled=!saving) {Text("取消")}})
}
