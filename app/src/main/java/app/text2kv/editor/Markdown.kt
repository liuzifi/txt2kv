package app.text2kv.editor

import org.commonmark.parser.Parser
import org.commonmark.renderer.html.HtmlRenderer
import org.commonmark.ext.gfm.tables.TablesExtension
import org.commonmark.ext.gfm.strikethrough.StrikethroughExtension
import org.commonmark.ext.autolink.AutolinkExtension
import org.jsoup.Jsoup
import org.jsoup.safety.Safelist

object Markdown {
    private val extensions=listOf(TablesExtension.create(),StrikethroughExtension.create(),AutolinkExtension.create())
    private val parser=Parser.builder().extensions(extensions).build()
    private val renderer=HtmlRenderer.builder().extensions(extensions).escapeHtml(true).sanitizeUrls(true).build()
    data class CodeBlock(val language: String,val content: String)
    fun codeBlocks(text: String): List<CodeBlock> {
        val result=mutableListOf<CodeBlock>()
        fun visit(node: org.commonmark.node.Node) {
            when(node) {
                is org.commonmark.node.FencedCodeBlock -> result.add(CodeBlock(node.info.orEmpty().substringBefore(' '),node.literal))
                is org.commonmark.node.IndentedCodeBlock -> result.add(CodeBlock("",node.literal))
            }
            var child=node.firstChild
            while(child!=null) {visit(child);child=child.next}
        }
        visit(parser.parse(text)); return result
    }
    fun html(text: String, dark: Boolean, size: Int): String {
        val raw=renderer.render(parser.parse(text))
        val dom=Jsoup.parseBodyFragment(raw)
        val colors=mapOf("red" to "#e53935","blue" to "#1e88e5","green" to "#2e7d32","yellow" to "#f9a825","orange" to "#ef6c00","purple" to "#8e24aa","gray" to "#757575")
        // Work on text nodes only: extensions cannot alter fenced or inline code, URLs or attributes.
        fun extend(node: org.jsoup.nodes.Node) {
            if(node is org.jsoup.nodes.Element && node.normalName() in listOf("code","pre")) return
            for(child in node.childNodes().toList()) {
                if(child is org.jsoup.nodes.TextNode) {
                    val source=org.jsoup.nodes.Entities.escape(child.wholeText)
                    var changed=source.replace(Regex("==([^\\n]+?)=="),"<mark>$1</mark>")
                    colors.keys.forEach { color -> changed=changed.replace(Regex("\\[$color](.*?)\\[/$color]"),"<span class=\"$color\">$1</span>") }
                    if(changed!=source) { child.before(changed); child.remove() }
                } else extend(child)
            }
        }
        extend(dom.body())
        // Disabled native checkboxes are semantic, read-only task state; no script bridge.
        dom.select("li").forEach { li ->
            val container=li.children().firstOrNull()?.takeIf {it.normalName()=="p"} ?: li
            val first=container.childNodes().firstOrNull() as? org.jsoup.nodes.TextNode
            if(first!=null) {
                val match=Regex("^\\[([ xX])]\\s+").find(first.wholeText)
                if(match!=null) {
                    first.text(first.wholeText.substring(match.value.length))
                    val checkbox=org.jsoup.nodes.Element("input").attr("type","checkbox").attr("disabled","").attr("aria-label",if(match.groupValues[1]==" ") "未完成任务" else "已完成任务")
                    if(match.groupValues[1]!=" ") checkbox.attr("checked","")
                    first.before(checkbox);li.addClass("task-item")
                }
            }
        }
        dom.select("p").toList().filter { it.text().startsWith("+++ ") }.forEach { p ->
            val details=org.jsoup.nodes.Element("details"); details.appendElement("summary").text(p.text().removePrefix("+++ "))
            var next=p.nextElementSibling()
            while(next!=null && !next.tagName().matches(Regex("h[1-6]")) && !next.text().startsWith("+++ ")) { val following=next.nextElementSibling(); details.appendChild(next); next=following }
            p.replaceWith(details)
        }
        val safe=Safelist.relaxed().addTags("mark","details","summary","span","input").addAttributes("span","class").addAttributes("li","class").addAttributes("input","type","disabled","checked","aria-label").addProtocols("a","href","https","http","mailto").addProtocols("img","src","https").removeProtocols("img","src","http")
        val body=Jsoup.clean(dom.body().html(),safe)
        return """<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https:; style-src 'unsafe-inline'; script-src 'none';"><style>
            body{font-family:sans-serif;font-size:${size}px;line-height:1.65;padding:12px;overflow-wrap:anywhere;background:${if(dark) "#14171c" else "#ffffff"};color:${if(dark) "#e4e6ec" else "#20242b"}} img{max-width:100%;height:auto}pre,table{display:block;overflow-x:auto}pre,code{background:${if(dark) "#252b34" else "#eef2f7"};padding:4px;border-radius:4px}pre{padding:12px}th,td{padding:8px;border:1px solid #8893a0}blockquote{border-left:3px solid #1764c0;padding-left:12px}a,summary{color:#428bdf}mark{background:#ffe680;color:#202020}${colors.entries.joinToString("") { ".${it.key}{color:${it.value}}" }}
            .task-item{list-style:none}.task-item input{margin-inline-end:8px;opacity:1}
            </style></head><body>$body</body></html>""".trimIndent()
    }
}
