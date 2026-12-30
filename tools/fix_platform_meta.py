"""Write a schema-correct package.xml for whatever platform/build-tools is installed.

AGP parses `package.xml` with the SDK's XML package parser, which requires the
documented namespace (`common/02` root `repository`, or `repository2/03` root
`sdk-repository`) plus `type-details` in the common namespace. This helper
derives the target description from the package's own `source.properties`, so
the metadata always matches the actual files on disk.
"""
from pathlib import Path
import xml.etree.ElementTree as ET
from paths import ANDROID_TOOLS

root = Path(__file__).resolve().parents[1]
sdk = ANDROID_TOOLS / 'android-sdk'

NS_COMMON = 'http://schemas.android.com/repository/android/common/02'
NS_GENERIC = 'http://schemas.android.com/repository/android/generic/02'
NS_REPO = 'http://schemas.android.com/sdk/android/repo/repository2/03'
NS_XSI = 'http://www.w3.org/2001/XMLSchema-instance'

ET.register_namespace('', NS_COMMON)
ET.register_namespace('generic', NS_GENERIC)
ET.register_namespace('repo', NS_REPO)
ET.register_namespace('xsi', NS_XSI)

LICENSE_ID = 'android-sdk-license'
# Official license hash for the Android SDK license, as emitted by
# `sdkmanager --licenses` for the current Android SDK License text.
LICENSE_HASH = '24333f8a63b6825ea9c5514f83c2829b004d1fee'


def props(path):
    values = {}
    for line in path.read_text(encoding='utf-8').splitlines():
        line = line.strip()
        if line and not line.startswith('#') and '=' in line:
            key, value = line.split('=', 1)
            values[key.strip()] = value.strip()
    return values


def write_package(destination, package_path, revision, display, details):
    repo = ET.Element(ET.QName(NS_COMMON, 'repository'), {ET.QName(NS_XSI, 'schemaVersion'): '3'})
    license_node = ET.SubElement(repo, 'license', {'id': LICENSE_ID, 'type': 'text'})
    license_node.text = LICENSE_HASH
    local = ET.SubElement(repo, 'localPackage', {'path': package_path, 'obsolete': 'false'})
    local.append(details)
    node = ET.SubElement(local, 'revision')
    for key, value in revision.items():
        ET.SubElement(node, key).text = str(value)
    ET.SubElement(local, 'display-name').text = display
    ET.SubElement(local, 'uses-license', {'ref': LICENSE_ID})
    (destination / 'package.xml').write_bytes(
        ET.tostring(repo, encoding='utf-8', xml_declaration=True))


# --- platform ---
platform = sdk / 'platforms' / 'android-35'
meta = props(platform / 'source.properties')
api = meta.get('AndroidVersion.ApiLevel') or '35'
extension = meta.get('AndroidVersion.ExtensionLevel') or ''
is_base = (meta.get('AndroidVersion.IsBaseSdk') or '').lower() == 'true'
layout_version = meta.get('Layoutlib.Api') or '15'

details = ET.Element(ET.QName(NS_COMMON, 'type-details'),
                     {ET.QName(NS_XSI, 'type'): 'repo:platformDetailsType'})
ET.SubElement(details, 'api-level').text = api
if extension and not is_base:
    ET.SubElement(details, 'extension-level').text = extension
if is_base:
    ET.SubElement(details, 'base-sdk')
ET.SubElement(details, 'layoutlib', {'api': layout_version})
revision = {'major': (meta.get('Pkg.Revision') or '1').split('.')[0] or '1'}
write_package(platform, 'platforms;android-35', revision, 'Android SDK Platform 35', details)
print('platform package.xml written (api %s, ext %r, base %s)' % (api, extension, is_base))

# --- build-tools ---
build = sdk / 'build-tools' / '35.0.0'
if (build / 'source.properties').exists():
    meta = props(build / 'source.properties')
    version = (meta.get('Pkg.Revision') or '35.0.0').split('.')
    details = ET.Element(ET.QName(NS_COMMON, 'type-details'),
                         {ET.QName(NS_XSI, 'type'): 'generic:genericDetailsType'})
    fields = {'major': version[0]}
    if len(version) > 1:
        fields['minor'] = version[1]
    if len(version) > 2:
        fields['micro'] = version[2]
    write_package(build, 'build-tools;' + '.'.join(version), fields, 'Android SDK Build-Tools ' + version[0], details)
    print('build-tools package.xml written', '.'.join(version))
