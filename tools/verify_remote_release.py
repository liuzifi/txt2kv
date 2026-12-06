"""Download public release assets and independently verify with the local Android SDK."""
import hashlib
import json
from pathlib import Path
import subprocess
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
LOCAL = ROOT.parent / 'txt2kv'
OUT = ROOT / 'dist/remote-v1.0.0'
BASE = 'https://github.com/liuzifi/txt2kv/releases/latest/download/'
CERT = 'bed0c403e1c2c57f2e930e754c203cfa43cda5b3da899e4026664df48d2fadaf'


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for name in ['text2kv-v1.0.0.apk', 'version.json', 'SHA256SUMS']:
        request = urllib.request.Request(BASE + name, headers={'User-Agent': 'txt2kv-independent-release-verifier'})
        with urllib.request.urlopen(request, timeout=180) as response:
            data = response.read()
        (OUT / name).write_bytes(data)
        print('Downloaded:', name, 'bytes:', len(data))
    for line in (OUT / 'SHA256SUMS').read_text().splitlines():
        digest, name = line.split('  ', 1)
        assert name in ['text2kv-v1.0.0.apk', 'version.json']
        assert hashlib.sha256((OUT / name).read_bytes()).hexdigest() == digest, 'Asset checksum mismatch'
    manifest = json.loads((OUT / 'version.json').read_text(encoding='utf-8'))
    apk = OUT / 'text2kv-v1.0.0.apk'
    digest = hashlib.sha256(apk.read_bytes()).hexdigest()
    assert manifest['applicationId'] == 'app.text2kv'
    assert manifest['versionName'] == '1.0.0' and manifest['versionCode'] == 1
    assert manifest['asset'] == apk.name and manifest['sha256'] == digest
    assert manifest['certificateSha256'].lower() == CERT
    sdk = LOCAL / '.local-tools/android-sdk/build-tools/35.0.0'
    java = LOCAL / '.local-tools/jdk-17.0.9-lite/bin/java.exe'
    verified = subprocess.check_output([str(java), '-jar', str(sdk / 'lib/apksigner.jar'), 'verify', '--verbose', '--print-certs', str(apk)]).decode()
    assert 'Signer #1 certificate SHA-256 digest: ' + CERT in verified
    badging = subprocess.check_output([str(sdk / 'aapt.exe'), 'dump', 'badging', str(apk)]).decode(encoding='utf-8', errors='replace')
    for value in ["name='app.text2kv'", "versionCode='1'", "versionName='1.0.0'", "sdkVersion:'26'", "targetSdkVersion:'35'"]:
        assert value in badging, 'APK metadata mismatch'
    assert 'application-debuggable' not in badging
    print(verified)
    print('\n'.join(line for line in badging.splitlines() if line.startswith(('package:', 'sdkVersion:', 'targetSdkVersion:'))))
    print('PASS: public latest downloads, SHA256SUMS, manifest, apksigner, package, version, non-debuggable and certificate continuity')
    print('APK SHA-256:', digest)
    (OUT / 'verification.json').write_text(json.dumps({'sha256': digest, 'bytes': apk.stat().st_size, 'certificateSha256': CERT, 'versionName': '1.0.0', 'versionCode': 1, 'applicationId': 'app.text2kv', 'verified': True}, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
