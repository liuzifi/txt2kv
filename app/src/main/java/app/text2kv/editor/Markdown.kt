package app.text2kv.editor

import org.commonmark.parser.Parser
import org.commonmark.renderer.html.HtmlRenderer
import org.commonmark.ext.gfm.tables.TablesExtension
import org.commonmark.ext.gfm.strikethrough.StrikethroughExtension
import org.commonmark.ext.autolink.AutolinkExtension
import org.jsoup.Jsoup
import org.jsoup.nodes.Entities
import org.jsoup.safety.Cleaner
import org.jsoup.safety.Safelist

object Markdown {
    private val extensions=listOf(TablesExtension.create(),StrikethroughExtension.create(),AutolinkExtension.create())
    private val parser=Parser.builder().extensions(extensions).build()
    private val renderer=HtmlRenderer.builder().extensions(extensions).escapeHtml(true).sanitizeUrls(true).build()
    private val colors=linkedMapOf("red" to "#e53935","blue" to "#1e88e5","green" to "#2e7d32","yellow" to "#f9a825","orange" to "#ef6c00","purple" to "#8e24aa","gray" to "#757575")
    private val colorPatterns=colors.keys.associateWith { Regex("\\[$it](.*?)\\[/$it]") }
    private val markPattern=Regex("==([^\\n]+?)==")
    private val taskPattern=Regex("^\\[([ xX])]\\s+")
    private val headingTag=Regex("h[1-6]")
    private val fastPathBlockers=listOf("==","+++ ","[ ]","[x]","[X]")+colors.keys.map { "[$it]" }
    private val safelist=Safelist.relaxed().addTags("mark","details","summary","span","input").addAttributes("span","class").addAttributes("li","class").addAttributes("input","type","disabled","checked","aria-label").addProtocols("a","href","https","http","mailto").addProtocols("img","src","https").removeProtocols("img","src","http")
    data class CodeBlock(val language: String,val content: String)
    data class Rendered(val html: String,val blocks: List<CodeBlock>)
    private fun codeBlocks(root: org.commonmark.node.Node): List<CodeBlock> {
        val result=mutableListOf<CodeBlock>()
        fun visit(node: org.commonmark.node.Node) {
            when(node) {
                is org.commonmark.node.FencedCodeBlock -> result.add(CodeBlock(node.info.orEmpty().substringBefore(' '),node.literal))
                is org.commonmark.node.IndentedCodeBlock -> result.add(CodeBlock("",node.literal))
            }
            var child=node.firstChild
            while(child!=null) {visit(child);child=child.next}
        }
        visit(root);return result
    }
    fun codeBlocks(text: String): List<CodeBlock> = codeBlocks(parser.parse(text))
    fun render(text: String,dark: Boolean,size: Int): Rendered {
        val root=parser.parse(text)
        return Rendered(html(root,text,dark,size),codeBlocks(root))
    }
    fun html(text: String,dark: Boolean,size: Int): String = html(parser.parse(text),text,dark,size)
    private fun html(root: org.commonmark.node.Node,text: String,dark: Boolean,size: Int): String {
        val raw=renderer.render(root)
        // Links and images always pass through Jsoup so the safelist validates every protocol;
        // renderer sanitizeUrls alone still allows data: links and http: images.
        val hasLinkOrImage=raw.contains("<a") || raw.contains("<img")
        val body=if(fastPathBlockers.none { text.contains(it) } && !hasLinkOrImage) raw else sanitize(raw,text)
        return """<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https:; style-src 'unsafe-inline'; script-src 'none';"><style>
            body{font-family:sans-serif;font-size:${size}px;line-height:1.65;padding:12px;overflow-wrap:anywhere;background:${if(dark) "#14171c" else "#ffffff"};color:${if(dark) "#e4e6ec" else "#20242b"}} img{max-width:100%;height:auto}pre,table{display:block;overflow-x:auto}pre,code{background:${if(dark) "#252b34" else "#eef2f7"};padding:4px;border-radius:4px}pre{padding:12px}th,td{padding:8px;border:1px solid #8893a0}blockquote{border-left:3px solid #1764c0;padding-left:12px}a,summary{color:#428bdf}mark{background:#ffe680;color:#202020}${colors.entries.joinToString("") { ".${it.key}{color:${it.value}}" }}
            .task-item{list-style:none}.task-item input{margin-inline-end:8px;opacity:1}
            </style></head><body>$body</body></html>""".trimIndent()
    }
    private fun sanitize(raw: String,text: String): String {
        val dom=Jsoup.parseBodyFragment(raw)
        // Work on text nodes only: extensions cannot alter fenced or inline code, URLs or attributes.
        fun extend(node: org.jsoup.nodes.Node) {
            if(node is org.jsoup.nodes.Element && (node.normalName()=="code" || node.normalName()=="pre")) return
            for(child in node.childNodes().toList()) {
                if(child is org.jsoup.nodes.TextNode) {
                    val plain=child.wholeText
                    if(!plain.contains("==") && !plain.contains('[')) continue
                    val source=Entities.escape(plain)
                    var changed=if(source.contains("==")) markPattern.replace(source,"<mark>$1</mark>") else source
                    for((color,pattern) in colorPatterns) {
                        if(changed.contains("[$color]")) changed=pattern.replace(changed,"<span class=\"$color\">$1</span>")
                    }
                    if(changed!=source) { child.before(changed); child.remove() }
                } else extend(child)
            }
        }
        extend(dom.body())
        // Disabled native checkboxes are semantic, read-only task state; no script bridge.
        if(text.contains("[ ]") || text.contains("[x]") || text.contains("[X]")) {
            dom.getElementsByTag("li").forEach { li ->
                val container=li.children().firstOrNull()?.takeIf {it.normalName()=="p"} ?: li
                val first=container.childNodes().firstOrNull() as? org.jsoup.nodes.TextNode
                if(first!=null) {
                    val match=taskPattern.find(first.wholeText)
                    if(match!=null) {
                        first.text(first.wholeText.substring(match.value.length))
                        val checkbox=org.jsoup.nodes.Element("input").attr("type","checkbox").attr("disabled","").attr("aria-label",if(match.groupValues[1]==" ") "未完成任务" else "已完成任务")
                        if(match.groupValues[1]!=" ") checkbox.attr("checked","")
                        first.before(checkbox);li.addClass("task-item")
                    }
                }
            }
        }
        if(text.contains("+++ ")) {
            dom.getElementsByTag("p").toList().filter { it.text().startsWith("+++ ") }.forEach { p ->
                val details=org.jsoup.nodes.Element("details"); details.appendElement("summary").text(p.text().removePrefix("+++ "))
                var next=p.nextElementSibling()
                while(next!=null && !headingTag.matches(next.tagName()) && !next.text().startsWith("+++ ")) { val following=next.nextElementSibling(); details.appendChild(next); next=following }
                p.replaceWith(details)
            }
        }
        return Cleaner(safelist).clean(dom).body().html()
    }
}
