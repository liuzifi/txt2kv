"""Install the base Android 35 platform and write schema-correct package.xml files.

The published `platforms;android-35` package has several archives:
  platform-35_r02.zip      -> base SDK (AndroidVersion.IsBaseSdk=true)
  platform-35-ext14/ext15  -> extension-only revisions

AGP resolves `compileSdk 35` against the base package, so the base archive is
required. This script verifies the official SHA-1 before extracting and then
writes `package.xml` using the documented `repository2/03` schema that
sdkmanager itself produces.
"""
from pathlib import Path
import hashlib
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from paths import ANDROID_TOOLS

MANIFEST = 'https://dl.google.com/android/repository/repository2-1.xml'
BASE = 'https://dl.google.com/android/repository/'
root = Path(__file__).resolve().parents[1]
tools = ANDROID_TOOLS
sdk = tools / 'android-sdk'

NS_COMMON = 'http://schemas.android.com/repository/android/common/02'
NS_GENERIC = 'http://schemas.android.com/repository/android/generic/02'
NS_REPO = 'http://schemas.android.com/sdk/android/repo/repository2/03'
NS_XSI = 'http://www.w3.org/2001/XMLSchema-instance'

manifest_bytes = urllib.request.urlopen(MANIFEST, timeout=120).read()
xml = ET.fromstring(manifest_bytes)
licenses = {n.attrib['id']: (n.text or '') for n in xml if n.tag.endswith('license') and n.attrib.get('id')}


def remote(package, archive_url):
    for node in xml:
        if not node.tag.endswith('remotePackage') or node.attrib.get('path') != package:
            continue
        for archive in node.iter():
            if not archive.tag.endswith('archive'):
                continue
            fields = {c.tag.split('}')[-1]: c for c in archive}
            complete = fields.get('complete')
            if complete is None:
                continue
            entry = {c.tag.split('}')[-1]: (c.text or '') for c in complete}
            if entry.get('url') != archive_url:
                continue
            return node, fields, entry
    raise SystemExit('archive not found in manifest: ' + archive_url)


def download(url, sha1, name):
    path = tools / name
    if path.exists() and hashlib.sha1(path.read_bytes()).hexdigest() == sha1:
        print('Verified cached', name, flush=True)
        return path
    last = None
    for attempt in range(1, 4):
        print('Downloading', name, 'attempt', attempt, flush=True)
        tmp = path.with_suffix('.part')
        try:
            urllib.request.urlretrieve(BASE + url, str(tmp))
            digest = hashlib.sha1(tmp.read_bytes()).hexdigest()
            if digest != sha1:
                print('  size', tmp.stat().st_size, 'sha1', digest, 'expected', sha1, flush=True)
                last = 'checksum mismatch'
                continue
            tmp.replace(path)
            print('Verified', name, flush=True)
            return path
        except Exception as error:  # noqa: BLE001 - report and retry
            last = repr(error)
            print('  failed:', last, flush=True)
        finally:
            if tmp.exists() and (not path.exists()):
                tmp.unlink()
    raise SystemExit('download failed for %s: %s' % (name, last))


def extract(archive, destination):
    with zipfile.ZipFile(str(archive)) as z:
        prefix = z.namelist()[0].split('/')[0] + '/'
        for info in z.infolist():
            if info.is_dir() or not info.filename.startswith(prefix):
                continue
            target = destination / info.filename[len(prefix):]
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(z.read(info))


def license_nodes():
    out = ET.Element(ET.QName(NS_COMMON, 'license'))
    return out


def write_package(destination, path, version, display, details_xml):
    ET.register_namespace('', NS_COMMON)
    ET.register_namespace('generic', NS_GENERIC)
    ET.register_namespace('repo', NS_REPO)
    ET.register_namespace('xsi', NS_XSI)
    repo = ET.Element(ET.QName(NS_COMMON, 'repository'))
    license = ET.SubElement(repo, 'license', {'id': 'android-sdk-license', 'type': 'text'})
    license.text = licenses.get('android-sdk-license', '')
    package = ET.SubElement(repo, 'localPackage', {'path': path, 'obsolete': 'false'})
    package.append(details_xml)
    revision = ET.SubElement(package, 'revision')
    for key, value in version.items():
        ET.SubElement(revision, key).text = str(value)
    ET.SubElement(package, 'display-name').text = display
    ET.SubElement(package, 'uses-license', {'ref': 'android-sdk-license'})
    (destination / 'package.xml').write_bytes(
        ET.tostring(repo, encoding='utf-8', xml_declaration=True))


# ---- platform (base) ----
node, fields, entry = remote('platforms;android-35', 'platform-35_r02.zip')
archive = download(entry['url'], entry['checksum'], Path(entry['url']).name)
platform_dir = sdk / 'platforms' / 'android-35'
if platform_dir.exists():
    for child in sorted(platform_dir.rglob('*'), reverse=True):
        child.unlink() if child.is_file() else child.rmdir()
platform_dir.mkdir(parents=True, exist_ok=True)
extract(archive, platform_dir)

details = ET.Element(ET.QName(NS_REPO, 'platformDetailsType'), {ET.QName(NS_XSI, 'type'): 'repo:platformDetailsType'})
ET.SubElement(details, 'api-level').text = '35'
ET.SubElement(details, 'base-sdk')
ET.SubElement(details, 'layoutlib', {'api': '15'})
write_package(platform_dir, 'platforms;android-35', {'major': 2}, 'Android SDK Platform 35', details)
print('Platform: source.properties ->', (platform_dir / 'source.properties').read_text(encoding='utf-8').strip().replace('\n', ' | '))

# ---- build-tools ----
node, fields, entry = remote('build-tools;35.0.0', 'build-tools_r35_windows.zip')
archive = download(entry['url'], entry['checksum'], Path(entry['url']).name)
build_dir = sdk / 'build-tools' / '35.0.0'
extract(archive, build_dir)
details = ET.Element(ET.QName(NS_GENERIC, 'genericDetailsType'), {ET.QName(NS_XSI, 'type'): 'generic:genericDetailsType'})
write_package(build_dir, 'build-tools;35.0.0', {'major': 35, 'minor': 0, 'micro': 0}, 'Android SDK Build-Tools 35', details)
print('Build-tools: source.properties ->', (build_dir / 'source.properties').read_text(encoding='utf-8').strip().replace('\n', ' | '))
print('SDK ready')
