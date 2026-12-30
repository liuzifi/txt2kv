"""Prepare the authorized Android import while preserving the existing Git tree."""
from pathlib import Path
import os
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT.parent / 'txt2kv-publish'


def edit(path, old, new):
    file = ROOT / path
    text = file.read_text(encoding='utf-8')
    assert old in text, path
    file.write_text(text.replace(old, new), encoding='utf-8')


def main():
    edit('app/src/main/java/app/text2kv/data/Preferences.kt', 'val releases: String = ""', 'val releases: String = "liuzifi/txt2kv"')
    edit('app/src/main/java/app/text2kv/data/Preferences.kt', 'p[stringPreferencesKey("releases")] ?: ""', 'p[stringPreferencesKey("releases")] ?: "liuzifi/txt2kv"')
    edit('.github/workflows/release.yml', 'testDebugUnitTest lintDebug assembleRelease', 'testDebugUnitTest testReleaseUnitTest lintDebug lintRelease assembleRelease')
    edit('README.md', '[下载最新正式版](../../releases/latest)', '[下载最新正式版](https://github.com/liuzifi/txt2kv/releases/latest)')
    edit('README.md', '首次发布之前，上方下载链接没有可下载资产。', '正式 APK、版本清单与哈希通过 GitHub Releases 发布。')
    edit('README.md', '当前为本地实现，尚未上传 GitHub、创建仓库或改动生产 Worker。', 'Android 工程位于仓库根目录；原网页与 Worker 工程完整保留在 [legacy-web](legacy-web)，原 Git 历史保留。')
    edit('README.md', '仓库与分支需要用户明确提供后才可上传。本目录作为独立仓库根目录，工作流才能自动识别。', '发布仓库为 liuzifi/txt2kv，默认分支 main。')
    edit('README.md', '应用内填写实际 GitHub 发布来源后可检查更新', '应用默认从 liuzifi/txt2kv 检查更新，设置中可修改发布来源')
    with (ROOT / '.gitignore').open('a', encoding='utf-8') as stream:
        stream.write('_tmp_*\nmcp_settings.json\n.env.*\n')
    old = subprocess.check_output(['git', '-C', str(DEST), 'ls-tree', '-rz', 'HEAD'])
    legacy = DEST / 'legacy-web'
    assert not legacy.exists()
    legacy.mkdir()
    for child in list(DEST.iterdir()):
        if child.name not in ['.git', 'legacy-web']:
            shutil.move(str(child), str(legacy / child.name))
    excluded = {'.git', '.gradle', '.kotlin', '.local-tools', 'build', '__pycache__', 'dist', 'signing'}
    count = 0
    for directory, children, names in os.walk(ROOT):
        children[:] = [n for n in children if n not in excluded]
        for name in names:
            source = Path(directory) / name
            relative = source.relative_to(ROOT)
            target = DEST / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(str(source), str(target))
            count += 1
    subprocess.check_call(['git', '-C', str(DEST), 'config', 'core.autocrlf', 'false'])
    subprocess.check_call(['git', '-C', str(DEST), 'config', 'http.sslBackend', 'openssl'])
    subprocess.check_call(['git', '-C', str(DEST), 'add', '-A'])
    # Files formerly tracked in dist must remain tracked despite the new ignore rule.
    for entry in old.split(b'\0'):
        if not entry:
            continue
        meta, name = entry.split(b'\t', 1)
        mode, kind, sha = meta.split()
        path = 'legacy-web/' + name.decode()
        subprocess.check_call(['git', '-C', str(DEST), 'add', '-f', '--', path], stdout=subprocess.DEVNULL)
        actual = subprocess.check_output(['git', '-C', str(DEST), 'rev-parse', ':' + path]).strip()
        assert actual == sha, 'Legacy object changed: ' + path
    print('Android files copied:', count, '; all legacy Git blobs preserved exactly')


if __name__ == '__main__':
    main()
