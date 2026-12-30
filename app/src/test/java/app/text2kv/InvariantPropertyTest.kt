package app.text2kv

import app.text2kv.data.Backup
import app.text2kv.data.Document
import app.text2kv.data.Folder
import app.text2kv.data.Repository
import app.text2kv.data.readLimited
import app.text2kv.editor.Edit
import app.text2kv.editor.FindOptions
import app.text2kv.editor.FindReplace
import app.text2kv.editor.Formatting
import app.text2kv.editor.Markdown
import app.text2kv.editor.SearchText
import app.text2kv.editor.ThreeWayMerge
import app.text2kv.network.Api
import app.text2kv.network.json
import org.json.JSONArray
import org.json.JSONObject
import org.jsoup.Jsoup
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.ByteArrayInputStream
import java.net.URLDecoder
import java.text.Collator
import java.util.Locale
import java.util.Random

/** Deterministic property and exhaustive small-domain checks for pure editor/data logic. */
class InvariantPropertyTest {
    private fun randomText(random: Random, alphabet: String, maxLength: Int): String {
        val symbols = alphabet.codePoints().toArray().map { String(Character.toChars(it)) }
        return buildString {
            repeat(random.nextInt(maxLength + 1)) { append(symbols[random.nextInt(symbols.size)]) }
        }
    }

    private fun combined(a: Int, b: Int): IntRange = if (a <= b) a..b else b..a

    @Test fun wrapIsAnInvolutionAndAlwaysReturnsValidOffsets() {
        val random = Random(0x5A17)
        repeat(3000) {
            val text = randomText(random, "abc12 \n", 24)
            val s = random.nextInt(text.length + 1)
            val t = random.nextInt(text.length + 1)
            for (marker in listOf("**", "==", "~~", "`")) {
                val first = Formatting.wrap(text, s, t, marker)
                assertTrue(first.start in 0..first.end)
                assertTrue(first.end <= first.text.length)
                val second = Formatting.wrap(first.text, first.start, first.end, marker)
                assertEquals("$marker [$s,$t] ${text.replace("\n", "\\n")}", text, second.text)
            }
        }
    }

    @Test fun listAndHeadingCommandsToggleWithoutChangingUnmarkedText() {
        val random = Random(0x1A57)
        val commands = listOf("无序", "有序", "任务", "引用", "H1", "H2", "H6")
        repeat(800) {
            val lines = List(random.nextInt(6)) {
                if (random.nextInt(6) == 0) "" else randomText(random, "abc 12", 8)
            }
            val text = lines.joinToString("\n")
            for (command in commands) {
                val once = Formatting.command(text, 0, text.length, command)
                val twice = Formatting.command(once.text, 0, once.text.length, command)
                assertEquals("$command on ${text.replace("\n", "\\n")}", text, twice.text)
            }
        }
    }

    @Test fun colorCommandTogglesBackForUnmarkedText() {
        val random = Random(0xC0FFEE)
        repeat(1000) {
            val text = randomText(random, "abc 12\n", 20)
            val s = random.nextInt(text.length + 1)
            val t = random.nextInt(text.length + 1)
            val first = Formatting.color(text, s, t, "red")
            val second = Formatting.color(first.text, first.start, first.end, "red")
            assertEquals(text, second.text)
        }
    }

