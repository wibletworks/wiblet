# Plugin kit 0.3.0

Local Node 24 rehearsal for contract 1. Keep this package private. Its example reads the four fixed files of the supplied Guestbook template. Any other file requires an updated inventory. The host must independently inspect every file before retaining a package.

In a new disposable project containing this SDK at `node_modules/@wiblet/plugin-kit`, run

```sh
cp -R node_modules/@wiblet/plugin-kit/template guestbook
cp node_modules/@wiblet/plugin-kit/example.mjs .
node example.mjs
node --input-type=module -e "import {valid} from './inputs.mjs'; console.log(valid('guestbook.browse',JSON.stringify({columns:['state'],offset:0,limit:10})))"
```

Expect one Guestbook pin, an empty tool list and true. Inspect report.json, inputs.d.mts and inputs.mjs. The example refuses to overwrite files. Generate in a fresh directory after changes. Preserve reviewed outputs and old package versions separately.

## Public API

Import `generate` and `validatePlugins` by package name. Supply trusted stationary maps of relative file names to unmodified Uint8Array bytes, including guides. Never import the plugin. A manifest code field is invalid. Opaque files such as run.js may be present in a full file map. They affect the digest and are never loaded or executed. The fixed example rejects additional files. `validatePlugins([files], history)` checks up to 32 packages together. Each history entry and returned pin contains id, publisher, version and digest. Supply the full trusted stage history to catch substituted publishers or changed bytes at an existing version. An empty history is only a local preview.

`generate(files, history)` checks one self-contained package. It returns report, declarations, validator and the local valid function. Keep output outside the package. The digest covers package bytes only. It proves neither approval nor authenticity. Recheck the pin and regenerate with the reviewed SDK before trusting generated files.

Use compact JSON.stringify input. List accepts a nonempty, duplicate-free selection from form and state, in either order. Each column must appear in the target table's list and must be absent from personal. Self-links and answer fields are unsupported. The page takes offset 0–100000 and limit 1–50. Move takes a lowercase UUID ref, positive safe integer version, 16–64 letter, digit, underscore or hyphen key and declared destination state. Generated Inputs types describe structure. Always run valid for bounds and exact fields. Passing says nothing about row access, transition legality or conflicts.

The optional admin.json uses the exact compact property order in the example, one all page with a list and one move on the same table. Use a short ASCII title. A list with no supported columns or a move with personal state is excluded. A page referencing either excluded operation fails generation. This is a narrow offline subset. Nothing registers a page. Keep project views outside the package.

Each MCP candidate requests its own declared human right and scope. Tools remain empty. Never register candidates, infer grants, expose private fields to agents or execute a request from this report. Unsupported operations and visitor submissions appear only as exclusions. A provider has no send tool. Missing authority, disabled plugins, incompatible versions and uncertain writes must stop execution.

Generated reports always start off. Activation, migration, removal, recovery, public exports, identity, provider selection, MCP transport and live operations require separate host review. No credentials or personal records belong in this exercise.

## Plan a local project and compare discovery

Import `planProject` and `checkRegistration` from `@wiblet/plugin-kit`. Supply one to 32 complete, trusted stationary package maps, including every hard dependency. The second argument to planProject is trusted pin history. Supply it even when empty for a fresh project. The kit never accesses Git or resolves a source for you.

```js
const plan = planProject(packages, history)
const lockText = JSON.stringify(plan.lock)
const result = checkRegistration(packages, history, hostLock, hostDiscovery)
```

Keep lockText as a candidate for wiblet.plugins.json. Place each selected package under plugins followed by its ID. Every selected package is required in this local profile. Omit an optional provider from the set if you do not require its package. A service request never selects a provider. The prepare array orders dependencies before consumers and names direct dependencies by full pin. It describes off copies only. It cannot install, enable, upgrade or remove anything. Preserve prior versions and recover the original reviewed bytes on mismatch.

Use only parsed data from a trusted, isolated conformance host for hostLock and hostDiscovery. The first is the format 1 lock returned by the host reader. The second is the proposed complete version 1 discovery object for that exact set. No discovery route is required or installed. Do not pass the kit's expected result as evidence. A partial result fails comparison. Never widen a real agent's access to pass a test.

The kit checks all declared operations, including visitor and separately reviewed actions excluded from generated inputs. A delegable descriptor is a classification only. A successful comparison returns compatible true and registered false. There is no grant check, navigation parsing, permission decision, tool installation or invocation in this API.

## Stage review proposals

Import `reviewStage` from `@wiblet/plugin-kit`. Its three arguments are one complete package map, a StageReview and an async function that reads Held. The exported types in index.d.mts define the exact keys. This optional offline comparison accepts only one self-contained package. It has no authenticated connection. For a rehearsal use synthetic data only.

```js
const { pin } = generate(files).report
const request = { action: 'install-off', site: 'demo', stage: 'test', database: 'test_db',
  epoch: 1, generation: 0, policy: 'a'.repeat(64), sourcePin: 'b'.repeat(64), pin }
const rehearsal = async () => ({ ...request, state: 'absent', current: true, history: [] })
const result = await reviewStage(files, request, rehearsal)
```

Expect proposed off and applied false. Never use this echo as authority. A host would have to independently authenticate the current decision, read the complete stage pin history and recompute the exact source and policy fingerprints. Supply fresh plain snapshots with the same request fields from that trusted host, current true, history and state. Both reads must agree. A fingerprint is 64 lowercase hex characters. The source fingerprint binds the reviewed source identity independently of the file digest. The site and database labels allow 1–128 ASCII letters, digits, underscore and hyphen. Stages are dev, test and production. Epoch starts at one and generation at zero.

Install-off accepts a previously absent family. Activate requires an explicit new decision for one retained off pin without services. Withdraw proposes closing admission for an off or enabled pin while retaining history. Withdrawn pins cannot reactivate. Replacing a version, approving service use, changing sources, applying a decision and enforcing replay protection all require separate host work. An unavailable result means stop and obtain fresh host evidence. Never retry a write on that basis. This API grants nothing even when the proposed state is enabled.
