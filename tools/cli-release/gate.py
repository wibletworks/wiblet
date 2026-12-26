"""Build or verify the private developer CLI. No network, signing or publishing."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
from tempfile import TemporaryDirectory

NAME = 'wiblet-dev-rehearsal'
FILES = sorted('LICENSE README.md cli.mjs install.py inventory.mjs launch.mjs main.mjs package.json preflight.mjs session.mjs starter.mjs'.split())


def require(value):
    if not value:
        raise ValueError('verification failed')


def digest(data):
    return hashlib.sha256(data).hexdigest()


def integrity(data):
    return 'sha512-' + base64.b64encode(hashlib.sha512(data).digest()).decode()


def encode(data):
    return (json.dumps(data, indent=2, sort_keys=True) + '\n').encode()


def read(path):
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW), 'rb') as f:
        info = os.fstat(f.fileno())
        require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and 0 < info.st_size <= 1048576)
        data = f.read(info.st_size + 1)
        require(len(data) == info.st_size)
        return data


def fresh(path):
    path = Path(path).absolute()
    path.mkdir(mode=0o700)
    return path


def write(path, data):
    with path.open('xb') as f:
        f.write(data)


def gate(tmp, command, *args):
    env = dict(PATH=os.environ['PATH'], HOME=str(tmp), GIT_NO_LAZY_FETCH='1',
               npm_config_cache=str(tmp / 'cache'), npm_config_offline='true',
               npm_config_update_notifier='false', npm_config_ignore_scripts='true',
               npm_config_audit='false', npm_config_fund='false')

    def run(cwd, *words):
        return subprocess.check_output(words, cwd=cwd, env=env, timeout=45,
                                       stdin=subprocess.DEVNULL, stderr=subprocess.PIPE)

    node = run(tmp, 'node', '-v').decode().strip()
    npm = run(tmp, 'npm', '-v').decode().strip()
    require(node.startswith('v24.') and npm.startswith('11.'))
    if command == 'build':
        oid, dest = args
        require(re.fullmatch('[0-9a-f]{40}', oid))

        def git(*words):
            return run(Path(__file__).resolve().parents[2], 'git', '--no-replace-objects', *words)

        kind = git('cat-file', '-t', oid).decode().strip()
        require(kind in ('tree', 'commit'))
        tree = git('rev-parse', oid + '^{tree}').decode().strip()
        source = fresh(tmp / 'source')
        files = {}
        for file in FILES:
            path = 'tools/developer-cli/' + file
            mode = '755' if file in ('cli.mjs', 'launch.mjs') else '644'
            require(git('ls-tree', tree, '--', path).startswith(('100' + mode + ' blob ').encode()))
            data = git('cat-file', 'blob', tree + ':' + path)
            files[file] = digest(data)
            write(source / file, data)
            (source / file).chmod(int(mode, 8))
        pkg = json.loads(read(source / 'package.json'))
        require(pkg['private'] is True and pkg['name'] == NAME and pkg['license'] == 'AGPL-3.0-only')
        require(not any(pkg.get(k) for k in ('dependencies', 'optionalDependencies', 'peerDependencies')))
        version = pkg['version']
        require(re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', version))
        archive = NAME + '-' + version + '.tgz'

        def pack(folder):
            out = fresh(tmp / folder)
            report, = json.loads(run(source, 'npm', 'pack', '--json', '--pack-destination', out, '.'))
            require(report['filename'] == archive and sorted(f['path'] for f in report['files']) == FILES)
            return read(out / archive)

        data = pack('one')
        require(data == pack('two'))
        manifest = encode(dict(format=1, purpose='private-install-test', source=dict(kind=kind, oid=oid, tree=tree),
                               name=NAME, version=version, node=node, npm=npm, archive=archive, size=len(data),
                               sha256=digest(data), integrity=integrity(data), files=files))
        out = fresh(dest)
        write(out / archive, data)
        write(out / 'manifest.json', manifest)
        write(out / 'SHA256SUMS', (digest(data) + '  ' + archive + '\n' + digest(manifest) + '  manifest.json\n').encode())
        return dict(manifestSha256=digest(manifest), archive=archive, sha256=digest(data), tree=tree)

    require(command == 'install')
    folder, pin, dest = args
    src = Path(folder)
    require(stat.S_ISDIR(src.lstat().st_mode))
    raw = read(src / 'manifest.json')
    require(digest(raw) == pin)
    m = json.loads(raw)
    require(m['format'] == 1 and m['purpose'] == 'private-install-test' and m['name'] == NAME)
    require(re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', m['version']))
    archive = NAME + '-' + m['version'] + '.tgz'
    require(m['archive'] == archive and sorted(m['files']) == FILES)
    data = read(src / archive)
    require(len(data) == m['size'] and digest(data) == m['sha256'] and integrity(data) == m['integrity'])
    out = fresh(dest)
    write(out / archive, data)
    local = 'file:' + archive
    write(out / 'package.json', encode(dict(private=True, devDependencies={NAME: local})))
    run(out, 'npm', 'install', '--package-lock-only')
    lock = json.loads(read(out / 'package-lock.json'))['packages']
    key = 'node_modules/' + NAME
    require(sorted(lock) == ['', key] and lock[key]['version'] == m['version'])
    require(lock[key]['resolved'] == local and lock[key]['integrity'] == integrity(data))
    run(out, 'npm', 'ci')
    require(sorted(os.listdir(out / key)) == FILES)
    for file in FILES:
        require(digest(read(out / key / file)) == m['files'][file])
    for bin_name in ('wiblet-dev', 'wiblet-dev-launch'):
        reply = json.loads(run(out, out / 'node_modules/.bin' / bin_name, '--version', '--json'))
        require(reply['ok'] and reply['result']['version'] == m['version'])
    return dict(installed=m['version'], sha256=digest(data), connected=False)


if __name__ == '__main__':
    try:
        with TemporaryDirectory() as folder:
            print(json.dumps(gate(Path(folder).resolve(), *sys.argv[1:])))
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError):
        sys.exit('Check source, trusted digest, Node 24, npm 11 and new destination. Discard incomplete output.')
