"""Assemble reviewed local inputs without changing a branch or starting a service."""
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = '04a061878e96b0dea9e10077cc5c404a5b260785'
FORMS = 'e529a069772c75c3076a32211764dbc736fc5a89'
PROVIDER = '81e7118ccde2d5117682e0065ceab97de4063038'
FILES = ['apps/bridge/src/forms-receipt.ts', 'apps/bridge/recovery/forms-receipt.sql',
         'tools/forms-receipts/offline.test.mjs', 'tools/forms-receipts/transaction.mjs']


def assemble(dest):
    for oid, paths in [
        (BASE, ['internal', 'apps/bridge', 'apps/server/tsconfig.json', 'apps/admin/tsconfig.json',
                'apps/server/package.json', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']),
        (FORMS, ['plugins/forms-1.1.1', 'tools/forms-notices/inputs.mjs', 'tools/forms-notices/recorder.mjs',
                 'apps/bridge/src/form-notice-admission.ts', 'internal/plugin/form-notice-worker.mts',
                 'internal/plugin/form-notifications.mts']),
        (PROVIDER, ['internal/plugin/provider-stage.mts', 'apps/bridge/recovery/provider-stage.sql',
                    'apps/bridge/recovery/provider-journal.sql']),
    ]:
        data = subprocess.check_output(['git', '--no-replace-objects', 'archive', oid, *paths], cwd=ROOT)
        subprocess.run(['tar', '-xf', '-'], input=data, cwd=dest, check=True)
    for name in FILES:
        (dest/name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT/name, dest/name)


if __name__ == '__main__':
    with tempfile.TemporaryDirectory(prefix='forms-receipts-') as folder:
        assemble(Path(folder))
        subprocess.run(['node', '--test', 'tools/forms-receipts/offline.test.mjs',
                        'internal/plugin/providers.test.mts', 'apps/bridge/test/jobs.test.ts'], cwd=folder, check=True)
