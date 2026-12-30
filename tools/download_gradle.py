"""Download Gradle via Python's configured networking, verify official checksum, extract locally."""
from pathlib import Path
import hashlib
import urllib.request
import zipfile
from paths import ANDROID_TOOLS
root = Path(__file__).resolve().parents[1]
tools = ANDROID_TOOLS
archive = tools / 'gradle.zip'
if not archive.exists():
    urllib.request.urlretrieve('https://services.gradle.org/distributions/gradle-8.9-bin.zip', str(archive))
props = (root / 'gradle/wrapper/gradle-wrapper.properties').read_text()
expected = next(line.split('=', 1)[1] for line in props.splitlines() if line.startswith('distributionSha256Sum='))
assert hashlib.sha256(archive.read_bytes()).hexdigest() == expected
with zipfile.ZipFile(str(archive)) as z:
    z.extractall(str(tools))
print('Verified and extracted Gradle 8.9')
