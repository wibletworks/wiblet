"""Materialize a closed Test build context in memory. No builder or daemon."""
import hashlib
import io
import json
from pathlib import Path
import tarfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
COMMIT = '68b741af11b23b713bca8fc113fb3451c217cc0f'
TREE = '511d6a031166da2ea4c8d6faf665bf0abf76a6c3'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def encode(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':')).encode()


def context():
    pins = (HERE / 'sources.json').read_bytes()
    if digest(pins) != '91cd24eae5ce4b262f1feef9136b77e5801f050f8fffa02341a981080ff12441':
        raise ValueError('Unreviewed input list')
    entries = []
    output = io.BytesIO()
    with tarfile.open(fileobj=output, mode='w', format=tarfile.USTAR_FORMAT) as tar:
        for name, expected in sorted(json.loads(pins).items()):
            file = ROOT / name
            if file.resolve() != file or not file.is_file() or file.stat().st_size > 1_000_000:
                raise ValueError('Expected a regular pinned file')
            data = file.read_bytes()
            if digest(data) != expected:
                raise ValueError('Source changed: ' + name)
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
            entries.append(dict(path=name, size=len(data), sha256=expected, mode='0644',
                                origin=COMMIT))
    archive = output.getvalue()
    return archive, encode(dict(format=1, platform='linux/arm64', commit=COMMIT, tree=TREE,
                                files=entries, archive=digest(archive), size=len(archive), activation=False))


if __name__ == '__main__':
    data, manifest = context()
    print(encode(dict(files=len(json.loads(manifest)['files']), archive=digest(data),
                      manifest=digest(manifest), activation=False)).decode())
