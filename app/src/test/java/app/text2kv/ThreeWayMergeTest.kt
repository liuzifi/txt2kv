package app.text2kv

import app.text2kv.editor.ThreeWayMerge
import org.junit.Assert.*
import org.junit.Test

class ThreeWayMergeTest {
    @Test fun combinesDisjointEdits() {assertEquals("A\nb\nC",ThreeWayMerge.merge("a\nb\nc","A\nb\nc","a\nb\nC"))}
    @Test fun rejectsOverlappingEdits() {assertNull(ThreeWayMerge.merge("hello","Hallo","Hullo"))}
    @Test fun rejectsCompetingInsertionsAtSamePosition() {assertNull(ThreeWayMerge.merge("ab","axb","ayb"))}
    @Test fun unchangedSideUsesOtherSide() {assertEquals("b",ThreeWayMerge.merge("a","a","b"))}
}
