# Build a plugin from the Guestbook template

Start with four files and finish with a validated package, a preview of two admin pages and a candidate project lock. You can do this on a laptop without a Wiblet account or running site. Use invented data. **Stop before installation.** The private Test supervisor currently accepts a specific reviewed Forms package. It cannot deploy your Guestbook.

## 1. Build the kit and create a workspace

Use the checkout containing **plugin kit 0.4.0**, Node 24, npm 11 and TypeScript 5.7.3 on PATH. Run the blocks in order in one POSIX shell from the repository root. The [template repository and public SDK](../decisions/009-plugin-repositories.md) are planned. Today the starter comes from the private local archive. Keep the archive and review files outside your project.

```sh
root=$(pwd)
out=$(mktemp -d)
node --version
npm --version
tsc --version
node tools/plugin-sdk/build.mjs "$out/kit"
(cd "$out" && npm pack --offline --ignore-scripts ./kit && shasum -a 256 *.tgz)
mkdir "$out/author"
cd "$out/author"
printf '%s\n' '{"private":true,"type":"module"}' > package.json
npm install --offline --ignore-scripts --no-audit --no-fund ../wiblet-plugin-kit-0.4.0.tgz
cp -R node_modules/@wiblet/plugin-kit/template guestbook
cp node_modules/@wiblet/plugin-kit/example.mjs .
node example.mjs
```

Expect a Guestbook pin and an empty tool list. Inspect `report.json`, `inputs.d.mts` and `inputs.mjs`. The example refuses to overwrite them. Use a fresh workspace for each build. Record the checkout revision, compiler version and archive hash. For a supplied archive, compare its hash with a separately trusted value before installation. See [archive verification](author-kit.md).

## 2. Understand the package before changing it

Run the supplied example unchanged first. For your own plugin, replace the example identity, names, operations and references together. Keep the [contract 1 manifest](declarations.md) and [SDK types](../../tools/plugin-sdk/index.d.mts) open.

| File under `guestbook/` | Decision to review |
| --- | --- |
| `plugin.json` | Set ID, publisher, version and exact dependencies. Declare tables, personal columns, retention, visitor input, operations and human rights. Guestbook lists form and state. Its message and answers stay private. |
| `admin.json` | Keep the compact encoding and field order in the [example](../../tools/plugin-sdk/template/admin.json). Check the list and move against the same table. |
| `guides/use.md` | Explain what staff can see, how to handle a message and when to stop. |
| `guides/build.md` | Explain dependencies, permissions, data changes, recovery and known limits for operators and agents. |

The example checks exactly those four regular files. A custom inventory must account for every byte, including extra files and guides. Pass trusted, stationary maps of relative paths to raw bytes to `validatePlugins`. Keep generated code outside the package. Never import a plugin to discover its declarations.

## 3. Test both acceptance and refusal

```sh
node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import { valid } from './inputs.mjs'
const browse = columns => valid('guestbook.browse', JSON.stringify({ columns, offset: 0, limit: 10 }))
assert.equal(browse(['state']), true)
assert.equal(browse(['message']), false)
assert.equal(browse(['state', 'state']), false)
JS
(cd "$root" && node --test tools/plugin-sdk/author.test.mjs internal/plugin/validate.test.mts apps/admin/test/plugin-pages.test.ts)
```

The assertions finish silently on success. The repository tests exercise a cold install, strict consumer types, invalid declarations and native page checks. Use the [typed consumer](../../tools/plugin-sdk/consumer.mts) as a model. Types describe shape. The generated validator checks bounds and allowed fields. The host must still check the actor, stage, rows, transition and current revision.

## 4. Compare a managed page and a site-owned view

```sh
cp -R node_modules/@wiblet/plugin-kit/project .
node project/review.mjs > preview.json
```

The [review script](../../tools/plugin-sdk/project/review.mjs) reads the **bundled template**, even if you edited your local copy. In `preview.json` compare the plugin’s **Messages** table with the site’s **Inbox** list. The plugin keeps `mark` private and exports `browse`. Change the title in `project/views.json`, keeping compact JSON without a final newline. Run `node project/review.mjs > changed.json`. Compare `extension.digest` with the original. It should change while `pin` and `registration` stay fixed. Add `"move":{"operation":"mark","right":"handle"}` to the site page object and rerun. Expect “Registration preview unavailable”. Restore the original view before continuing.

For a custom package, call `previewRegistration` with your own files, trusted history, exact registration and separately reviewed site revision. Keep site overrides in project source and leave the retained plugin untouched. A site can change presentation within the exported contract. It cannot add rights. Use [native page blocks and fallbacks](admin-pages.md) and compare the [Forms project example](workbench-forms.md). This preview registers no navigation or executable UI.

