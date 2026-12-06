"""Scan Git blobs without displaying matched credential values."""
from pathlib import Path
import re
import subprocess
import sys


def scan(root):
    def git(*args):
        return subprocess.check_output(['git', '-C', str(root), *args])
    objects = git('rev-list', '--objects', '--all').decode().splitlines()
    suspicious = []
    patterns = [rb'ghp_[A-Za-z0-9]{20,}', rb'github_pat_[A-Za-z0-9_]{20,}',
                rb'AKIA[0-9A-Z]{16}', rb'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',
                rb'(?i)(?:token|password|secret|api[_-]?key)\s*[:=]\s*[\x22\x27]([^\x22\x27\r\n]{8,})']
    checked = 0
    for entry in objects:
        sha, _, name = entry.partition(' ')
        if git('cat-file', '-t', sha).strip() != b'blob':
            continue
        checked += 1
        data = git('cat-file', '-p', sha)
        for index, pattern in enumerate(patterns):
            for match in re.finditer(pattern, data):
                value = match.group(1) if index == 4 else match.group(0)
                if index == 4 and (value.lower().startswith((b'your', b'example', b'placeholder')) or value in [b'process.env.TOKEN', b'undefined']):
                    continue
                suspicious.append({'path': name, 'blob': sha, 'pattern': index, 'line': data[:match.start()].count(b'\n') + 1})
        if re.search(r'(?i)(?:^|/)(?:\.env(?:\..*)?|\.dev.vars|mcp_settings.json)$|\.(?:jks|keystore|dpapi|p12)$', name):
            suspicious.append({'path': name, 'blob': sha, 'pattern': 'private-file'})
    print('Historical blobs scanned:', checked)
    for item in suspicious:
        print(item)
    if suspicious:
        raise SystemExit('Review required; matched values withheld')
    print('PASS: historical credential scan')


if __name__ == '__main__':
    scan(Path(sys.argv[1]))
