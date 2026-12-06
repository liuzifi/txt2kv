package app.text2kv

import app.text2kv.editor.*
import org.junit.Assert.*
import org.junit.Test

class FormattingTest {
    @Test fun wrapPreservesUnicodeSelectionAndToggles() {
        val original="前文😀你好后文"
        val edit=Formatting.wrap(original,4,6,"**")
        assertEquals("前文😀**你好**后文",edit.text)
        assertEquals(original,Formatting.wrap(edit.text,edit.start,edit.end,"**").text)
    }
    @Test fun listsToggleAndRenumberMultilineSelection() {
        val result=Formatting.command("甲\n乙\n丙",0,5,"有序")
        assertEquals("1. 甲\n2. 乙\n3. 丙",result.text)
        assertEquals("甲\n乙\n丙",Formatting.command(result.text,0,result.text.length,"有序").text)
    }
    @Test fun trailingNewlineDoesNotFormatNextLine() {
        assertEquals("- a\nb",Formatting.command("a\nb",0,2,"无序").text)
    }
    @Test fun newlineContinuesOrderedTasksAtCaret() {
        assertEquals("9. [x] test\n10. [ ] ",Formatting.newline("9. [x] test",11).text)
        assertEquals("- ab\n- cd",Formatting.newline("- abcd",4).text)
    }
    @Test fun tableHasBoundedDimensions() {
        val lines=Formatting.table(3,2).lines()
        assertEquals(4,lines.size)
        assertEquals("| --- | --- |",lines[1])
    }
    @Test fun replacementSupportsGroupsAndLiteralDollar() {
        val result=FindReplace.replace("a12 b34","([a-z])(\\d+)","$2-$1-$$",FindOptions(regex=true))
        assertEquals("12-a-$ 34-b-$",result)
    }
    @Test fun wholeWordUsesUnicodeBoundaries() {
        assertEquals(1,FindReplace.matches("猫 猫咪","猫",FindOptions(wholeWord=true)).size)
    }
    @Test fun zeroLengthRegexDoesNotLoop() {
        assertTrue(FindReplace.matches("abc","^|$",FindOptions(regex=true)).isEmpty())
    }
    @Test(expected=IllegalArgumentException::class) fun badRegexIsVisibleError() {
        FindReplace.matches("abc","[",FindOptions(regex=true))
    }
    @Test fun singleReplaceDoesNotChangeOtherMatches() {
        assertEquals("a x a",FindReplace.replace("a a a","a","x",FindOptions(),1))
    }
}
