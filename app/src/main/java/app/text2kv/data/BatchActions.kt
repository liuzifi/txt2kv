package app.text2kv.data

/** Explicit desired states; repeating a failed batch never toggles successful items. */
sealed interface BatchAction {
    data object Delete : BatchAction
    data class Tags(val values: List<String>, val remove: Boolean) : BatchAction
    data class Pin(val pinned: Boolean) : BatchAction
}

data class BatchResult(val succeeded: Set<String>, val failures: Map<String, String>)
