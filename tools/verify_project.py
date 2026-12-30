"""Offline source/wrapper checks; optional tag gate. Does not replace Android compilation."""
from pathlib import Path
import argparse
import hashlib
import re
import os
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
WRAPPER_HASH = '498495120a03b9a6ab5d155f5de3c8f0d986a449153702fb80fc80e134484f17'
def version():
    return dict(line.split('=', 1) for line in (ROOT / 'version.properties').read_text().splitlines() if '=' in line)
def main():
    args = argparse.ArgumentParser()
    args.add_argument('--tag')
    tag = args.parse_args().tag
    v = version()
    assert re.fullmatch(r'\d+\.\d+\.\d+', v['versionName'])
    assert int(v['versionCode']) > 0
    if tag:
        assert tag == 'v' + v['versionName'], 'Release tag/version mismatch'
    assert hashlib.sha256((ROOT / 'gradle/wrapper/gradle-wrapper.jar').read_bytes()).hexdigest() == WRAPPER_HASH
    props = (ROOT / 'gradle/wrapper/gradle-wrapper.properties').read_text()
    assert re.search(r'distributionSha256Sum=[a-f0-9]{64}', props)
    for file in (ROOT / 'app/src/main').rglob('*.xml'):
        ET.parse(str(file))
    # Prune ignored directories before walking: filtering rglob results still
    # traverses live Gradle caches and Windows paths beyond MAX_PATH.
    files = []
    excluded = {'.local-tools', '.gradle', '.git', 'build', '__pycache__', 'signing', 'dist'}
    for directory, children, names in os.walk(str(ROOT)):
        children[:] = [name for name in children if name not in excluded and name != 'legacy-web']
        files.extend(Path(directory) / name for name in names)
    for file in files:
        if file.suffix not in ['.kt', '.kts', '.py', '.yml', '.xml', '.properties', '.md']:
            continue
        text = file.read_text(encoding='utf-8-sig')
        assert not re.search(r'ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|-----BEGIN (?:RSA |EC )?PRIVATE KEY-----', text), 'Credential pattern detected in ' + str(file.relative_to(ROOT))
        assert not any(line.rstrip() != line for line in text.splitlines()), 'Trailing whitespace in ' + str(file.relative_to(ROOT))
    print('PASS: wrapper checksum, version' + ('/tag' if tag else '') + ', Android XML, whitespace and credential pattern checks;', len(files), 'project files')
if __name__ == '__main__':
    main()
