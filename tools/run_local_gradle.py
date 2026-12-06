"""Run local Gradle using Python-detected OS proxy without exposing proxy credentials."""
from pathlib import Path
import os
import subprocess
import sys
import urllib.request
import urllib.parse
root=Path(__file__).resolve().parents[1]
env=os.environ.copy()
env['JAVA_HOME']=str(root/'.local-tools/jdk-17.0.9-lite')
env['GRADLE_USER_HOME']=str(root/'.local-tools/gradle-home')
env['ANDROID_HOME']=str(root/'.local-tools/android-sdk')
args=[]
proxy=urllib.request.getproxies().get('https')
if proxy:
    parsed=urllib.parse.urlparse(proxy if '://' in proxy else 'http://'+proxy)
    if parsed.username or parsed.password:
        raise SystemExit('Authenticated proxy is not passed on command line')
    for protocol in ['http','https']:
        args+=['-D'+protocol+'.proxyHost='+parsed.hostname,'-D'+protocol+'.proxyPort='+str(parsed.port or 80)]
    print('Using configured OS proxy (address omitted)',flush=True)
command=[str(Path(env['JAVA_HOME'])/'bin/java.exe')]+args+['-cp',str(root/'.local-tools/gradle-8.9/lib/gradle-launcher-8.9.jar'),'org.gradle.launcher.GradleMain','--no-daemon','--console=plain']+sys.argv[1:]
with (root/'.local-tools/build.log').open('w',encoding='utf-8') as log:
    result=subprocess.run(command,cwd=str(root),env=env,stdout=log,stderr=subprocess.STDOUT)
print('Gradle exit',result.returncode)
print((root/'.local-tools/build.log').read_text(encoding='utf-8',errors='replace')[-16000:])
sys.exit(result.returncode)
