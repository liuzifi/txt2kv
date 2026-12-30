"""Compile and run SDK-independent Kotlin tests using the isolated Gradle compiler."""
from pathlib import Path
import os
import subprocess
import tempfile
import urllib.request
from paths import ANDROID_TOOLS
root=Path(__file__).resolve().parents[1]
lib=ANDROID_TOOLS/'gradle-8.9/lib'
java=ANDROID_TOOLS/'jdk-17.0.9-lite/bin/java.exe'
work=Path(tempfile.gettempdir())/'txt2kv-pure-tests'
deps=work/'test-deps'
deps.mkdir(parents=True,exist_ok=True)
coordinates=[('junit','junit','4.13.2'),('org.hamcrest','hamcrest-core','1.3'),('org.commonmark','commonmark','0.24.0'),('org.commonmark','commonmark-ext-gfm-tables','0.24.0'),('org.commonmark','commonmark-ext-gfm-strikethrough','0.24.0'),('org.commonmark','commonmark-ext-autolink','0.24.0'),('org.nibor.autolink','autolink','0.11.0'),('org.jsoup','jsoup','1.18.3')]
for group,artifact,version in coordinates:
    path=deps/(artifact+'-'+version+'.jar')
    if not path.exists():
        urllib.request.urlretrieve('https://repo.maven.apache.org/maven2/'+group.replace('.','/')+'/'+artifact+'/'+version+'/'+path.name,str(path))
classpath=os.pathsep.join(str(p) for p in list(deps.glob('*.jar'))+[lib/'kotlin-stdlib-1.9.23.jar',lib/'annotations-24.0.1.jar'])
compiler=os.pathsep.join(str(p) for p in lib.glob('*.jar'))
output=work/'pure-tests'
output.mkdir(parents=True,exist_ok=True)
sources=[root/"app/src/main/java/app/text2kv/data/DocumentNames.kt",root/"app/src/main/java/app/text2kv/data/SyncPolicy.kt",root/'app/src/main/java/app/text2kv/editor/Formatting.kt',root/'app/src/main/java/app/text2kv/editor/Markdown.kt',root/'app/src/main/java/app/text2kv/editor/ThreeWayMerge.kt',root/'app/src/main/java/app/text2kv/editor/SearchText.kt']+[p for p in (root/'app/src/test/java/app/text2kv').glob('*Test.kt') if not p.name.endswith('UiTest.kt') and p.name != 'InvariantPropertyTest.kt']
command=[str(java),'-cp',compiler,'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler','-no-stdlib','-no-reflect','-jvm-target','17','-classpath',classpath,'-d',str(output)]+[str(p) for p in sources]
result=subprocess.run(command,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
print(result.stdout.decode('utf-8',errors='replace'))
if result.returncode: raise SystemExit(result.returncode)
result=subprocess.run([str(java),'-cp',str(output)+os.pathsep+classpath,'org.junit.runner.JUnitCore','app.text2kv.FormattingTest','app.text2kv.MarkdownTest','app.text2kv.ThreeWayMergeTest','app.text2kv.FeatureGapTest','app.text2kv.SyncPolicyTest','app.text2kv.DocumentNamesTest'],stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
print(result.stdout.decode('utf-8',errors='replace'))
raise SystemExit(result.returncode)
