package app.text2kv

import app.text2kv.editor.Markdown
import org.junit.Assert.*
import org.junit.Test

class MarkdownTest {
    @Test fun escapesActiveHtmlAndUnsafeLinks() {
        val html=Markdown.html("<script>alert(1)</script>\n\n[x](javascript:alert(1))",false,16)
        assertFalse(html.contains("<script>"))
        assertFalse(html.contains("href=\"javascript:"))
    }
    @Test fun extensionsLeaveCodeAlone() {
        val html=Markdown.html("[red]hello[/red] ==yes==\n\n```\n[red]code[/red] ==no==\n```",false,16)
        assertTrue(html.contains("class=\"red\""))
        assertTrue(html.contains("<mark>yes</mark>"))
        assertTrue(html.contains("[red]code[/red] ==no=="))
    }
    @Test fun tableAndFoldUseLocalRenderer() {
        val html=Markdown.html("+++ title\n\n|a|b|\n|-|-|\n|1|2|",false,16)
        assertTrue(html.contains("<details>"))
        assertTrue(html.contains("<table>"))
    }
}
