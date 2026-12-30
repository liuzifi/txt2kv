"""Run local Gradle using Python-detected OS proxy without exposing proxy credentials."""
from pathlib import Path
import os
import subprocess
import sys
import tempfile
import urllib.request
import urllib.parse
from paths import ANDROID_HOME, GRADLE_HOME, GRADLE_LIB, JAVA_HOME
root=Path(__file__).resolve().parents[1]
env=os.environ.copy()
env['JAVA_HOME']=str(JAVA_HOME)
env['GRADLE_USER_HOME']=str(GRADLE_HOME)
env['ANDROID_HOME']=str(ANDROID_HOME)
env['ANDROID_SDK_ROOT']=str(ANDROID_HOME)
args=[]
proxy=urllib.request.getproxies().get('https')
if proxy:
    parsed=urllib.parse.urlparse(proxy if '://' in proxy else 'http://'+proxy)
    if parsed.username or parsed.password:
        raise SystemExit('Authenticated proxy is not passed on command line')
    for protocol in ['http','https']:
        args+=['-D'+protocol+'.proxyHost='+parsed.hostname,'-D'+protocol+'.proxyPort='+str(parsed.port or 80)]
    print('Using configured OS proxy (address omitted)',flush=True)
command=[str(JAVA_HOME/'bin/java.exe')]+args+['-cp',str(GRADLE_LIB/'gradle-launcher-8.9.jar'),'org.gradle.launcher.GradleMain','--no-daemon','--console=plain']+sys.argv[1:]
log=Path(tempfile.gettempdir())/'txt2kv-build.log'
with log.open('w',encoding='utf-8') as stream:
    result=subprocess.run(command,cwd=str(root),env=env,stdout=stream,stderr=subprocess.STDOUT)
print('Gradle exit',result.returncode)
print(log.read_text(encoding='utf-8',errors='replace')[-16000:])
sys.exit(result.returncode)
