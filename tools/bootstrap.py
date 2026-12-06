"""Fetch verified Gradle wrapper and inspect official toolchain requirements. No credentials."""
import hashlib
import pathlib
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]

def fetch(url):
    with urllib.request.urlopen(url, timeout=60) as response:
        return response.read()

def main():
    wrapper = ROOT / 'gradle/wrapper'
    wrapper.mkdir(parents=True, exist_ok=True)
    checksum = fetch('https://services.gradle.org/distributions/gradle-8.9-bin.zip.sha256').decode().strip()
    jar = fetch('https://raw.githubusercontent.com/gradle/gradle/v8.9.0/gradle/wrapper/gradle-wrapper.jar')
    jar_checksum = fetch('https://services.gradle.org/distributions/gradle-8.9-wrapper.jar.sha256').decode().strip()
    assert hashlib.sha256(jar).hexdigest() == jar_checksum, 'Wrapper checksum mismatch'
    (wrapper / 'gradle-wrapper.jar').write_bytes(jar)
    (wrapper / 'gradle-wrapper.properties').write_text('distributionBase=GRADLE_USER_HOME\ndistributionPath=wrapper/dists\ndistributionUrl=https\\://services.gradle.org/distributions/gradle-8.9-bin.zip\ndistributionSha256Sum=' + checksum + '\nnetworkTimeout=60000\nvalidateDistributionUrl=true\nzipStoreBase=GRADLE_USER_HOME\nzipStorePath=wrapper/dists\n', encoding='utf-8')
    for name in ['gradlew', 'gradlew.bat']:
        (ROOT / name).write_bytes(fetch('https://raw.githubusercontent.com/gradle/gradle/v8.9.0/' + name))
    print('Gradle 8.9 wrapper verified:', jar_checksum)
    for url in ['https://developer.android.com/build/releases/past-releases/agp-8-7-0-release-notes', 'https://kotlinlang.org/docs/gradle-configure-project.html', 'https://developer.android.com/develop/ui/compose/compiler']:
        data = fetch(url).decode('utf-8', errors='replace')
        print(url, 'downloaded', len(data), 'characters')
        print('Requirement markers:', {s: s in data for s in ['8.9', '17', '35', '2.0.21', 'Compose Compiler Gradle plugin']})

if __name__ == '__main__':
    main()
