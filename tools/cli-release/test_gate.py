import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

class ReleaseTest(unittest.TestCase):
    def test_install_and_refusals(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            def run(*args, ok=True):
                p = subprocess.run([sys.executable, Path(__file__).with_name('gate.py'), *args], capture_output=True)
                self.assertEqual(p.returncode, 0 if ok else 1)
                if ok:
                    return json.loads(p.stdout)
                self.assertFalse(p.stdout)
            bundle = root / 'bundle'
            oid = subprocess.check_output(['git','rev-parse','HEAD'],cwd=Path(__file__).parent,text=True).strip()
            result = run('build', oid, bundle)
            pin = result['manifestSha256']
            archive = bundle / result['archive']
            manifest = bundle / 'manifest.json'
            old = archive.read_bytes()
            dest = root / 'consumer'
            run('install',bundle,pin,dest)
            run('install',bundle,pin,dest,ok=False)
            target = root / 'denied'
            def denied():
                run('install',bundle,pin,target,ok=False)
                self.assertFalse(target.exists())
            run('install',bundle,'0'*64,target,ok=False)
            raw = manifest.read_bytes()
            manifest.write_bytes(raw+b' ')
            denied()
            manifest.write_bytes(raw)
            archive.write_bytes(old[:-1]+bytes([old[-1]^1]))
            denied()
            archive.write_bytes(old)
            archive.rename(root/'actual')
            archive.symlink_to(root/'actual')
            denied()

if __name__ == '__main__':
    unittest.main()
