"""Local Windows production signing. Never prints credentials; no network operations."""
import argparse
import ctypes
from ctypes import wintypes
import hashlib
import json
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
PRIMARY = ROOT.parent / 'txt2kv-signing-private'
BACKUP = ROOT.parent / 'txt2kv-signing-backup'
JAVA = ROOT / '.local-tools/jdk-17.0.9-lite/bin'
KEYTOOL = JAVA / 'keytool.exe'
ALIAS = 'txt2kv-production'


class Blob(ctypes.Structure):
    _fields_ = [('size', wintypes.DWORD), ('data', ctypes.POINTER(ctypes.c_ubyte))]


def dpapi(data, decrypt=False):
    """Current-user DPAPI, UI forbidden, no machine-wide scope."""
    buffer = ctypes.create_string_buffer(data)
    source = Blob(len(data), ctypes.cast(buffer, ctypes.POINTER(ctypes.c_ubyte)))
    output = Blob()
    crypt = ctypes.WinDLL('crypt32', use_last_error=True)
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.LocalFree.argtypes = [ctypes.c_void_p]
    kernel.LocalFree.restype = ctypes.c_void_p
    if decrypt:
        ok = crypt.CryptUnprotectData(ctypes.byref(source), None, None, None, None, 1, ctypes.byref(output))
    else:
        ok = crypt.CryptProtectData(ctypes.byref(source), 'txt2kv production signing', None, None, None, 1, ctypes.byref(output))
    if not ok:
        raise RuntimeError('DPAPI operation failed (no secret output)')
    try:
        return ctypes.string_at(output.data, output.size)
    finally:
        kernel.LocalFree(output.data)


