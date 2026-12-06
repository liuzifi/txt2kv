package app.text2kv.data

/** Validation shared by dialog and transaction; deleted copies still reserve their names. */
object DocumentNames {
    fun normalize(value: String): String {
        val name = value.trim()
        require(name.isNotEmpty()) { "请输入文档名" }
        require(name.length <= 512) { "文档名不能超过 512 个字符" }
        require(!name.contains('\u0000')) { "文档名包含无效字符" }
        require(listOf("share_", "folder_", "fdoc_", "hist_").none { name.startsWith(it) } && name != "__t2kv_settings" && !name.endsWith("/share")) { "此名称由服务保留，请使用其他名称" }
        return name
    }
    fun requireAvailable(name: String, occupied: Iterable<Pair<String, String?>>) {
        require(occupied.none { name == it.first || name == it.second }) { "同名文档或删除恢复副本已存在，请使用其他名称" }
    }
}
