"""Join two immutable local source revisions in a disposable directory. No network."""
from pathlib import Path
from subprocess import check_output, run
from tempfile import TemporaryDirectory
import shutil
import os

os.environ.update(GIT_NO_LAZY_FETCH="1", GIT_NO_REPLACE_OBJECTS="1", GIT_ALLOW_PROTOCOL="")

sdk = '8832b2b4595537f8cde69407f11eee4e37e08903'
central = 'eb98de1a6675b13771d52867fd571c4a644040d4'
here = Path(__file__).resolve().parent
root = here.parents[1]


def export(ref, folder, paths):
    files = check_output(['git', 'ls-tree', '-r', '--name-only', ref, '--', *paths], cwd=root, text=True)
    for name in files.splitlines():
        dest = folder / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(check_output(['git', 'show', f'{ref}:{name}'], cwd=root))


with TemporaryDirectory(prefix='calendar-guard-') as tmp:
    work = Path(tmp)
    plugin = ['internal/plugin/validate.mts', 'internal/plugin/declarations.mts']
    export(sdk, work / 'kit', plugin + ['LICENSE'] + ['tools/plugin-sdk/' + name for name in
        ('build.mjs', 'index.mjs', 'plan.mjs', 'inputs.mjs', 'index.d.mts', 'README.md', 'example.mjs', 'template',
         'management.check.mjs', 'mount-g3.mjs', 'acquisition.mts', 'management.mts', 'management.sql')])
    modules = work / 'node_modules/@wiblet'
    modules.mkdir(parents=True)
    run(['node', 'kit/tools/plugin-sdk/build.mjs', modules / 'plugin-kit'], cwd=work, check=True)
    export(central, work, plugin + ['internal/plugin/store.mts', 'internal/publishing/delivery.ts',
        'internal/operations/registration.mts', 'internal/operations/catalogue.mts',
        'apps/admin/src/agent-permissions.ts', 'apps/server/src/agent-stage-grants.ts',
        'apps/server/src/off-inspection.ts', 'apps/server/src/mcp/site-tools.ts',
        'apps/server/src/mcp/plugin-catalogue.ts', 'apps/server/src/releases/review-contract.ts'])
    # Exercise the current service registry separately from the historical OFF inspection.
    assembler = '68b741af11b23b713bca8fc113fb3451c217cc0f'
    export(assembler, work / 'issuer', [
        'internal/operations/registration.mts', 'internal/operations/catalogue.mts',
        'apps/server/src/owner-lineage.ts', 'apps/server/src/releases/stage-contributors.ts'])
    shutil.copytree(here / 'snapshot', work / 'snapshot')
    (work / 'snapshot').chmod(0o700)
    shutil.copyfile(here / 'guard.check.mjs', work / 'guard.check.mjs')
    run(['node', 'guard.check.mjs', here], cwd=work, check=True)

    export('f956bc44147e9d0857a72cf64100b587183c6d89', work, ['internal/plugin/project-lock.mts'])
    shutil.copytree(here / 'schedule', work / 'schedule')
    (work / 'schedule').chmod(0o700)
    shutil.copyfile(here / 'owner.check.mjs', work / 'owner.check.mjs')
    # The SDK's overlay reads its own pinned server sources from the local Git object database.
    git_dir = check_output(['git', 'rev-parse', '--absolute-git-dir'], cwd=root, text=True).strip()
    run(['node', 'owner.check.mjs'], cwd=work, check=True, env={**os.environ, 'GIT_DIR': git_dir})

    # The owner-channel and creator checks stay in independent source roots.
    channel = 'ff5ce54b9146cecedcb712b12e67b284d81441d9'
    creator = '9366224635fc2217190a612700fb96bf16383933'
    export(channel, work / 'channel', plugin + [
        'internal/plugin/store.mts', 'internal/publishing/delivery.ts', 'apps/bridge/src/folder.ts',
        'internal/bridge/link.ts', 'internal/bridge/private.ts', 'internal/bridge/post.ts',
        'tools/plugin-sdk/owner-channel.mts', 'tools/plugin-sdk/dispatch-owner.mts',
        'tools/plugin-sdk/off-transaction.mts', 'tools/plugin-sdk/acquisition.mts', 'tools/plugin-sdk/paired-off.mts'])
    export(creator, work / 'creator', [
        'apps/admin/src/agent-permissions.ts', 'apps/server/src/agent-stage-grants.ts'])
    shutil.copyfile(here / 'signed.check.mjs', work / 'signed.check.mjs')
    run(['node', 'signed.check.mjs'], cwd=work, check=True)