    @Test fun findReplaceRangesAreSortedBoundedAndHonorOptions() {
        val random = Random(0xF1D)
        val queries = listOf("a", "A", "ab", "a.b", "猫", "😀", " ")
        val texts = "aAbB 猫😀.aB"
        repeat(1500) {
            val text = randomText(random, texts, 48)
            val query = queries[random.nextInt(queries.size)]
            for (bits in 0 until 8) {
                val options = FindOptions(regex = false, matchCase = bits and 1 != 0, wholeWord = bits and 2 != 0)
                val found = FindReplace.matches(text, query, options)
                var previousEnd = 0
                for (match in found) {
                    assertTrue(match.start < match.end)
                    assertTrue(match.end <= text.length)
                    assertTrue(match.start >= previousEnd)
                    val actual = text.substring(match.start, match.end)
                    if (options.matchCase) assertEquals(query, actual) else assertTrue(actual.equals(query, ignoreCase = true))
                    assertEquals(actual, match.groups[0])
                    if (options.wholeWord) {
                        val before = text.getOrNull(match.start - 1)
                        val after = text.getOrNull(match.end)
                        assertFalse(before?.isLetterOrDigit() == true || before == '_')
                        assertFalse(after?.isLetterOrDigit() == true || after == '_')
                    }
                    previousEnd = match.end
                }
                val expected = buildString {
                    var cursor = 0
                    for (match in found) {
                        append(text, cursor, match.start)
                        append("X")
                        cursor = match.end
                    }
                    append(text, cursor, text.length)
                }
                assertEquals(expected, FindReplace.replace(text, query, "X", options))
                if (found.isNotEmpty()) {
                    val index = random.nextInt(found.size)
                    val match = found[index]
                    assertEquals(
                        text.substring(0, match.start) + "X" + text.substring(match.end),
                        FindReplace.replace(text, query, "X", options, index)
                    )
                }
                assertTrue(FindReplace.replace(text, "", "X", options) == text)
            }
        }
        val zero = FindReplace.matches("abc", "^|$|a*", FindOptions(regex = true))
        assertTrue(zero.all { it.start < it.end })
    }

    private data class Diff(val start: Int, val end: Int, val replacement: String)

    private fun diff(base: String, target: String): Diff {
        var prefix = 0
        while (prefix < base.length && prefix < target.length && base[prefix] == target[prefix]) prefix++
        var suffix = 0
        while (suffix < base.length - prefix && suffix < target.length - prefix &&
            base[base.length - 1 - suffix] == target[target.length - 1 - suffix]
        ) suffix++
        return Diff(prefix, base.length - suffix, target.substring(prefix, target.length - suffix))
    }

    @Test fun threeWayMergeExhaustiveSmallDomainMatchesSpecification() {
        val strings = buildList {
            for (length in 0..3) {
                for (mask in 0 until (1 shl length)) {
                    add(buildString { for (bit in 0 until length) append(if (mask and (1 shl bit) == 0) 'a' else 'b') })
                }
            }
        }
        var merged = 0
        for (base in strings) for (local in strings) for (remote in strings) {
            val result = ThreeWayMerge.merge(base, local, remote)
            assertEquals("symmetry $base/$local/$remote", result, ThreeWayMerge.merge(base, remote, local))
            if (local == remote) assertEquals(local, result)
            if (local == base) assertEquals(remote, result)
            if (remote == base) assertEquals(local, result)
            if (local != base && remote != base && local != remote) {
                val a = diff(base, local)
                val b = diff(base, remote)
                val disjoint = a.start != b.start && (a.end <= b.start || b.end <= a.start)
                if (disjoint) {
                    assertNotNull("disjoint edits should merge: $base/$local/$remote", result)
                    var expected = base
                    listOf(a, b).sortedByDescending { it.start }.forEach {
                        expected = expected.replaceRange(it.start, it.end, it.replacement)
                    }
                    assertEquals(expected, result)
                    merged++
                } else {
                    assertNull("overlapping edits must conflict: $base/$local/$remote", result)
                }
            }
        }
        assertTrue(merged > 100)
    }

