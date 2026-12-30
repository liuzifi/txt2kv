"""Finish SDK metadata and record acceptance from the official SDK manifest for local build."""
from pathlib import Path
import hashlib
import urllib.request
import xml.etree.ElementTree as ET
from paths import ANDROID_TOOLS
root=Path(__file__).resolve().parents[1]
sdk=ANDROID_TOOLS/'android-sdk'
xml=ET.fromstring(urllib.request.urlopen('https://dl.google.com/android/repository/repository2-1.xml',timeout=60).read())
licenses={node.attrib['id']:node.text for node in xml if node.tag.endswith('license')}
for package,folder in [('platforms;android-35','platforms/android-35'),('build-tools;35.0.0','build-tools/35.0.0'),('platform-tools','platform-tools')]:
    node=next(n for n in xml if n.tag.endswith('remotePackage') and n.attrib.get('path')==package)
    destination=sdk/folder
    if not (destination/'source.properties').exists():
        print('Not yet downloaded:',package)
        continue
    local=ET.Element('localPackage',{'path':package,'obsolete':'false'})
    for child in node:
        if not child.tag.endswith('archives'):
            local.append(child)
    (destination/'package.xml').write_bytes(ET.tostring(local,encoding='utf-8',xml_declaration=True))
print('Metadata generated for downloaded SDK packages')
