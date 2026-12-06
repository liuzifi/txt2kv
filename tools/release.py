"""Release gates and asset generation. Secret values are never printed."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
from verify_project import ROOT, version


def prepare():
    required = ['KEYSTORE_BASE64', 'STORE_PASSWORD', 'KEY_ALIAS', 'KEY_PASSWORD', 'CERT_SHA256']
    missing = [name for name in required if not os.environ.get(name)]
    if missing:
        raise SystemExit('Missing required signing configuration: ' + ', '.join(missing))
    path = Path(os.environ['RUNNER_TEMP']) / 'release.jks'
    path.write_bytes(base64.b64decode(os.environ['KEYSTORE_BASE64'], validate=True))
    path.chmod(0o600)
    print('Persistent production signing material configured')


def package():
    v = version()
    sdk = Path(os.environ['ANDROID_HOME']) / 'build-tools/35.0.0'
    apk = ROOT / 'app/build/outputs/apk/release/app-release.apk'
    result = subprocess.run([str(sdk / 'apksigner'), 'verify', '--verbose', '--print-certs', str(apk)], check=True, capture_output=True, text=True)
    match = re.search(r'Signer #1 certificate SHA-256 digest: ([a-fA-F0-9]+)', result.stdout)
    assert match and match.group(1).lower() == os.environ['CERT_SHA256'].replace(':', '').lower(), 'Release certificate mismatch'
    badging = subprocess.run([str(sdk / 'aapt'), 'dump', 'badging', str(apk)], check=True, capture_output=True, text=True).stdout
    assert "name='app.text2kv'" in badging
    assert "versionCode='" + v['versionCode'] + "'" in badging
    assert "versionName='" + v['versionName'] + "'" in badging
    assert 'application-debuggable' not in badging, 'Release APK is debuggable'
    # Reject decreasing versionCode against the latest published release when one exists.
    repo = os.environ.get('GITHUB_REPOSITORY', '')
    if repo:
        import urllib.request
        import urllib.error
        url = 'https://github.com/' + repo + '/releases/latest/download/version.json'
        try:
            with urllib.request.urlopen(url, timeout=30) as response:
                old = json.load(response)
            assert int(v['versionCode']) > int(old['versionCode']), 'versionCode must strictly increase'
        except urllib.error.HTTPError as exc:
            if exc.code != 404:
                raise
    dist = ROOT / 'dist'
    dist.mkdir(exist_ok=True)
    asset = 'text2kv-v' + v['versionName'] + '.apk'
    shutil.copyfile(str(apk), str(dist / asset))
    digest = hashlib.sha256(apk.read_bytes()).hexdigest()
    metadata = {'applicationId': 'app.text2kv', 'versionName': v['versionName'], 'versionCode': int(v['versionCode']), 'asset': asset, 'sha256': digest, 'certificateSha256': match.group(1), 'notes': (ROOT / 'docs/RELEASE_NOTES.md').read_text(encoding='utf-8')}
    (dist / 'version.json').write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    (dist / 'SHA256SUMS').write_text(''.join(hashlib.sha256(p.read_bytes()).hexdigest() + '  ' + p.name + '\n' for p in [dist / asset, dist / 'version.json']), encoding='utf-8')
    print('Verified release:', asset, 'SHA-256', digest, 'certificate', match.group(1))


if __name__ == '__main__':
    {'prepare': prepare, 'package': package}[sys.argv[1]]()
