# Look at a local plugin and keep it switched off

## For owners and operators

This is an offline rehearsal with invented data. There is no new admin button or Wiblet command yet. A local operator with filesystem access can inspect a prepared package and retain a private copy. The only installed state here is **off**. Nothing appears on a page, runs a job, changes a database, grants access, selects a provider or sends mail. No key or Docker rebuild is needed.

1. Keep a stationary private copy of the package separate from the store. Use a dedicated local store for one site and stage. Keep both outside any served directory, under trusted parents. Never use a shared upload folder or a live site.
2. Look at the publisher, ID, version and digest. Review the source, requested rights, destinations and both guides separately. A digest identifies bytes. It cannot establish who wrote them or whether they are safe.
3. Keep the reviewed digest independently. The operator supplies it again to install the copy off. A changed package needs fresh review. A second copy of the same bytes changes nothing. Different bytes at an installed version or another publisher for the same ID stop installation.
4. List the store again. Expect the reviewed digest and `state: 'off'`. Keep earlier versions. There is no activation or removal operation here.

For the separate [private Test version selection rehearsal](stage-transition.md), keep the earlier copy. Installing a new version leaves the existing selection in place.

## Try the synthetic example

From the repository root with Node 24 on a local POSIX filesystem, run the following. This example simulates a review with a digest from its own synthetic fixture. Never automate a person's approval this way.

```sh
node --input-type=module <<'JS'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { lookPlugin, installOff, installedOff } from './internal/plugin/store.mts'

const root = await fs.mkdtemp(join(tmpdir(), 'off-example-'))
try {
  const source = join(root, 'source'), store = join(root, 'store')
  for (const dir of [source, store, join(source, 'guides'), join(source, 'site')])
    await fs.mkdir(dir, { mode: 0o700 })
  const guide = await fs.readFile('docs/architecture/02a-plugin-system.md', 'utf8')
  const manifest = JSON.parse(guide.split('`'.repeat(3) + 'json\n')[1].split('`'.repeat(3))[0])
  await fs.writeFile(join(source, 'plugin.json'), JSON.stringify(manifest))
  for (const path of manifest.guides) await fs.writeFile(join(source, path), '# Example')
  await fs.writeFile(join(source, 'site/example.js'), 'throw Error("never run")')
  const pin = await lookPlugin(source)
  console.log(pin)
  await installOff(store, source, pin.digest)
  console.log(await installedOff(store))
} finally {
  await fs.rm(root, { recursive: true, force: true })
}
JS
node --test internal/plugin/store.test.mts internal/plugin/validate.test.mts apps/server/test/plugin-package.test.ts
```

The example and tests remove only their temporary fixtures. In a separate local check, all tracked files under `plugins/forms` at `f9c17ef1fa8d2325c1c417561555745d5d9ceb9a` produced Forms 1.0.4, digest `b645af4528831ff68903b284ac6e801e0ada878fcc3553b6323503a7746877bd`. In the same store, Resend 0.2.0 from `plugins/resend` at `837f0ea5fcbc518a0e1eac04a1a01e807efbea65` had digest `f2fde028253dbe713d43ccf9794040eb908f1636532772cee391eef44a4f4359`. Both reopened off. Every stored file matched its Git bytes. No package code ran.

A provider offer and a consumer request can each be kept off. Neither selects the other or starts a connection. Resend's `provider.json` and adapter are preserved as opaque bytes. The declaration validator checks `plugin.json` only for capability semantics. It cannot enforce a verified sender domain or a sending-only credential. Keep transport disabled until those restrictions, exact endpoint, no redirects, stage selection and separate owner grants are enforced independently.

## If a check stops

- **Changed since review** means the source no longer matches the supplied digest. Recover the reviewed package or review a new version. Never substitute the latest digest automatically.
- **Busy or interrupted** may mean another installer holds `.installing`. Wait for it to finish. After an error the rename may already have succeeded. With all writers stopped, preserve the entire store for diagnosis. Have the operator move a confirmed abandoned lock directory outside the store and recheck every record before retrying. Never clear a lock on a timer.
- **Damage, unexpected contents or unsafe permissions** stop inspection and installation. Keep the store offline. Recover the complete store from a trusted independent copy and compare all pins with the expected history. Do not delete a record or recreate an empty store to make the check pass. No backup or recovery service runs here.
- **Unsupported declaration or missing dependency** means the preview or installation cannot proceed. The store uses the [combined envelope and declaration checks](declarations.md) for preview, copy and reopening. The older standalone [folder inspector](../architecture/02a-plugin-system.md#offline-package-inspection) still refuses mail fields. Keep all declarations intact. This store accepts a single self-contained package per call. Hard dependencies need a future set transaction.

## Developer and agent contract

The [module](../../internal/plugin/store.mts) requires existing store and source directories owned by the process account with mode 0700. Use ordinary local files and a trusted path to each root. No symlinks within the trees, hard-linked files, writable peers, network filesystems or untrusted concurrent uploads. Node pathname operations cannot protect against an attacker swapping parent directories. Permissions do not prevent the owning account from altering or deleting records.

- `lookPlugin(source)` reads one bounded inventory and returns the validated pin. Follow the folder inspector's 256-entry, eight-level, 64 KiB manifest, 1 MiB file and 4 MiB package limits. Empty source folders count against the bounds but are omitted from snapshots and digests.
- `installOff(store, source, reviewedDigest)` takes an exclusive directory lock. It captures each source file once into memory, validates the declarations and digest, and verifies existing history. It writes new files exclusively with mode 0400 under `.installing/copy`, flushes the files and directories, then reads back the copy with the same checks and compares every path and byte with the captured source. A same-filesystem rename to `off-<digest>` publishes the complete record. The store directory is flushed before success. There is no independently mutable status file. Keep at most 32 records, including retained versions.
- `installedOff(store)` checks every record against its name, permissions, declarations and package envelope. It returns only pins and the off state. A simultaneous write may cause refusal or a stale view. This check cannot detect deletion of an entire record, rollback of the root or an attacker rewriting the store and its names. Future consumers must verify against independent approved pins.

The [checks](../../internal/plugin/store.test.mts) exercise concurrent installers, stale locks, changed bytes, collisions and refusal after copying. Power loss, host failure and hostile parent replacement are untested. Before registration, bind verified bytes and retained version history to an authenticated stage transaction with recovery. The registry example at `95bbf0e` uses the same `uses` and `provides` fields as the declaration guide. Its owner grant and selected binding remain separate. Never infer either from an off record. This helper supplies no runtime authority or G3 acceptance.

## Check the built-in examples together

From a clean checkout with Node 24, run `node --test internal/plugin/packages.test.mts`. The [check](../../internal/plugin/packages.test.mts) copies Forms 1.0.4 and Resend 0.2.1 into private temporary directories. It verifies both reviewed byte digests and reopens both packages switched off. Generated files inside a package change the digest.

Only Forms is pinned in the [form build](../../internal/publishing/form.md). The fixture passes each example’s separate privacy line as the required `privacy` option. Both the native and project enquiry pages stay closed. The test supplies a synthetic read export to check the proposed host interface. No operation is exported by installation. The [notification exercise](email-admission.md) needs a separate proposed consumer declaration to try the generic service.
