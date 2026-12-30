"""Optional isolated JDK 17 bootstrap for this legacy Windows host. Never modifies system PATH."""
from pathlib import Path
import urllib.request
import zipfile
import subprocess
from paths import ANDROID_TOOLS
root = Path(__file__).resolve().parents[1]
tools = ANDROID_TOOLS
tools.mkdir(parents=True, exist_ok=True)
url = 'https://download.bell-sw.com/java/17.0.9+11/bellsoft-jdk17.0.9+11-windows-amd64-lite.zip'
archive = tools / 'jdk.zip'
try:
    if not archive.exists():
        urllib.request.urlretrieve(url, str(archive))
    with zipfile.ZipFile(str(archive)) as z:
        z.extractall(str(tools))
    java = next(tools.glob('*/bin/java.exe'))
    print('JDK extracted; executing version probe')
    result = subprocess.run([str(java), '-version'], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    print(result.stdout.decode('utf-8', errors='replace'))
    print('Java exit:', result.returncode)
except Exception as e:
    print(type(e).__name__, str(e))
