package app.text2kv.editor

/** Conservative three-way merge: only disjoint single contiguous edits are combined. */
object ThreeWayMerge {
    private data class Change(val start: Int,val end: Int,val replacement: String)
    private fun change(base: String,target: String): Change {
        var prefix=0
        while(prefix<base.length && prefix<target.length && base[prefix]==target[prefix]) prefix++
        var suffix=0
        while(suffix<base.length-prefix && suffix<target.length-prefix && base[base.length-1-suffix]==target[target.length-1-suffix]) suffix++
        return Change(prefix,base.length-suffix,target.substring(prefix,target.length-suffix))
    }
    fun merge(base: String,local: String,remote: String): String? {
        if(local==remote) return local
        if(local==base) return remote
        if(remote==base) return local
        val a=change(base,local);val b=change(base,remote)
        if(a.start==b.start || !(a.end<=b.start || b.end<=a.start)) return null
        var result=base
        listOf(a,b).sortedByDescending {it.start}.forEach {result=result.replaceRange(it.start,it.end,it.replacement)}
        return result
    }
}
