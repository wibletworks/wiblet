"""Offline source inventory checks. Uses only a disposable private copy."""
import io
import json
from pathlib import Path
import runpy
import shutil
import tarfile
import tempfile
import unittest

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]


class Inventory(unittest.TestCase):
    def test_archive(self):
        context = runpy.run_path(str(HERE / 'context.py'))['context']
        data, manifest = context()
        self.assertEqual((data, manifest), context())
        pins = json.loads((HERE / 'sources.json').read_bytes())
        self.assertEqual(len(pins), 81)
        self.assertEqual(json.loads(manifest)['archive'], '2165b210326b8c5faae1d3f98a3701f710d15c567ac921186fda32873aa1e115')
        with tarfile.open(fileobj=io.BytesIO(data)) as tar:
            self.assertEqual(tar.getnames(), sorted(pins))
            for member in tar:
                self.assertTrue(member.isfile())
                self.assertEqual(tar.extractfile(member).read(), (ROOT / member.name).read_bytes())

    def test_drift(self):
        with tempfile.TemporaryDirectory() as output:
            root = Path(output)
            local = root / HERE.relative_to(ROOT)
            local.mkdir(parents=True)
            for name in ['context.py', 'sources.json']:
                shutil.copyfile(HERE / name, local / name)
            context = runpy.run_path(str(local / 'context.py'))['context']
            with self.assertRaises(ValueError):
                context()
            (root / 'LICENSE').write_bytes(b'changed')
            with self.assertRaisesRegex(ValueError, 'Source changed'):
                context()
            (local / 'sources.json').write_bytes(b'{}')
            with self.assertRaisesRegex(ValueError, 'Unreviewed'):
                context()


if __name__ == '__main__':
    unittest.main()
