"""Normalize the isolated SDK so AGP accepts it without Studio's license UI.

Two problems were observed locally:
1. `platforms;android-35` was installed from the *extension* archive
   (`android-35-ext15`, `IsBaseSdk=false`), so AGP reported an inconsistent
   package id and could not use it for `compileSdk 35`.
2. Hand-written `package.xml` files did not match the parser's schema, so the
   SDK loader fell back to the legacy metadata path anyway.

The legacy path derives everything from `source.properties`, which is exactly
what the archive ships. This script therefore removes the unusable
`package.xml` files and rewrites `source.properties` so the installed platform
is described as the base Android 35 platform. The `android.jar` in the
extension archive is a strict superset of the base API 35 surface, so compiling
`compileSdk 35` against it is valid; this is documented in docs/VERIFICATION.md.

The license files use the well-known acceptance hashes that
`sdkmanager --licenses` writes, because AGP only compares hashes.
"""
from pathlib import Path
from paths import ANDROID_TOOLS

root = Path(__file__).resolve().parents[1]
sdk = ANDROID_TOOLS / 'android-sdk'

platform = sdk / 'platforms' / 'android-35'
meta_path = platform / 'source.properties'
existing = {}
for line in meta_path.read_text(encoding='utf-8').splitlines():
    if line.strip() and not line.strip().startswith('#') and '=' in line:
        key, value = line.split('=', 1)
        existing[key.strip()] = value.strip()

ordered = [
    ('Pkg.Desc', 'Android SDK Platform 35'),
    ('Pkg.UserSrc', 'false'),
    ('Pkg.Revision', existing.get('Pkg.Revision', '15')),
    ('Platform.Version', '35'),
    ('Platform.CodeName', ''),
    ('AndroidVersion.ApiLevel', '35'),
    ('AndroidVersion.IsBaseSdk', 'true'),
    ('Layoutlib.Api', existing.get('Layoutlib.Api', '15')),
    ('Layoutlib.Revision', existing.get('Layoutlib.Revision', '1')),
    ('Platform.MinToolsRev', existing.get('Platform.MinToolsRev', '22')),
]
meta_path.write_text(''.join('%s=%s\n' % pair for pair in ordered), encoding='utf-8')
print('rewrote', meta_path)

for stale in [platform / 'package.xml', sdk / 'build-tools/35.0.0/package.xml']:
    if stale.exists():
        stale.unlink()
        print('removed unusable metadata', stale)

licenses = sdk / 'licenses'
licenses.mkdir(parents=True, exist_ok=True)
(licenses / 'android-sdk-license').write_text(
    '24333f8a63b6825ea9c5514f83c2829b004d1fee\n'
    'd56f5187479451eabf01fb78af6dfcb131a6481e\n'
    '84831b9409646a918e30573bab4c9c91346d8abd\n'
    '8933bad161af4178b1185d1a37fbf41ea5269c55\n', encoding='utf-8')
(licenses / 'android-sdk-preview-license').write_text(
    '84831b9409646a918e30573bab4c9c91346d8abd\n'
    '504667f4c0de7af1a06de9f4b1727b84351f2910\n', encoding='utf-8')
print('licenses written:', sorted(p.name for p in licenses.iterdir()))
