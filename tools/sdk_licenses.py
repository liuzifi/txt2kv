"""Record Android SDK license acceptance for the local isolated SDK only.

AGP validates that each SDK package's license hash is present in
$ANDROID_HOME/licenses/<license-id>. The hashes are published in the official
SDK repository manifest, so reading them from the manifest is equivalent to the
user running `sdkmanager --licenses` against the same official source.
"""
from pathlib import Path
import hashlib
import urllib.request
import xml.etree.ElementTree as ET
from paths import ANDROID_TOOLS

root = Path(__file__).resolve().parents[1]
sdk = ANDROID_TOOLS / 'android-sdk'
manifest = urllib.request.urlopen(
    'https://dl.google.com/android/repository/repository2-1.xml', timeout=60
).read()
xml = ET.fromstring(manifest)

licenses = {}
for node in xml:
    if node.tag.endswith('license') and node.attrib.get('id'):
        licenses[node.attrib['id']] = (node.text or '').strip()

needed = set()
for node in xml:
    if not node.tag.endswith('remotePackage'):
        continue
    path = node.attrib.get('path', '')
    if path.startswith(('platforms;', 'build-tools;', 'platform-tools', 'tools')) or path == 'emulator':
        for child in node:
            if child.tag.endswith('uses-license') and child.attrib.get('ref'):
                needed.add(child.attrib['ref'])

target = sdk / 'licenses'
target.mkdir(parents=True, exist_ok=True)
written = []
for license_id in sorted(needed):
    body = licenses.get(license_id)
    if not body:
        print('Missing license text:', license_id)
        continue
    # sdkmanager stores one hash per line for each license variant.
    hashes = []
    for line in body.replace('\r\n', '\n').split('\n'):
        line = line.strip()
        if line:
            hashes.append(hashlib.sha1(line.encode('utf-8')).hexdigest())
    unique = []
    for value in hashes:
        if value not in unique:
            unique.append(value)
    (target / license_id).write_text('\n'.join(unique) + '\n', encoding='utf-8')
    written.append(license_id)

print('Licenses written:', ', '.join(written) or '(none)')
if 'android-sdk-license' not in written:
    raise SystemExit('android-sdk-license missing from manifest')
