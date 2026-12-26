"""Materialize a closed Test build context in memory. No builder or daemon.

rehearsal() repeats the historical fixture. approved() checks a real export.
"""
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tarfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
# The rehearsal only. Never a default for approved().
COMMIT = '68b741af11b23b713bca8fc113fb3451c217cc0f'
TREE = '511d6a031166da2ea4c8d6faf665bf0abf76a6c3'
INVENTORY = '91cd24eae5ce4b262f1feef9136b77e5801f050f8fffa02341a981080ff12441'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def encode(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':')).encode()


def git(root, *args, data=None):
    # No setting from outside may point at another repository, and nothing is downloaded.
    env = {key: value for key, value in os.environ.items() if not key.startswith('GIT_')}
    env['GIT_NO_LAZY_FETCH'] = '1'
    try:
        return subprocess.run(['git', '--no-replace-objects', '--literal-pathspecs', '-C', str(root), *args],
                              input=data, env=env, capture_output=True, check=True, timeout=60).stdout
    except (OSError, subprocess.SubprocessError):
        raise ValueError('Git history unavailable') from None


def history(root, commit, tree, names):
    """The exact bytes of these files at a commit. Never fetches a missing one."""
    if not all(isinstance(pin, str) and re.fullmatch('[a-f0-9]{40}', pin) for pin in (commit, tree)):
        raise ValueError('Expected a full commit and tree')
    # A copy inside some other repository must not borrow that one's history.
    if Path(git(root, 'rev-parse', '--show-toplevel').decode().rstrip('\n')).resolve() != root:
        raise ValueError('Git history unavailable')
    if git(root, 'rev-parse', '--verify', commit + '^{tree}').decode().strip() != tree:
        raise ValueError('Commit and tree disagree')
    blobs = {}
    for row in git(root, 'ls-tree', '-r', '-z', '--full-tree', commit).decode().split('\0')[:-1]:
        info, name = row.split('\t', 1)
        mode, kind, blob = info.split()
        if kind == 'blob' and mode in ('100644', '100755'):
            blobs[name] = blob
    if not names or not set(names) <= set(blobs):
        raise ValueError('Expected a regular pinned file')
    out = io.BytesIO(git(root, 'cat-file', '--batch', data=''.join(blobs[name] + '\n' for name in names).encode()))
    files = {}
    for name in names:
        head = out.readline().decode().split()
        if head[:2] != [blobs[name], 'blob']:
            raise ValueError('Git history unavailable')
        files[name] = out.read(int(head[2]))
        out.read(1)
    return files


def bundle(files, pins, commit, tree):
    entries = []
    output = io.BytesIO()
    with tarfile.open(fileobj=output, mode='w', format=tarfile.USTAR_FORMAT) as tar:
        for name, expected in sorted(pins.items()):
            data = files[name]
            if len(data) > 1_000_000:
                raise ValueError('Expected a regular pinned file')
            if digest(data) != expected:
                raise ValueError('Source changed: ' + name)
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
            entries.append(dict(path=name, size=len(data), sha256=expected, mode='0644',
                                origin=commit))
    archive = output.getvalue()
    return archive, encode(dict(format=1, platform='linux/arm64', commit=commit, tree=tree,
                                files=entries, archive=digest(archive), size=len(archive), activation=False))


def inventory(data, expected):
    if digest(data) != expected:
        raise ValueError('Unreviewed input list')
    return json.loads(data)


def rehearsal():
    """The fixture: always the same old files, read from Git. Says nothing about this checkout."""
    pins = inventory((HERE / 'sources.json').read_bytes(), INVENTORY)
    return bundle(history(ROOT, COMMIT, TREE, pins), pins, COMMIT, TREE)


def approved(root, commit, tree, sources, expected):
    """A real export: this checkout must be the approved commit, byte for byte in every listed file.

    The approver supplies all four values. Nothing falls back to the rehearsal or to Git's copy.
    """
    root = Path(root).resolve()
    pins = inventory(sources, expected)
    committed = history(root, commit, tree, pins)
    if git(root, 'rev-parse', '--verify', 'HEAD').decode().strip() != commit:
        raise ValueError('Checkout is not the approved commit')
    files = {}
    for name in pins:
        file = root / name
        if file.resolve() != file or not file.is_file() or file.stat().st_size > 1_000_000:
            raise ValueError('Expected a regular pinned file')
        files[name] = file.read_bytes()
        if files[name] != committed[name]:
            raise ValueError('Source changed: ' + name)
    return bundle(files, pins, commit, tree)


if __name__ == '__main__':
    mode, *args = sys.argv[1:] or ['']
    if mode == 'rehearsal' and not args:
        data, manifest = rehearsal()
    elif mode == 'approved' and len(args) == 4:
        data, manifest = approved(ROOT, args[0], args[1], Path(args[2]).read_bytes(), args[3])
    else:
        sys.exit('Use: context.py rehearsal, or context.py approved COMMIT TREE INVENTORY_FILE INVENTORY_SHA256')
    print(encode(dict(mode=mode, files=len(json.loads(manifest)['files']), archive=digest(data),
                      manifest=digest(manifest), activation=False)).decode())
