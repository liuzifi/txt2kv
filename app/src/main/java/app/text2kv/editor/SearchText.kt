package app.text2kv.editor

/** Same approximate pinyin boundaries as the reference web client; not a pronunciation dictionary. */
object SearchText {
    private val boundaries=listOf("啊","芭","擦","搭","蛾","发","噶","哈","击","喀","垃","妈","拿","哦","啪","期","然","撒","塌","挖","昔","压","匝")
    private val initials="abcdefghjklmnopqrstwxyz"
    private val whitespace=Regex("\\s+")
    fun initials(text: String, compare: (String,String)->Int): String = buildString {
        for(c in text) when {
            c in 'a'..'z' || c in '0'..'9' -> append(c)
            c in 'A'..'Z' -> append(c.lowercaseChar())
            c in '\u4e00'..'\u9fff' -> boundaries.indices.reversed().firstOrNull {compare(c.toString(),boundaries[it])>=0}?.let {append(initials[it])}
        }
    }
    fun terms(query: String): List<String> = query.trim().split(whitespace).filter {it.isNotBlank()}.map {if(it.startsWith("tag:",true)) it.drop(4) else it}.filter {it.isNotEmpty()}
    fun ranges(text: String,query: String): List<IntRange> = terms(query).flatMap {term ->
        buildList { var from=0; while(from<text.length) {val index=text.indexOf(term,from,true); if(index<0) break; add(index until index+term.length); from=index+term.length} }
    }.sortedBy {it.first}
    fun excerpt(text: String,query: String): String {
        val index=ranges(text,query).firstOrNull()?.first ?: return ""
        val start=(index-40).coerceAtLeast(0); val end=(index+140).coerceAtMost(text.length)
        return (if(start>0) "…" else "")+text.substring(start,end).replace('\n',' ')+(if(end<text.length) "…" else "")
    }
}
