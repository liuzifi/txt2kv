package app.text2kv

import app.text2kv.editor.*
import org.junit.Assert.*
import org.junit.Test

class FeatureGapTest {
    @Test fun multilineWrapPreservesPrefixesWhitespaceAndSelection() {
        val source="  > - [x] 甲  \n\n2. 乙\n尾"
        val end=source.indexOf("尾")
        val edit=Formatting.wrap(source,0,end,"**")
        assertEquals("  > - [x] **甲**  \n\n2. **乙**\n尾",edit.text)
        assertEquals(0,edit.start)
        assertEquals(edit.text.indexOf("尾"),edit.end)
        assertEquals(source,Formatting.wrap(edit.text,edit.start,edit.end,"**").text)
    }
    @Test fun partialFirstLineDoesNotInventPrefix() {
        val source="abc 甲\n> 乙  "
        val edit=Formatting.wrap(source,4,source.length,"==")
        assertEquals("abc ==甲==\n> ==乙==  ",edit.text)
    }
    @Test fun singleWrapKeepsOuterSpacesAndToggles() {
        val edit=Formatting.wrap("  甲  ",0,5,"~~")
        assertEquals("  ~~甲~~  ",edit.text)
        assertEquals(Edit("  甲  ",2,3),Formatting.wrap(edit.text,edit.start,edit.end,"~~"))
    }
    @Test fun caretWrapSelectsAsciiWordAndWhitespaceInsertsPair() {
        assertEquals(Edit("**hello**",2,7),Formatting.wrap("hello",2,2,"**"))
        assertEquals(Edit("  ====",4),Formatting.wrap("  ",0,2,"=="))
    }
    @Test fun italicDoesNotRemoveBold() {
        assertEquals("***甲***",Formatting.wrap("**甲**",2,3,"*").text)
    }
    @Test fun colorReplacesSelectedExistingWrapper() {
        val edit=Formatting.color(" [red]甲[/red] ",0,14,"blue")
        assertEquals(" [blue]甲[/blue] ",edit.text)
        assertEquals("甲",edit.text.substring(edit.start,edit.end))
        assertEquals(" 甲 ",Formatting.color(edit.text,edit.start,edit.end,"blue").text)
    }
    @Test fun colorReplacesWrapperOutsideSelection() {
        assertEquals(Edit("[purple]甲[/purple]",8,9),Formatting.color("[red]甲[/red]",5,6,"purple"))
    }
    @Test fun mixedMultilineWrapDoesNotAccidentallyStrip() {
        assertEquals("****甲****\n**乙**",Formatting.wrap("**甲**\n乙",0,7,"**").text)
    }
    @Test fun inlineCodeWithBacktickUsesLongDelimiter() {
        assertEquals("`` a`b ``",Formatting.command("a`b",0,3,"行内代码").text)
    }
    @Test fun nestedContinuationAppendsAfterLineAndSetsCaretInside() {
        val source="- [x] [red]**甲乙**[/red]\n后"
        val edit=Formatting.newline(source,source.indexOf('乙'))
        assertEquals("- [x] [red]**甲乙**[/red]\n- [ ] [red]****[/red]\n后",edit.text)
        assertEquals(edit.text.indexOf("****")+2,edit.start)
        assertEquals(edit.start,edit.end)
    }
    @Test fun codeContinuationIgnoresFormattingInsideCode() {
        assertEquals(Formatting.Inline("`","`"),Formatting.inlineContinuation("`**甲","乙**`"))
    }
    @Test fun continuationRejectsUnpairedAndSpaceSeparatedMarks() {
        assertNull(Formatting.inlineContinuation("a == b"," c == d"))
        assertNull(Formatting.inlineContinuation("**甲","乙"))
        assertNull(Formatting.inlineContinuation("* item"," next"))
        assertEquals(Formatting.Inline("*","*"),Formatting.inlineContinuation("* *甲","乙*"))
    }
    @Test fun quoteContinuationKeepsIndentButDropsQuoteMarker() {
        assertEquals("  > 甲\n  ",Formatting.newline("  > 甲",5).text)
    }
    @Test fun orderedContinuationPreservesSpacingAndHandlesLargeNumber() {
        assertEquals("999999999999.  甲\n1000000000000.  ",Formatting.newline("999999999999.  甲",16).text)
    }
    @Test fun taskRenderingIsReadOnlyNestedAndLeavesCodeAlone() {
        val dom=org.jsoup.Jsoup.parse(Markdown.html("- [ ] **待办**\n  - [X] 完成\n\n```\n- [ ] code\n```\n\n[x] plain",false,16))
        val checks=dom.select("input[type=checkbox]")
        assertEquals(2,checks.size)
        assertTrue(checks.all {it.hasAttr("disabled")})
        assertFalse(checks[0].hasAttr("checked"))
        assertTrue(checks[1].hasAttr("checked"))
        assertEquals("- [ ] code\n",dom.selectFirst("pre code")!!.wholeText())
        assertTrue(dom.body().text().contains("[x] plain"))
    }
    @Test fun codeBlocksUseParserAndPreserveExactCopyText() {
        val blocks=Markdown.codeBlocks("~~~kotlin\na<&\n\n~~~\n\n    indented\n\n`inline`\n\n> ```js\n> alert(1)\n> ```")
        assertEquals(listOf(Markdown.CodeBlock("kotlin","a<&\n\n"),Markdown.CodeBlock("","indented\n"),Markdown.CodeBlock("js","alert(1)\n")),blocks)
    }
    @Test fun searchRangesAreLiteralCaseInsensitiveAndUtf16Safe() {
        val text="😀 Ab a.b AB"
        assertEquals(listOf(3..4,6..8,10..11),SearchText.ranges(text,"ab a.b"))
        assertEquals(listOf("工作","AB"),SearchText.terms("tag:工作 AB"))
        assertTrue(SearchText.ranges(text,"").isEmpty())
        assertEquals("😀 Ab a.b AB",SearchText.excerpt(text,"AB"))
    }
    @Test fun pinyinBoundaryMappingMatchesReferenceAndRetainsEveryLatinLetter() {
        val collator=java.text.Collator.getInstance(java.util.Locale.CHINA)
        assertEquals("abc123zwwj",SearchText.initials("ABC123 中文文件😀") {a,b ->collator.compare(a,b)})
        assertEquals("abcdefghjklmnopqrstwxyz",SearchText.initials("啊芭擦搭蛾发噶哈击喀垃妈拿哦啪期然撒塌挖昔压匝") {a,b ->collator.compare(a,b)})
    }
}
