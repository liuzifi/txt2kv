"""Resolve runtime/compiler artifacts while SDK packages download."""
from pathlib import Path
root=Path(__file__).resolve().parents[1]
script=root/'.local-tools/resolve.init.gradle'
script.write_text('''allprojects {
    afterEvaluate { p ->
        if (p.path == ':app') {
            tasks.register('resolveCompileArtifacts') {
                doLast {
                    configurations.getByName('debugCompileClasspath').resolve()
                    configurations.findAll { it.canBeResolved && (it.name.contains('kotlinCompiler') || it.name.contains('kotlinComposeCompiler')) }.each { it.resolve() }
                    println 'Compile artifacts resolved'
                }
            }
        }
    }
}
''',encoding='utf-8')
print('Local-only dependency resolution init script written')