    @Test fun searchRangesAndExcerptObeyBoundsAndMatchTerms() {
        val random = Random(0x5EA2C4)
        val alphabet = "abAB 猫😀.tag:"
        val termPool = listOf("a", "A", "ab", "b", "猫", "😀", ".", "tag:")
        repeat(1200) {
            val text = randomText(random, alphabet, 60)
            val terms = List(1 + random.nextInt(3)) { termPool[random.nextInt(termPool.size)] }
            val query = terms.joinToString(" ")
            val ranges = SearchText.ranges(text, query)
            assertTrue(ranges.zipWithNext().all { (a, b) -> a.first <= b.first })
            for (range in ranges) {
                assertTrue(range.first in text.indices)
                assertTrue(range.last in text.indices)
                assertTrue(range.first <= range.last)
                val piece = text.substring(range.first, range.last + 1)
                assertTrue(piece.isNotEmpty())
                assertTrue(SearchText.terms(query).any { piece.equals(it, ignoreCase = true) })
            }
            if (ranges.isNotEmpty()) {
                val excerpt = SearchText.excerpt(text, query)
                assertFalse(excerpt.contains('\n'))
                val first = ranges.first()
                val piece = text.substring(first.first, first.last + 1)
                assertTrue(excerpt.contains(piece))
                assertTrue(excerpt.length <= 182)
            }
            assertEquals("", SearchText.excerpt(text, ""))
            assertTrue(SearchText.ranges(text, "   ").isEmpty())
        }
    }

    @Test fun initialsPropertyForAsciiAndBoundaryCharacters() {
        val collator = Collator.getInstance(Locale.CHINA)
        val random = Random(0x1A17)
        repeat(1000) {
            val text = randomText(random, "abcXYZ019 中文文件😀-_", 30)
            val result = SearchText.initials(text) { a, b -> collator.compare(a, b) }
            assertTrue(result.length <= text.length)
            assertTrue(result.all { it in 'a'..'z' || it in '0'..'9' })
            val asciiOnly = text.filter { it.code < 128 }
            assertEquals(
                asciiOnly.lowercase(Locale.ROOT).filter { it in 'a'..'z' || it in '0'..'9' },
                SearchText.initials(asciiOnly) { a, b -> collator.compare(a, b) }
            )
        }
        assertEquals("abcdefghjklmnopqrstwxyz", SearchText.initials("啊芭擦搭蛾发噶哈击喀垃妈拿哦啪期然撒塌挖昔压匝") { a, b -> collator.compare(a, b) })
    }

    @Test fun markdownOutputNeverContainsActiveContent() {
        val payloads = listOf(
            "<script>alert(1)</script>",
            "<img src=x onerror=alert(1)>",
            "[x](javascript:alert(1))",
            "![a](http://example.com/x.png)",
            "![b](https://example.com/x.png)",
            "[a](data:text/html,<script>alert(1)</script>)",
            "<a href=\"javascript:alert(1)\">x</a>",
            "<div style=\"background:url(javascript:alert(1))\">hi</div>",
            "[red]x[/red]",
            "==y==",
            "+++ fold\n\nbody",
            "- [ ] task\n- [X] done",
            "```\n<script>alert(1)</script>\n```",
            "abc & < > \" '",
            "[file](file:///etc/passwd)"
        )
        val random = Random(0xBAD5EC)
        val inputs = payloads + List(80) {
            List(1 + random.nextInt(4)) { payloads[random.nextInt(payloads.size)] }.joinToString(if (random.nextBoolean()) "\n" else " ")
        }
        val forbiddenTags = listOf("script", "iframe", "object", "embed", "style", "form", "svg", "math", "link", "meta", "base")
        for (input in inputs) {
            val dark = random.nextBoolean()
            val size = 12 + random.nextInt(20)
            val html = Markdown.html(input, dark, size)
            assertTrue(html.contains("default-src 'none'"))
            assertTrue(html.contains("script-src 'none'"))
            assertTrue(html.contains("img-src https:"))
            assertFalse(html.contains("<script", ignoreCase = true))
            val body = Jsoup.parse(html).body()
            for (tag in forbiddenTags) assertEquals("forbidden <$tag> for $input", 0, body.getElementsByTag(tag).size)
            for (element in body.allElements) {
                for (attribute in element.attributes()) {
                    assertFalse("event attribute ${attribute.key}", attribute.key.startsWith("on", ignoreCase = true))
                    assertFalse("style attribute", attribute.key.equals("style", ignoreCase = true))
                    assertFalse("srcdoc attribute", attribute.key.equals("srcdoc", ignoreCase = true))
                    if (attribute.key == "href") assertTrue("unsafe href '${attribute.value}' for $input", attribute.value.startsWith("http://") || attribute.value.startsWith("https://") || attribute.value.startsWith("mailto:"))
                    if (attribute.key == "src") assertTrue("unsafe src '${attribute.value}' for $input", attribute.value.startsWith("https://"))
                }
            }
        }
    }

