"""Offline source inventory checks. Uses only disposable private copies."""
import io
import json
from pathlib import Path
import runpy
import shutil
import subprocess
import tarfile
import tempfile
import unittest

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
MODULE = runpy.run_path(str(HERE / 'context.py'))
approved, digest, encode = MODULE['approved'], MODULE['digest'], MODULE['encode']


class Rehearsal(unittest.TestCase):
    def test_archive(self):
        data, manifest = MODULE['rehearsal']()
        self.assertEqual((data, manifest), MODULE['rehearsal']())
        pins = json.loads((HERE / 'sources.json').read_bytes())
        self.assertEqual(len(pins), 81)
        self.assertEqual(json.loads(manifest)['archive'], '2165b210326b8c5faae1d3f98a3701f710d15c567ac921186fda32873aa1e115')
        self.assertEqual(digest(manifest), 'd0e81da95fbbdd44c3be8c30fade38fbb7b42eebb027053e11336f6203138d3e')
        with tarfile.open(fileobj=io.BytesIO(data)) as tar:
            self.assertEqual(tar.getnames(), sorted(pins))
            for member in tar:
                self.assertTrue(member.isfile())
                self.assertEqual(digest(tar.extractfile(member).read()), pins[member.name])

    def test_no_history(self):
        with tempfile.TemporaryDirectory() as output:
            root = Path(output).resolve()
            local = root / HERE.relative_to(ROOT)
            local.mkdir(parents=True)
            for name in ['context.py', 'sources.json']:
                shutil.copyfile(HERE / name, local / name)
            rehearsal = runpy.run_path(str(local / 'context.py'))['rehearsal']
            with self.assertRaisesRegex(ValueError, 'history unavailable'):
                rehearsal()
            # A repository without that commit is no better.
            subprocess.run(['git', 'init', '-q', str(root)], check=True)
            with self.assertRaisesRegex(ValueError, 'history unavailable'):
                rehearsal()
            (local / 'sources.json').write_bytes(b'{}')
            with self.assertRaisesRegex(ValueError, 'Unreviewed'):
                rehearsal()


class Approved(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        self.git('init', '-q')
        self.old = self.commit(b'old')
        self.now = self.commit(b'current')

    def git(self, *args):
        return subprocess.run(['git', '-C', str(self.root), '-c', 'user.name=Example', '-c', 'user.email=example@example.com',
                               '-c', 'commit.gpgsign=false', *args], check=True, capture_output=True, text=True).stdout.strip()

    def commit(self, data):
        (self.root / 'a.txt').write_bytes(data)
        (self.root / 'b.txt').write_bytes(b'same')
        self.git('add', 'a.txt', 'b.txt')
        self.git('commit', '-qm', 'Example')
        sources = encode({'a.txt': digest(data), 'b.txt': digest(b'same')})
        return [self.git('rev-parse', 'HEAD'), self.git('rev-parse', 'HEAD^{tree}'), sources, digest(sources)]

    def refuse(self, approval, message):
        with self.assertRaisesRegex(ValueError, message):
            approved(self.root, *approval)

    def test_current(self):
        data, manifest = approved(self.root, *self.now)
        record = json.loads(manifest)
        self.assertEqual([record['commit'], record['tree'], record['archive']], [*self.now[:2], digest(data)])
        with tarfile.open(fileobj=io.BytesIO(data)) as tar:
            self.assertEqual(tar.extractfile('a.txt').read(), b'current')

    def test_stale(self):
        # Git still has the old bytes. They must not stand in for this checkout.
        self.refuse(self.old, 'not the approved commit')
        self.refuse([*self.now[:2], *self.old[2:]], 'Source changed: a.txt')
        self.refuse([MODULE['COMMIT'], MODULE['TREE'], (HERE / 'sources.json').read_bytes(), MODULE['INVENTORY']],
                    'history unavailable')

    def test_drift(self):
        file = self.root / 'a.txt'
        file.write_bytes(b'edited')
        self.refuse(self.now, 'Source changed: a.txt')
        file.unlink()
        self.refuse(self.now, 'regular pinned file')
        file.symlink_to('b.txt')
        self.refuse(self.now, 'regular pinned file')

    def test_approval(self):
        commit, tree, sources, pin = self.now
        self.refuse([commit, self.old[1], sources, pin], 'disagree')
        self.refuse(['HEAD', tree, sources, pin], 'full commit')
        self.refuse(['f' * 40, tree, sources, pin], 'history unavailable')
        self.refuse([commit, tree, sources + b' ', pin], 'Unreviewed')
        for names in [{}, {'../a.txt': digest(b'current')}, {'missing.txt': digest(b'')}]:
            other = encode(names)
            self.refuse([commit, tree, other, digest(other)], 'regular pinned file')


if __name__ == '__main__':
    unittest.main()
