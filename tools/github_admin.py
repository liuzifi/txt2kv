"""Authorized GitHub release administration; credentials stay in memory, never logged."""
import argparse
import base64
import json
from pathlib import Path
import subprocess
import sys
import urllib.request
import urllib.error

REPO = '/repos/liuzifi/txt2kv'


def api(method, path, body=None):
    result = subprocess.run(['git', 'credential', 'fill'], input=b'protocol=https\nhost=github.com\n\n', capture_output=True, timeout=30)
    values = dict(line.split('=', 1) for line in result.stdout.decode().splitlines() if '=' in line)
    token = values.get('password')
    if result.returncode or not token:
        raise RuntimeError('Stored GitHub credential unavailable')
    request = urllib.request.Request('https://api.github.com' + path,
        data=json.dumps(body).encode() if body is not None else None,
        headers={'Authorization': 'Bearer ' + token, 'Accept': 'application/vnd.github+json',
                 'User-Agent': 'txt2kv-release-admin', 'Content-Type': 'application/json', 'X-GitHub-Api-Version': '2022-11-28'}, method=method)
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            data = response.read()
            return json.loads(data) if data else {}
    except urllib.error.HTTPError as exc:
        if exc.code == 404 and method == 'GET':
            return None
        raise RuntimeError('GitHub API ' + method + ' failed with HTTP ' + str(exc.code)) from None


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['status', 'environment', 'secret', 'runs', 'jobs', 'release', 'tag', 'public'])
    parser.add_argument('value', nargs='?')
    parser.add_argument('--tag', default='v1.0.1')
    args = parser.parse_args()
    import re
    assert re.fullmatch(r'v\d+\.\d+\.\d+', args.tag), 'Invalid release tag'
    if args.action == 'status':
        user = api('GET', '/user')
        assert user['login'] == 'liuzifi', 'Stored credential account mismatch'
        repo = api('GET', REPO)
        print(json.dumps({k: repo[k] for k in ['full_name', 'private', 'default_branch', 'html_url']}, indent=2))
        for suffix in ['/git/ref/tags/' + args.tag, '/releases/latest', '/environments/production']:
            data = api('GET', REPO + suffix)
            print(suffix, 'exists' if data else 'absent')
    elif args.action == 'public':
        current = api('GET', REPO)
        if current['private']:
            api('PATCH', REPO, {'private': False})
        assert api('GET', REPO)['private'] is False
        print('Repository visibility verified: public')
    elif args.action == 'environment':
        current = api('GET', REPO + '/environments/production')
        if current is None:
            api('PUT', REPO + '/environments/production', {})
        assert api('GET', REPO + '/environments/production')['name'] == 'production'
        print('production environment verified')
    elif args.action == 'secret':
        import local_signing
        from nacl.public import PublicKey, SealedBox
        local_signing.verify_all()
        data = local_signing.credentials(local_signing.PRIMARY)
        values = {'ANDROID_KEYSTORE_BASE64': base64.b64encode((local_signing.PRIMARY / 'release.jks').read_bytes()).decode(),
                  'ANDROID_KEYSTORE_PASSWORD': data['storePassword'], 'ANDROID_KEY_ALIAS': local_signing.ALIAS,
                  'ANDROID_KEY_PASSWORD': data['keyPassword'],
                  'ANDROID_CERT_SHA256': 'bed0c403e1c2c57f2e930e754c203cfa43cda5b3da899e4026664df48d2fadaf'}
        assert args.value in values, 'Unknown signing secret'
        path = REPO + '/environments/production/secrets'
        api('GET', path + '/' + args.value)
        public = api('GET', path + '/public-key')
        encrypted = SealedBox(PublicKey(base64.b64decode(public['key']))).encrypt(values[args.value].encode())
        api('PUT', path + '/' + args.value, {'key_id': public['key_id'], 'encrypted_value': base64.b64encode(encrypted).decode()})
        assert api('GET', path + '/' + args.value)['name'] == args.value
        print(args.value + ': configured and metadata verified')
    elif args.action == 'runs':
        data = api('GET', REPO + '/actions/runs?per_page=8')
        for run in data['workflow_runs']:
            print(json.dumps({k: run[k] for k in ['id', 'name', 'head_sha', 'status', 'conclusion', 'html_url']}))
    elif args.action == 'jobs':
        data = api('GET', REPO + '/actions/runs/' + args.value + '/jobs')
        for job in data['jobs']:
            print(json.dumps({k: job[k] for k in ['id', 'name', 'status', 'conclusion', 'steps']}))
    elif args.action == 'release':
        data = api('GET', REPO + '/releases/tags/' + args.tag)
        if data is None:
            print('Release absent')
        else:
            print(json.dumps({k: data[k] for k in ['id', 'tag_name', 'target_commitish', 'html_url', 'draft', 'prerelease', 'assets']}, indent=2))
    elif args.action == 'tag':
        assert api('GET', REPO + '/git/ref/tags/' + args.tag) is None, 'Tag already exists'
        assert api('GET', REPO + '/releases/tags/' + args.tag) is None, 'Release already exists'
        head = api('GET', REPO + '/git/ref/heads/main')['object']['sha']
        assert head == args.value, 'main changed'
        api('POST', REPO + '/git/refs', {'ref': 'refs/tags/' + args.tag, 'sha': head})
        assert api('GET', REPO + '/git/ref/tags/' + args.tag)['object']['sha'] == head
        print(args.tag + ' verified at ' + head)


if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        print('FAILED: ' + (str(exc) if isinstance(exc, (RuntimeError, AssertionError)) else type(exc).__name__), file=sys.stderr)
        sys.exit(1)