    @Test fun markdownTaskCheckboxesStayReadOnlyAndCodeStaysLiteral() {
        val random = Random(0xC0DE)
        repeat(120) {
            val task = if (random.nextBoolean()) "[ ]" else "[X]"
            val content = randomText(random, "abc<>[] -", 40).trimEnd()
            val code = if (content.contains("```")) "plain" else content
            val html = Markdown.html("- $task **item**\n\n```\n$code\n```", false, 16)
            val dom = Jsoup.parse(html)
            val checks = dom.select("input[type=checkbox]")
            assertEquals(1, checks.size)
            assertTrue(checks[0].hasAttr("disabled"))
            assertEquals(task == "[X]", checks[0].hasAttr("checked"))
            val fence = dom.selectFirst("pre code")?.wholeText() ?: ""
            assertEquals("$code\n", fence)
            val blocks = Markdown.codeBlocks("- $task **item**\n\n```\n$code\n```")
            assertEquals(listOf(Markdown.CodeBlock("", "$code\n")), blocks)
        }
    }

    @Test fun backupRoundTripPreservesLoadedDocuments() {
        val random = Random(0xBAC4)
        repeat(80) {
            val folders = List(1 + random.nextInt(3)) { Folder(account = "local", name = "f$it-${random.nextInt(1000)}") }
            val usedNames = mutableSetOf<String>()
            val docs = List(random.nextInt(8)) {
                var name = "doc-${random.nextInt(1_000_000)}"
                while (!usedNames.add(name)) name = "doc-${random.nextInt(1_000_000)}"
                val tags = List(random.nextInt(4)) { "tag${random.nextInt(5)}" }.distinct()
                Document(
                    account = "local",
                    name = name,
                    content = "正文 ${random.nextInt()} 😀\n<script>alert(1)</script>",
                    tags = JSONArray(tags).toString(),
                    folder = if (folders.isNotEmpty() && random.nextBoolean()) folders[random.nextInt(folders.size)].id else "",
                    pinned = random.nextBoolean()
                )
            }
            val encoded = Backup.encode(docs, folders)
            val parsed = Backup.parse(encoded)
            assertEquals(docs.size, parsed.size)
            docs.zip(parsed).forEach { (doc, entry) ->
                assertEquals(doc.name, entry.name)
                assertEquals(doc.content, entry.content)
                assertEquals(doc.tags, entry.tags)
                assertEquals(doc.pinned, entry.pinned)
                assertEquals(folders.find { it.id == doc.folder }?.name ?: "", entry.folder)
            }
        }
        val legacy = JSONObject().put("旧文档", "旧正文").put("second", "two").toString()
        assertEquals(setOf("旧文档" to "旧正文", "second" to "two"), Backup.parse(legacy).map { it.name to it.content }.toSet())
        val reserved = "share_x"
        assertThrows(IllegalArgumentException::class.java) {
            Backup.parse(json("format" to "text2kv", "version" to 1, "documents" to JSONArray().put(json("name" to reserved, "content" to "x"))).toString())
        }
        assertThrows(IllegalArgumentException::class.java) {
            Backup.parse(json("format" to "text2kv", "version" to 2, "documents" to JSONArray()).toString())
        }
        assertThrows(IllegalArgumentException::class.java) {
            Backup.parse(json("a" to 1).toString())
        }
        assertThrows(IllegalArgumentException::class.java) {
            Backup.parse(json("format" to "text2kv", "version" to 1, "documents" to JSONArray().put(json("name" to "重复", "content" to "x")).put(json("name" to "重复", "content" to "y"))).toString())
        }
        assertThrows(IllegalArgumentException::class.java) {
            Backup.parse(json("format" to "text2kv", "version" to 1, "documents" to JSONArray().put(json("name" to "tags", "content" to "x", "tags" to JSONArray().put(1)))).toString())
        }
    }