## 5. Generate the local project lock

Run this immediately after checking the unchanged four-file Guestbook example. It creates an isolated project under `site/` and refuses an existing directory.

```sh
node --input-type=module <<'JS'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { planProject } from '@wiblet/plugin-kit'
const paths = ['plugin.json', 'admin.json', 'guides/use.md', 'guides/build.md']
const files = new Map(paths.map(path => [path, readFileSync('guestbook/' + path)]))
const plan = planProject([files], [])
mkdirSync('site')
mkdirSync('site/plugins/guestbook/guides', { recursive: true })
for (const [path, bytes] of files) writeFileSync('site/plugins/guestbook/' + path, bytes, { flag: 'wx' })
writeFileSync('site/wiblet.plugins.json', JSON.stringify(plan.lock), { flag: 'wx' })
console.log(plan.prepare)
JS
```

Compare the printed OFF pin with `report.json` and the lock. The lock points to `plugins/guestbook` relative to the project. For a real review supply all hard dependencies and trusted stage history instead of the empty array. Inspect dependency order and compare the lock with an independent host read. Reject missing dependencies, a publisher substitution or changed bytes at an existing version. See [project planning and compatibility](../../tools/plugin-sdk/README.md#plan-a-local-project-and-compare-discovery).

## 6. Decide whether you need a provider

A plugin can request a service without requiring a particular implementation. [Forms](declarations.md) requests `email.transactional` major 1 for `submission.notice`. [Resend](resend-api.md) is one implementation. Keep provider selection and mailbox approval out of visitor input. A saved enquiry can remain silent. Check [provider registration](provider-registry.md) and [synthetic capture](resend-capture.md) separately. Use no real keys or recipients. Neither a lock nor a successful capture establishes live delivery.

## 7. Hand off an immutable version

Give the reviewer the original files, source revision, package pin, lock, SDK version, registration and project hashes, both guides and test results. Bump the package version for any byte change. Retain old bytes. Check contract and service majors, dependency pins, data migrations and recovery compatibility before each upgrade. A digest identifies bytes. It cannot authenticate a publisher or approve a source. The kit provides no public signing or publishing command.

| Boundary | What to verify |
| --- | --- |
| Local OFF rehearsal | Follow the [offline store](offline-store.md). Reopen the exact copy and check its pin and OFF status. The SDK’s `reviewStage` returns a proposal with `applied: false`. |
| Supervised Test delivery | For **Forms 1.1.1 only**, follow the [private supervisor](test-off-supervisor.md) and [owner signature procedure](test-owner-signer.md). Require strict MFA, paired Test storage, an independently reviewed source, current leases, signed plan and separate intent and delivery decisions. Verify both retained copies and the receipt. Keep keys in the vault. |
| Activation | Verify a fresh stage decision, compatible schema, current rights and recovery point. Review and activate the exact release separately. Opening visitor intake and approving notices are separate decisions. No approval carries to another stage. |
| Upgrade or rollback | In the [selection rehearsal](stage-transition.md), retaining a new version leaves the previous selection in place. Switching or returning to a compatible retained version needs a new approved release. Withdrawal has no automatic fallback. Selection cannot undo a migration. Stop on an uncertain write and reconcile before retrying. |

The selection rehearsal is an in-memory model. A general third-party installer, durable upgrade and rollback workflow, public registry and production deployment remain outside this walkthrough.

## 8. Check what a developer or agent can actually use

- **Local development.** The [developer CLI](../../tools/developer-cli/README.md) rehearses project workflows offline. The [Personal Development Bridge](../architecture/21a-developer-cli.md#personal-development-bridges) requires owner review and separate developer and device confirmation. Its synthetic driver demonstrates the contract only. No installed CLI pairing, Test deployment or live preview follows from these commands.
- **Documentation.** Search the built documentation site for “Guestbook” or follow the walkthrough link from [Plugin declarations](declarations.md) under Build. The [installed manual](installation-manual.md) has a separate catalogue. Package guides need a reviewed version, current stage selection and audience rights. In the installed Workbench, open **Help → Installation manual → Build a plugin** for the [short guide](../reference/build-plugin.md). Its topic ID is `core/wiblet/build-plugin/en`. This full walkthrough stays in the repository.
- **MCP.** Start with `tools/list`. If offered, use [manual operations](../../apps/server/src/mcp/installed-paths.ts) `core_docs_search_v1`, `core_docs_describe_v1`, `core_docs_read_v1` and `core_docs_related_v1` with their advertised schemas. Recheck the stage and version. Never treat missing visibility as permission. The generated candidates grant nothing. `checkRegistration` compares complete authorized discovery in a controlled fixture and returns `registered: false` even on success.
