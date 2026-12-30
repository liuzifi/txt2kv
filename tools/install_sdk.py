"""Install only the SDK packages needed by this project, from official repository manifests."""
from pathlib import Path
import hashlib
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from paths import ANDROID_TOOLS
root=Path(__file__).resolve().parents[1]
tools=ANDROID_TOOLS
sdk=tools/'android-sdk'
sdk.mkdir(exist_ok=True)
def install(manifest,package,destination):
    xml=ET.fromstring(urllib.request.urlopen(manifest,timeout=60).read())
    node=next(n for n in xml if n.tag.endswith('remotePackage') and n.attrib.get('path')==package)
    archives=next(n for n in node if n.tag.endswith('archives'))
    choices=[]
    for archive in archives:
        fields={n.tag.split('}')[-1]:n for n in archive}
        if 'host-os' not in fields or fields['host-os'].text=='windows':
            complete=fields['complete']
            choices.append({n.tag.split('}')[-1]:n.text for n in complete})
    assert choices,package
    entry=choices[0]
    url='https://dl.google.com/android/repository/'+entry['url']
    archive=tools/Path(entry['url']).name
    if not archive.exists(): urllib.request.urlretrieve(url,str(archive))
    digest=hashlib.sha1(archive.read_bytes()).hexdigest()
    assert digest==entry['checksum'],package+' SDK checksum mismatch'
    destination=sdk/destination
    destination.mkdir(parents=True,exist_ok=True)
    with zipfile.ZipFile(str(archive)) as z:
        names=z.namelist()
        prefix=names[0].split('/')[0]+'/'
        for info in z.infolist():
            if not info.filename.startswith(prefix) or info.is_dir(): continue
            relative=info.filename[len(prefix):]
            path=destination/relative
            path.parent.mkdir(parents=True,exist_ok=True)
            path.write_bytes(z.read(info))
    print('Installed verified',package,flush=True)
for package,destination in [('platforms;android-35','platforms/android-35'),('build-tools;35.0.0','build-tools/35.0.0'),('platform-tools','platform-tools')]:
    install('https://dl.google.com/android/repository/repository2-1.xml',package,destination)
licenses=sdk/'licenses'
licenses.mkdir(exist_ok=True)
# Android SDK license acceptance is left to sdkmanager/user; this installer does not synthesize license files.
print('SDK packages extracted; Gradle will report if license acceptance is needed')
