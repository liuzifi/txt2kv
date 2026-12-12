"""Source-only guardrails for batch actions; does not invoke Gradle or compile Kotlin."""
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
FILES = [
    "app/src/main/java/app/text2kv/data/BatchActions.kt",
    "app/src/main/java/app/text2kv/data/Repository.kt",
    "app/src/main/java/app/text2kv/ui/BatchActions.kt",
    "app/src/main/java/app/text2kv/ui/AppScreen.kt",
    "app/src/testDebug/java/app/text2kv/RepositorySyncTest.kt",
    "app/src/testDebug/java/app/text2kv/DocumentOrganizationUiTest.kt",
]
# Strip comments and literals before checking delimiters. This is deliberately not a Kotlin parser.
LITERALS = re.compile(r'/\*.*?\*/|//[^\n]*|""".*?"""|"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'', re.S)
for name in FILES:
    text = (ROOT / name).read_text(encoding="utf-8")
    stack = []
    for char in LITERALS.sub("", text):
        if char in "({[":
            stack.append(char)
        elif char in ")}]":
            assert stack and stack.pop() == dict(zip(")}]", "({["))[char], name
    assert not stack, (name, stack)
    assert "<<<<<<<" not in text and ">>>>>>>" not in text, name
    print("Source structure OK:", name)
repo = (ROOT / FILES[1]).read_text(encoding="utf-8")
ui = (ROOT / FILES[3]).read_text(encoding="utf-8")
assert "check(d == prepared)" in repo
assert "content=d.content,source=\"删除恢复副本\"" in repo
assert "Backup.encode(docs, folders).also { Backup.parse(it) }" in repo
assert "key(settings.account)" in ui
assert "if(selectionMode) toggleSelection" in ui
assert "if(selection.isNotEmpty()) toggleSelection" not in ui
assert 'ActivityResultContracts.CreateDocument("application/json")' in ui
assert "selection=selection-id" in ui
print("Batch source guardrails PASS; Kotlin compilation and runtime tests were NOT run.")