    @Test fun repositoryNameValidationRejectsReservedAndMalformedNames() {
        val valid = listOf("a", "文档", "a b", "name-with_1.md", "a".repeat(512))
        valid.forEach { Repository.validateName(it) }
        val invalid = listOf("", " ", "\t", "share_x", "folder_x", "fdoc_x", "hist_x", "__t2kv_settings", "a\u0000b", "x/share", "a".repeat(513))
        for (name in invalid) {
            assertThrows("expected rejection for ${name.replace("\u0000", "\\0")}", IllegalArgumentException::class.java) {
                Repository.validateName(name)
            }
        }
    }

    @Test fun readLimitedReturnsExactBytesAndRejectsOversize() {
        val random = Random(0x11A17)
        val limit = 64
        for (size in 0..limit + 1) {
            val bytes = ByteArray(size).also { random.nextBytes(it) }
            val input = ByteArrayInputStream(bytes)
            if (size <= limit) {
                assertTrue(input.readLimited(limit).contentEquals(bytes))
            } else {
                assertThrows(IllegalArgumentException::class.java) { input.readLimited(limit) }
            }
        }
    }

    @Test fun apiNormalizeIsIdempotentAndRejectsUnsafeRoots() {
        val valid = listOf("https://example.com", "https://example.com/", "HTTPS://Example.COM/", " https://example.com ")
        for (value in valid) {
            val normalized = Api.normalize(value)
            assertEquals(normalized, Api.normalize(normalized))
            assertTrue(normalized.startsWith("https://"))
            val uri = java.net.URI(normalized)
            assertTrue(uri.path.isEmpty() || uri.path == "/")
            assertNull(uri.query)
            assertNull(uri.fragment)
            assertNull(uri.userInfo)
        }
        val invalid = listOf("", "http://example.com", "https://user:pass@example.com", "https://example.com/path", "https://example.com/?q=1", "https://example.com/#x", "ftp://example.com", "not a url")
        for (value in invalid) {
            assertThrows(IllegalArgumentException::class.java) { Api.normalize(value) }
        }
    }

    @Test fun apiSegmentRoundTripsAndRemovesDelimiters() {
        val random = Random(0x5E6)
        repeat(1000) {
            val value = randomText(random, "ab /?#+%猫😀.-_", 30)
            val encoded = Api.segment(value)
            assertFalse(encoded.contains('+'))
            assertFalse(encoded.contains(' '))
            assertFalse(encoded.contains('/'))
            assertFalse(encoded.contains('?'))
            assertFalse(encoded.contains('#'))
            assertEquals(value, URLDecoder.decode(encoded, "UTF-8"))
        }
    }

    @Test fun documentedCounterexampleToUnconditionalWrapInvolution() {
        // A single layer inside a wrapped selection is preserved by two toggles.
        val plain = Formatting.wrap("**a", 0, 3, "**")
        assertEquals(Edit("****a**", 2, 5), plain)
        assertEquals("**a", Formatting.wrap(plain.text, plain.start, plain.end, "**").text)
        // Nested outer layers are peeled one per toggle, so unconditional involution is false.
        val first = Formatting.wrap("****a****", 4, 5, "**")
        val second = Formatting.wrap(first.text, first.start, first.end, "**")
        assertEquals("**a**", first.text)
        assertEquals("a", second.text)
        assertTrue(second.text != "****a****")
    }
}
