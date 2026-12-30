package app.text2kv.editor

/** UTF-16 offsets match Android text selection. Pure transformations never intercept IME composition. */
data class Edit(val text: String, val start: Int, val end: Int = start)
object Formatting {
    fun insert(text: String, start: Int, end: Int, value: String) = Edit(text.replaceRange(start,end,value),start+value.length)
    private val colors=listOf("red","blue","green","yellow","orange","purple","gray")
    private val colorPattern=Regex("^\\[(${colors.joinToString("|")})]([\\s\\S]*)\\[/\\1]$")
    private val linePattern=Regex("^([ \\t]*)((?:>[ \\t]*)*)((?:[-*]|\\d+\\.)[ \\t]+)?(\\[[ xX]][ \\t]+)?(.*)$")
    private val headingPrefix=Regex("^#{1,6}[ \\t]")
    // Remove only the marker's own single separator so toggling preserves leading content spaces.
    private val listCleanup=Regex("^(?:[-*][ \\t](?:\\[[ xX]][ \\t])?|\\d+\\.[ \\t]|>[ \\t]?)")
    private val clearBlockPrefix=Regex("^\\s*(?:#{1,6} |[-*] (?:\\[[ xX]] )?|\\d+\\. |> )")
    private val clearColor=Regex("\\[(red|blue|green|yellow|orange|purple|gray)](.*?)\\[/\\1]")
    private val clearInline=Regex("(\\*\\*|~~|==|`|\\*)(.*?)\\1")
    private val listPrefix=Regex("^[ \\t]*(?:>[ \\t]*)*[-*][ \\t]+")
    private val orderedMarker=Regex("(\\d+)\\.([ \\t]+)")
    private val unorderedPattern=Regex("^[-*][ \\t]")
    private val orderedPattern=Regex("^\\d+\\.[ \\t]")
    private val taskPattern=Regex("^[-*][ \\t]\\[[ xX]][ \\t]")
    private val quotePattern=Regex("^>[ \\t]?")
    private fun prefix(line: String): Pair<String,String> {
        val m=linePattern.matchEntire(line)!!
        return m.groupValues.subList(1,5).joinToString("") to m.groupValues[5]
    }
    private fun inner(core: String,open: String,close: String): Boolean = core.length>open.length+close.length && core.startsWith(open) && core.endsWith(close) && (open!="*" || (core.getOrNull(1)!='*' && core.getOrNull(core.length-2)!='*'))
    private fun surrounded(text: String,a: Int,b: Int,open: String,close: String): Boolean = a>=open.length && text.substring(a-open.length,a)==open && text.substring(b).startsWith(close) && (open!="*" || (text.getOrNull(a-2)!='*' && text.getOrNull(b+1)!='*'))
    fun wrap(text: String, start: Int, end: Int, open: String, close: String = open): Edit {
        var a=minOf(start,end); var b=maxOf(start,end)
        if(a==b) {
            fun word(c: Char?)=c!=null && (c in 'A'..'Z' || c in 'a'..'z' || c in '0'..'9' || c=='_')
            while(a>0 && word(text.getOrNull(a-1))) a--
            while(b<text.length && word(text.getOrNull(b))) b++
        }
        val selected=text.substring(a,b)
        if(selected.contains('\n')) {
            data class Part(val pre: String,val core: String,val post: String)
            val firstAtStart=a==0 || text[a-1]=='\n'
            val parts=selected.split('\n').mapIndexed {i,line ->
                val (pre,body)=if(i>0 || firstAtStart) prefix(line) else line.takeWhile {it.isWhitespace()}.let {it to line.drop(it.length)}
                val core=body.trimEnd();Part(pre,core,body.drop(core.length))
            }
            val active=parts.filter {it.core.isNotEmpty()}
            val remove=active.isNotEmpty() && active.all {inner(it.core,open,close)}
            val value=parts.joinToString("\n") {p -> p.pre+(if(p.core.isEmpty()) "" else if(remove) p.core.substring(open.length,p.core.length-close.length) else open+p.core+close)+p.post}
            return Edit(text.replaceRange(a,b,value),a,a+value.length)
        }
        val core=selected.trim();a+=selected.length-selected.trimStart().length;b=a+core.length
        if(core.isEmpty()) {
            a=maxOf(start,end);b=a
            if(surrounded(text,a,b,open,close)) return Edit(text.removeRange(a-open.length,b+close.length),a-open.length)
            return Edit(text.replaceRange(a,b,open+close),a+open.length)
        }
        if(surrounded(text,a,b,open,close)) return Edit(text.substring(0,a-open.length)+core+text.substring(b+close.length),a-open.length,a-open.length+core.length)
        if(inner(core,open,close)) {
            val value=core.substring(open.length,core.length-close.length)
            return Edit(text.replaceRange(a,b,value),a,a+value.length)
        }
        return Edit(text.replaceRange(a,b,open+core+close),a+open.length,a+open.length+core.length)
    }
    fun color(text: String,start: Int,end: Int,color: String): Edit {
        if(start==end) return wrap(text,start,end,"[$color]","[/$color]")
        val a0=minOf(start,end);val selected=text.substring(a0,maxOf(start,end))
        val core=selected.trim();val a=a0+selected.length-selected.trimStart().length;val b=a+core.length
        val inside=colorPattern.matchEntire(core)
        if(inside!=null && inside.groupValues[1]!=color) {
            val body=inside.groupValues[2];return Edit(text.replaceRange(a,b,"[$color]$body[/$color]"),a+color.length+2,a+color.length+2+body.length)
        }
        for(old in colors) if(old!=color && surrounded(text,a,b,"[$old]","[/$old]")) {
            val from=a-old.length-2
            return Edit(text.replaceRange(from,b+old.length+3,"[$color]$core[/$color]"),from+color.length+2,from+color.length+2+core.length)
        }
        return wrap(text,start,end,"[$color]","[/$color]")
    }
    fun lines(text: String, start: Int, end: Int, transform: (List<String>)->List<String>): Edit {
        val a=text.lastIndexOf('\n',(minOf(start,end)-1).coerceAtLeast(-1))+1
        val selectionEnd=maxOf(start,end)
        val adjusted=if(selectionEnd>start && text.getOrNull(selectionEnd-1)=='\n') selectionEnd-1 else selectionEnd
        val b=text.indexOf('\n',adjusted).let { if(it<0) text.length else it }
        val value=transform(text.substring(a,b).lines()).joinToString("\n")
        return Edit(text.replaceRange(a,b,value),a,a+value.length)
    }
    fun block(text: String,start: Int,end: Int,value: String): Edit {
        val before=text.substring(0,start); val after=text.substring(end)
        val prefix=if(before.isEmpty() || before.endsWith("\n\n")) "" else if(before.endsWith('\n')) "\n" else "\n\n"
        val suffix=if(after.startsWith("\n\n")) "" else if(after.startsWith('\n')) "\n" else "\n\n"
        return insert(text,start,end,prefix+value+suffix)
    }
    fun command(text: String,start: Int,end: Int,command: String): Edit = when {
        command.startsWith("H") && command.drop(1).toIntOrNull() in 1..6 -> lines(text,start,end) { ls ->
            val prefix="#".repeat(command.drop(1).toInt())+" "
            val remove=ls.filter { it.isNotBlank() }.all { it.startsWith(prefix) }
            ls.map { if(it.isBlank()) it else if(remove) it.drop(prefix.length) else prefix+it.replace(headingPrefix,"") }
        }
        command in listOf("无序","有序","任务","引用") -> lines(text,start,end) { ls ->
            val pattern=when(command) { "无序" -> unorderedPattern; "有序" -> orderedPattern; "任务" -> taskPattern; else -> quotePattern }
            val remove=ls.filter { it.isNotBlank() }.all { pattern.containsMatchIn(it) }
            var n=0
            ls.map { line -> if(line.isBlank()) line else { n++; val body=line.replace(listCleanup,""); (if(remove) "" else when(command) { "无序" -> "- "; "有序" -> "$n. "; "任务" -> "- [ ] "; else -> "> " })+body } }
        }
        command=="缩进" -> lines(text,start,end) { it.map { line -> "  $line" } }
        command=="反缩进" -> lines(text,start,end) { it.map { line -> if(line.startsWith('\t')) line.drop(1) else line.drop(line.takeWhile { c -> c==' ' }.length.coerceAtMost(2)) } }
        command=="退出格式" -> block(text,end,end,"")
        command=="清除格式" -> lines(text,start,end) { it.map { line -> line.replace(clearBlockPrefix,"").replace(clearColor,"$2").replace(clearInline,"$2") } }
        command=="粗体" -> wrap(text,start,end,"**")
        command=="斜体" -> wrap(text,start,end,"*")
        command=="高亮" -> wrap(text,start,end,"==")
        command=="删除线" -> wrap(text,start,end,"~~")
        command=="行内代码" -> if(!text.substring(start,end).contains('\n') && text.substring(start,end).contains('`')) wrap(text,start,end,"`` "," ``") else wrap(text,start,end,"`")
        command=="代码块" -> block(text,start,end,"```\n"+text.substring(start,end)+"\n```")
        command=="分隔线" -> block(text,start,end,"---")
        command=="折叠块" -> lines(text,start,end) { ls -> ls.mapIndexed { i,line -> if(i==0) { if(line.startsWith("+++ ")) line.drop(4) else "+++ $line" } else line } }
        command=="时间" -> insert(text,start,end,java.time.LocalDateTime.now().format(java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")))
        command in colors -> color(text,start,end,command)
        else -> insert(text,start,end,command)
    }
    fun table(rows: Int, cols: Int): String {
        val c=cols.coerceIn(1,20)
        return (listOf("|"+(1..c).joinToString("|") { " 列$it " }+"|", "|"+(1..c).joinToString("|") { " --- " }+"|")+(1 until rows.coerceIn(1,50)).map { "|"+(1..c).joinToString("|") { "   " }+"|" }).joinToString("\n")
    }
    data class Inline(val open: String,val close: String)
    fun inlineContinuation(before: String,after: String): Inline? {
        val line=before+after
        if(before.count {it=='`'}%2==1 && after.contains('`')) return Inline("`","`")
        val found=mutableListOf<Pair<Int,Inline>>()
        fun nonSpace(i: Int)=line.getOrNull(i)?.let {!it.isWhitespace()} ?: false
        colors.forEach {c -> val open="[$c]";val close="[/$c]";val at=before.lastIndexOf(open)
            if(at>=0 && before.lastIndexOf(close)<at && after.contains(close)) found.add(at to Inline(open,close))
        }
        val marks=listOf("==","~~","**")
        for(mark in marks) {
            var count=0; var last=-1; var from=0
            while(true) { val at=before.indexOf(mark,from); if(at<0) break; count++; last=at; from=at+mark.length }
            val tail=after.indexOf(mark)
            if(count%2==1 && last>=0 && nonSpace(last+mark.length) && tail>=0 && nonSpace(before.length+tail-1)) found.add(last to Inline(mark,mark))
        }
        val from=listPrefix.find(before)?.value?.length ?: 0
        fun single(i: Int)=line.getOrNull(i)=='*' && line.getOrNull(i-1)!='*' && line.getOrNull(i+1)!='*'
        val stars=(from until before.length).filter {single(it)}
        val next=(before.length until line.length).firstOrNull {single(it)}
        if(stars.size%2==1 && nonSpace(stars.last()+1) && next!=null && nonSpace(next-1)) found.add(stars.last() to Inline("*","*"))
        if(found.isEmpty()) return null
        val ordered=found.sortedBy {it.first}
        return Inline(ordered.joinToString("") {it.second.open},ordered.asReversed().joinToString("") {it.second.close})
    }
    fun newline(text: String,position: Int): Edit {
        val a=text.lastIndexOf('\n',(position-1).coerceAtLeast(-1))+1
        val end=text.indexOf('\n',position).let {if(it<0) text.length else it}
        val line=text.substring(a,end)
        val match=linePattern.matchEntire(line)!!
        var marker=match.groupValues[3]
        orderedMarker.matchEntire(marker)?.let { m -> marker="${m.groupValues[1].toBigInteger()+java.math.BigInteger.ONE}.${m.groupValues[2]}" }
        val pre="\n"+match.groupValues[1]+marker+(if(marker.isNotEmpty() && match.groupValues[4].isNotEmpty()) "[ ] " else "")
        val inline=inlineContinuation(text.substring(a,position),text.substring(position,end))
        // Reference inserts an empty continuation after the whole line when inside paired styles.
        if(inline!=null) return Edit(text.substring(0,end)+pre+inline.open+inline.close+text.substring(end),end+pre.length+inline.open.length)
        // Keep Android's useful caret split for ordinary list text; quotes continue without another >.
        return insert(text,position,position,pre)
    }
}
data class FindOptions(val regex: Boolean=false,val matchCase: Boolean=false,val wholeWord: Boolean=false)
data class Found(val start: Int,val end: Int,val groups: List<String>)
object FindReplace {
    fun matches(text: String,query: String,options: FindOptions): List<Found> {
        if(query.isEmpty()) return emptyList()
        val pattern=if(options.regex) query else Regex.escape(query)
        val regex=Regex(if(options.wholeWord) "(?<![\\p{L}\\p{N}_])(?:$pattern)(?![\\p{L}\\p{N}_])" else pattern,if(options.matchCase) emptySet() else setOf(RegexOption.IGNORE_CASE))
        return regex.findAll(text).filter { it.value.isNotEmpty() }.take(100000).map { Found(it.range.first,it.range.last+1,it.groupValues) }.toList()
    }
    fun replacement(template: String,found: Found,regex: Boolean): String = if(!regex) template else Regex("\\$(\\d+|&|\\$)").replace(template) { m -> when(m.groupValues[1]) { "&" -> found.groups[0]; "$" -> "$"; else -> found.groups.getOrElse(m.groupValues[1].toInt()) { "" } } }
    fun replace(text: String,query: String,value: String,options: FindOptions,only: Int?=null): String {
        var result=text; val matches=matches(text,query,options)
        (if(only==null) matches else listOfNotNull(matches.getOrNull(only))).asReversed().forEach { result=result.replaceRange(it.start,it.end,replacement(value,it,options.regex)) }
        return result
    }
}