def quiet(command, env=None):
    result = subprocess.run([str(x) for x in command], env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if result.returncode:
        raise RuntimeError('Tool failed: ' + Path(str(command[0])).name + '; output withheld for credential safety')
    return result.stdout


def restrict(directory):
    """Replace inherited ACL with current user and SYSTEM, before writing secrets."""
    script = r'''
$ErrorActionPreference = 'Stop'
$p = $env:TXT2KV_ACL_TARGET
$sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
$acl = New-Object System.Security.AccessControl.DirectorySecurity
$acl.SetAccessRuleProtection($true, $false)
$acl.SetOwner($sid)
foreach ($id in @($sid, (New-Object System.Security.Principal.SecurityIdentifier('S-1-5-18')))) {
 $rule = New-Object System.Security.AccessControl.FileSystemAccessRule($id, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
 $acl.AddAccessRule($rule)
}
Set-Acl -LiteralPath $p -AclObject $acl
$actual = Get-Acl -LiteralPath $p
if (!$actual.AreAccessRulesProtected) { throw 'Inheritance enabled' }
foreach ($item in @((Get-Item -LiteralPath $p)) + @(Get-ChildItem -LiteralPath $p)) {
 $itemAcl = Get-Acl -LiteralPath $item.FullName
 foreach ($r in $itemAcl.Access) {
  $v = $r.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value
  if (($v -ne $sid.Value) -and ($v -ne 'S-1-5-18')) { throw 'Unexpected ACL principal' }
 }
}
'''
    env = os.environ.copy()
    env['TXT2KV_ACL_TARGET'] = str(directory)
    quiet(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', script], env)


def credentials(directory):
    return json.loads(dpapi((directory / 'credentials.dpapi').read_bytes(), decrypt=True).decode('utf-8'))


def signing_env(directory):
    data = credentials(directory)
    env = os.environ.copy()
    env.update(ANDROID_KEYSTORE_PATH=str(directory / 'release.jks'),
               ANDROID_KEYSTORE_PASSWORD=data['storePassword'],
               ANDROID_KEY_ALIAS=ALIAS, ANDROID_KEY_PASSWORD=data['keyPassword'])
    return env


def key_args(directory):
    return ['-keystore', directory / 'release.jks', '-storepass:env', 'ANDROID_KEYSTORE_PASSWORD',
            '-keypass:env', 'ANDROID_KEY_PASSWORD', '-alias', ALIAS]


def verify(directory):
    env = signing_env(directory)
    quiet([KEYTOOL, '-list'] + key_args(directory), env)
    # A CSR requires the private key password, unlike listing/exporting certificates.
    quiet([KEYTOOL, '-certreq'] + key_args(directory), env)
    cert = quiet([KEYTOOL, '-exportcert'] + key_args(directory), env)
    fingerprint = hashlib.sha256(cert).hexdigest()
    expected = json.loads((directory / 'public-metadata.json').read_text(encoding='utf-8'))
    if fingerprint != expected['certificateSha256']:
        raise RuntimeError('Certificate fingerprint mismatch')
    restrict(directory)
    print(directory.name + ': DPAPI recovery, keystore open, private-key CSR and restricted ACL PASS')
    return fingerprint


def generate():
    if PRIMARY.exists() or BACKUP.exists():
        raise RuntimeError('Signing directory already exists; refusing to overwrite. Use verify.')
    test = secrets.token_bytes(32)
    if dpapi(dpapi(test), decrypt=True) != test:
        raise RuntimeError('DPAPI roundtrip failed')
    for directory in (PRIMARY, BACKUP):
        directory.mkdir()
        restrict(directory)
    data = {'storePassword': secrets.token_urlsafe(48), 'keyPassword': secrets.token_urlsafe(48)}
    # Exclusive creation; encrypted blobs are independently produced for both copies.
    for directory in (PRIMARY, BACKUP):
        with (directory / 'credentials.dpapi').open('xb') as stream:
            stream.write(dpapi(json.dumps(data).encode('utf-8')))
    env = signing_env(PRIMARY)
    quiet([KEYTOOL, '-genkeypair', '-storetype', 'JKS', '-keyalg', 'RSA', '-keysize', '3072',
           '-sigalg', 'SHA256withRSA', '-validity', '10000', '-dname', 'CN=TXT2KV Production, O=TXT2KV',
           '-noprompt'] + key_args(PRIMARY), env)
    cert = quiet([KEYTOOL, '-exportcert'] + key_args(PRIMARY), env)
    metadata = {'applicationId': 'app.text2kv', 'alias': ALIAS, 'storeType': 'JKS',
                'keyAlgorithm': 'RSA-3072', 'validityDays': 10000,
                'certificateSha256': hashlib.sha256(cert).hexdigest(),
                'passwordProtection': 'Windows DPAPI CurrentUser; same user/profile required',
                'backupScope': 'Same machine, NOT offsite or portable disaster recovery'}
    with (BACKUP / 'release.jks').open('xb') as stream:
        stream.write((PRIMARY / 'release.jks').read_bytes())
    for directory in (PRIMARY, BACKUP):
        (directory / 'public-metadata.json').write_text(json.dumps(metadata, indent=2) + '\n', encoding='utf-8')
        (directory / 'RECOVERY.txt').write_text(
            'Keep this entire directory private. Passwords are DPAPI CurrentUser protected.\n'
            'Requires original Windows account/profile and DPAPI master keys. Password reset, profile loss or OS reinstall may prevent recovery.\n'
            'This is a same-machine backup, NOT offsite or cross-machine disaster recovery.\n'
            'Use tools/local_signing.py verify or build --source backup from the project.\n'
            'Never print/decrypt passwords to console, copy into Git, or upload this directory.\n'
            'Arrange a separate offline backup of Windows profile/master keys or a separately encrypted portable escrow before retiring this machine.\n', encoding='utf-8')
    verify_all()


def verify_all():
    first = verify(PRIMARY)
    second = verify(BACKUP)
    if first != second or (PRIMARY / 'release.jks').read_bytes() != (BACKUP / 'release.jks').read_bytes():
        raise RuntimeError('Backup mismatch')
    print('Certificate SHA-256:', first)
    return first


def build(directory):
    verify_all()
    env = signing_env(directory)
    # Existing runner sets isolated JDK/SDK and never emits credentials.
    result = subprocess.run([sys.executable, str(ROOT / 'tools/run_local_gradle.py'),
                             'testDebugUnitTest', 'testReleaseUnitTest', 'lintDebug', 'lintRelease', 'assembleDebug', 'assembleRelease'], env=env)
    if result.returncode:
        raise RuntimeError('Release Gradle checks failed')
    sdk = ROOT / '.local-tools/android-sdk/build-tools/35.0.0'
    apk = ROOT / 'app/build/outputs/apk/release/app-release.apk'
    output = quiet([JAVA / 'java.exe', '-jar', sdk / 'lib/apksigner.jar', 'verify', '--verbose', '--print-certs', apk])
    text = output.decode('utf-8', errors='replace')
    fingerprint = verify(directory)
    if 'Signer #1 certificate SHA-256 digest: ' + fingerprint not in text:
        raise RuntimeError('APK certificate mismatch')
    print(text)
    badging = quiet([sdk / 'aapt.exe', 'dump', 'badging', apk]).decode('utf-8', errors='replace')
    from verify_project import version
    v = version()
    for field, value in [('name', 'app.text2kv'), ('versionCode', v['versionCode']), ('versionName', v['versionName'])]:
        if field + "='" + value + "'" not in badging:
            raise RuntimeError('APK metadata mismatch')
    if 'application-debuggable' in badging:
        raise RuntimeError('APK is debuggable')
    print('\n'.join(line for line in badging.splitlines() if line.startswith(('package:', 'sdkVersion:', 'targetSdkVersion:'))))
    dist = ROOT / 'dist'
    dist.mkdir(exist_ok=True)
    asset = dist / ('text2kv-v' + v['versionName'] + '.apk')
    shutil.copyfile(str(apk), str(asset))
    digest = hashlib.sha256(asset.read_bytes()).hexdigest()
    metadata = {'applicationId': 'app.text2kv', 'versionName': v['versionName'], 'versionCode': int(v['versionCode']),
                'asset': asset.name, 'sha256': digest, 'certificateSha256': fingerprint,
                'notes': (ROOT / 'docs/RELEASE_NOTES.md').read_text(encoding='utf-8')}
    (dist / 'version.json').write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    (dist / 'SHA256SUMS').write_text(''.join(hashlib.sha256(p.read_bytes()).hexdigest() + '  ' + p.name + '\n' for p in (asset, dist / 'version.json')), encoding='utf-8')
    print('Verified local release:', asset.name, 'bytes:', asset.stat().st_size, 'SHA-256:', digest)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['generate', 'verify', 'build'])
    parser.add_argument('--source', choices=['primary', 'backup'], default='primary')
    args = parser.parse_args()
    if os.name != 'nt':
        raise RuntimeError('Windows CurrentUser DPAPI is required')
    if args.action == 'generate':
        generate()
    elif args.action == 'verify':
        verify_all()
    else:
        build(BACKUP if args.source == 'backup' else PRIMARY)


if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        print('FAILED:', str(exc) if isinstance(exc, RuntimeError) else type(exc).__name__, file=sys.stderr)
        sys.exit(1)
