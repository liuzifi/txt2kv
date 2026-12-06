package app.text2kv

import app.text2kv.data.DocumentNames
import org.junit.Assert.*
import org.junit.Test

class DocumentNamesTest {
    @Test fun trimsBeforeValidation() { assertEquals("文档",DocumentNames.normalize("  文档  ")) }
    @Test fun blankRejected() { assertThrows(IllegalArgumentException::class.java) {DocumentNames.normalize(" \n ")} }
    @Test fun reservedNamesRejectedAfterTrim() {
        listOf("share_x","folder_x","fdoc_x","hist_x","__t2kv_settings","abc/share").forEach { name ->
            assertThrows(IllegalArgumentException::class.java) {DocumentNames.normalize(" $name ")}
        }
    }
    @Test fun nulAndTooLongRejected() {
        listOf("a\u0000b","a".repeat(513)).forEach {name->assertThrows(IllegalArgumentException::class.java) {DocumentNames.normalize(name)}}
    }
    @Test fun maxLengthAndUnicodeAllowed() { assertEquals(512,DocumentNames.normalize("文".repeat(512)).length) }
    @Test fun occupiedLocalNameRejected() { assertThrows(IllegalArgumentException::class.java) {DocumentNames.requireAvailable("目标",listOf("目标" to null))} }
    @Test fun occupiedRemoteNameRejected() { assertThrows(IllegalArgumentException::class.java) {DocumentNames.requireAvailable("旧远端名",listOf("新本地名" to "旧远端名"))} }
    @Test fun emptyDirectoryAndDifferentNamesAllowed() { DocumentNames.requireAvailable("目标",emptyList());DocumentNames.requireAvailable("目标",listOf("其他" to "旧名")) }
}
