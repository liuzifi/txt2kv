"""Download public release assets and independently verify with the local Android SDK."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
# Prefer this checkout's existing SDK; retain the historical sibling fallback.
LOCAL = ROOT if (ROOT / '.local-tools/android-sdk').is_dir() else ROOT.parent / 'txt2kv'
VERSION = dict(line.split('=', 1) for line in (ROOT / 'version.properties').read_text().splitlines() if '=' in line)
BASE = 'https://github.com/liuzifi/txt2kv/releases/latest/download/'
CERT = 'bed0c403e1c2c57f2e930e754c203cfa43cda5b3da899e4026664df48d2fadaf'


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--version', default=VERSION['versionName'])
    parser.add_argument('--code', type=int, default=int(VERSION['versionCode']))
    args = parser.parse_args()
    import re
    assert re.fullmatch(r'\d+\.\d+\.\d+', args.version) and args.code > 0
    OUT = ROOT / ('dist/remote-v' + args.version)
    asset = 'text2kv-v' + args.version + '.apk'
    OUT.mkdir(parents=True, exist_ok=True)
    for name in [asset, 'version.json', 'SHA256SUMS']:
        request = urllib.request.Request(BASE + name, headers={'User-Agent': 'txt2kv-independent-release-verifier'})
        with urllib.request.urlopen(request, timeout=180) as response:
            data = response.read()
        (OUT / name).write_bytes(data)
        print('Downloaded:', name, 'bytes:', len(data))
    checked = set()
    for line in (OUT / 'SHA256SUMS').read_text().splitlines():
        digest, name = line.split('  ', 1)
        assert name in [asset, 'version.json'] and name not in checked
        assert hashlib.sha256((OUT / name).read_bytes()).hexdigest() == digest, 'Asset checksum mismatch'
        checked.add(name)
    assert checked == {asset, 'version.json'}, 'Incomplete checksum manifest'
    manifest = json.loads((OUT / 'version.json').read_text(encoding='utf-8'))
    apk = OUT / asset
    digest = hashlib.sha256(apk.read_bytes()).hexdigest()
    assert manifest['applicationId'] == 'app.text2kv'
    assert manifest['versionName'] == args.version and manifest['versionCode'] == args.code
    assert manifest['asset'] == apk.name and manifest['sha256'] == digest
    assert manifest['certificateSha256'].lower() == CERT
    sdk = LOCAL / '.local-tools/android-sdk/build-tools/35.0.0'
    java = LOCAL / '.local-tools/jdk-17.0.9-lite/bin/java.exe'
    verified = subprocess.check_output([str(java), '-jar', str(sdk / 'lib/apksigner.jar'), 'verify', '--verbose', '--print-certs', str(apk)]).decode()
    assert 'Signer #1 certificate SHA-256 digest: ' + CERT in verified
    badging = subprocess.check_output([str(sdk / 'aapt.exe'), 'dump', 'badging', str(apk)]).decode(encoding='utf-8', errors='replace')
    for value in ["name='app.text2kv'", "versionCode='" + str(args.code) + "'", "versionName='" + args.version + "'", "sdkVersion:'26'", "targetSdkVersion:'35'"]:
        assert value in badging, 'APK metadata mismatch'
    assert 'application-debuggable' not in badging
    print(verified)
    print('\n'.join(line for line in badging.splitlines() if line.startswith(('package:', 'sdkVersion:', 'targetSdkVersion:'))))
    print('PASS: public latest downloads, SHA256SUMS, manifest, apksigner, package, version, non-debuggable and certificate continuity')
    print('APK SHA-256:', digest)
    (OUT / 'verification.json').write_text(json.dumps({'sha256': digest, 'bytes': apk.stat().st_size, 'certificateSha256': CERT, 'versionName': args.version, 'versionCode': args.code, 'applicationId': 'app.text2kv', 'verified': True}, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
