# Try plugin operations with synthetic records

**Offline exercise for developers and operators.** No screen, endpoint, grant, database or receipt is active. Nothing sends mail. Use invented data only. The [declarations](declarations.md) name the available operations. The [synthetic host](../../internal/plugin/operations.mts) exercises their rules in memory. This is a provisional example for contract 1. Keep project views unregistered.

From the repository root with Node 24 run

```sh
node --test internal/plugin/operations.test.mts
```

All seven [examples](../../internal/plugin/operations.test.mts) passed with Node 24.22.1. They build a package from the documented manifest and exercise a second package with different operation names. A separate local check with Forms 1.0.4 at `f9c17ef` added an invented question and read back only its form and state alongside the row reference and version. Restart the exercise for an empty store. No cleanup or migration is needed.

## A project dashboard

An owner picks a reader on Test. The host approves the project page for `forms.read` and only the form and state. The project can ask the host for one page with this string.

```json
{"operation":"forms.read","input":{"columns":["form","state"],"offset":0,"limit":10}}
```

Expect `result` equal to `page` and a `rows` array. Each item has an opaque `ref`, positive `version` and `values` such as `{"form":"question","state":"new"}`. Asking for name, filtering on a hidden state or changing a note without handle throws. Show an unavailable list on failure and clear old results on a stage or grant change. Keep the ordinary list available if the project page is removed.

## What the host supplies

Call `syntheticOperations(scope, packages, checked)` once per site, stage and exact package. Use private stationary file maps as for `validatePlugins`. The host checks fresh copies against the expected publisher, ID, version and digest. Supply reviewed form definitions for that pin only. The package and form snapshots are private. Changing a pin requires a fresh review and instance. Moving existing records, retained forms and attempts across upgrades remains unresolved.

Call the returned function with **fresh trusted access** and the request string. Keep this function, access and all package bytes outside project and plugin code. Only the string may come from the page. Use compact `JSON.stringify` output up to 200,000 UTF-8 bytes with exactly `operation` and `input`. No duplicate keys, actor, stage, table, rights, queries or executable code.

- Bind each authorised call to the enabled pin, site, stage and qualified operation. The mock trusts these host decisions. It cannot authenticate or detect a stale grant supplied by its own host.
- For a person supply the authenticated actor, current plugin rights, target table, permitted row references or explicit `all`, and permitted columns for this operation. Ownership, membership and editing confer nothing by themselves. Agents have no access.
- For a project supply the approved public operations and columns for the current view instead of `standard`. These narrow the person's grant. Project calls also require read in this example. The host must already have checked registration, public export, row restrictions and any confirmation or download policy. Never let the caller select the view or ask for a table directly.

| Declared action | Input and effect |
| --- | --- |
| list · read | 1–32 distinct allowed list columns including optional state metadata, offset 0–100000 and limit 1–50. Optional exact state filter. Apply visibility and filter before paging in insertion order. No counts. |
| export · export | Same paging and filter. Only explicitly permitted table columns. Hidden or deleted links become null. Returns projected rows only. No file generation. |
| move · handle | Current ref, version and key plus state. Only a different declared destination with state access. |
| set · handle | Current ref, version and key plus column and value. One declared writable text field. Submitted fields cannot overlap writable fields. |
| delete · delete | Current ref, version and key. Removes one permitted row. |
| add · visitor | Form ID in `form`, exact `digest` and named string `fields` only. An approved visitor call cannot read back any record. |

Changes return `changed`. Reload after a conflict and review the saved version. The mock refuses a reused change key per actor, even for another action. It has no reconciliation service. Never retry an uncertain destructive action with a new key. Keys follow the [attempt grammar](../../internal/bridge/visit.ts).

## Checked submissions

Supply the approved digest, stable attempt key and trap decision through visitor access. The mock matches a private `CheckedForm` by digest and checks ID and target. It assumes the compiler has already authenticated the digest and bound questions, required flags and privacy text. It cannot derive that binding from the declaration.

Use 1–50 distinct questions. Each value has at most 5,000 UTF-16 units. Required values must contain at least one character outside the Unicode separator, control and format categories. A zero-width space or escape character alone fails. Embedded joiners in words and emoji stay intact. Optional omissions count as empty strings. Line, long and email map by exact column name and type. This example accepts a limited ASCII email syntax. Additional questions, including calendar dates in `YYYY-MM-DD`, need an explicit answers column and keep their original labels. No files. The host supplies a reviewed initial state. Trapped submissions take the declared spam state.

A new attempt returns `added`. The same operation, form, digest and ordered answers with the same key return `replay`, even after deletion. Changed answers with that key fail. Independent matches within the declared window keep both records and link to the earlier one. Only a private keyed comparison survives deletion in the attempt map alongside the key. These decisions last only in this instance. They never confirm receipt.

The [Bridge design](../architecture/07a-bridge-runtime.md#something-is-taken-once) still requires durable attempts, records, journal and eligible job intents in one transaction. Optional `email.transactional` needs separate stage approval and a single accepted event. No provider, credential or destination enters the call. Missing notification setup leaves intake independent. Runtime authentication, transaction-time rechecks, origin and wire limits, flood handling, retention, audit, recovery and independent isolation tests remain open.

## Rehearse storage and a lost reply

Run the [file-backed tests](../../internal/plugin/operation-storage.test.mts) from the repository root with Node 24.22.1. All five passed locally. The tests create private temporary SQLite files with invented rows and remove them on completion. They require no running service.

```sh
node --test internal/plugin/operation-storage.test.mts
```

The [storage adapter](../../internal/plugin/operation-storage.mts) exercises the same operation checks across close and reopen. It uses Node's embedded SQLite for this fixture. All SQL identifiers are fixed. Declared table names and validated cells are bound data. The adapter has no route, plugin code, network or provider configuration. A successful signed readiness check still leaves execution **off**.

### Wire the fixture

1. Pass a dedicated, trusted `DatabaseSync` connection to `operationStorage(db, destination, key, packages, forms, mode)`. Use `create` once for an empty fixture and `open` on restart. Keep the random 32-byte fixture key outside the database. Use distinct files, keys and database identities for each environment.
2. Supply the site, stage, database identity, exact pin, candidate (`sha256:` plus 64 lowercase hex digits), positive publication generation and reviewed schema. The schema is the lowercase SHA-256 of UTF-8 `JSON.stringify(manifest.tables)` in validated declaration order. The binding covers these values and the ordered form definitions. A missing binding, changed key or changed review stops reopening. Restore the original fixture inputs or start a separate empty exercise. No migration, repair or automatic fallback.
3. Call the returned function with a synchronous host decision callback and the same compact request as above. The callback supplies a fresh `Decision` for this request, including the destination, actor or visitor context and current grants. For a change include the approved `changeKey` matching the request. For a submission use the host's visitor `key`. Both need the authenticated original `issued` time in Unix milliseconds. Never refresh that time or reissue the key.
4. Supply only the intersection of authorised row references and view scope. Access to an answers column also needs an explicit `answers` allowlist of form digest, column and question ID triples, already narrowed for the approved view. Without one, an existing answers array projects to an empty array. For example, permit only `day` in `more` for the reviewed question form. The private question and label stay out of the reply. An oversized reply fails as a whole above 256 KiB of UTF-8 JSON. Request a smaller page or fewer columns.

### Interpret the result

The adapter takes a write reservation even for reads. It checks the binding and current decision, checks the row version again in the update or delete, and records the attempt and result in the same transaction. It compares a second current host decision with the first immediately before commit. A changed grant, disabled operation or changed actor rolls back the transaction and suppresses the reply.

- A committed change returns `changed`, a submission `added`. Unlike the in-memory example, an authorised retry with identical request bytes, identity, issue time and key returns that original result, including after a deletion. Reads return current pages and are never replayed. Reordering request properties changes the bytes.
- `refused` gives no row or counts. Check access, destination, limits and current version. A refused retry does not establish whether a prior call succeeded.
- `unknown` means commit or rollback could not be confirmed. Reopen with the same binding and reconcile using the original decision inputs, current authority, identical bytes and key. Never switch keys to resolve uncertainty. If that fails, stop for manual reconciliation. The test loses a reply immediately after commit, reopens and checks that only one row exists.

The fixture stores keyed comparisons, issue time and outcome for up to 10,000 attempts. At capacity it refuses fresh writes without evicting unexpired attempts. It rejects keys 90 days old or older, future issue times and a clock earlier than the last successful transaction. Expired comparisons are removed on the next successful call. This fixture window starts at key issue. Real deletion, backup and retention policy still need separate enforcement. There is no automatic deletion of entries.

### Limits before integration

Trust the fixture directory, database contents, clock and host callback. The binding does not detect database rollback or tampered rows. The callback must authenticate the release and key, enforce expiry and revocation, and bind each view and operation to the current session. Two synchronous reads cannot lock an external grant authority. A stage implementation must fence concurrent policy changes through commit. The mock scans table rows and bounds returned bytes only. It has no runtime resource isolation.

The [operation transaction interface](../../internal/plugin/operations.mts) uses opaque references and synchronous calls. Prepared PostgreSQL tables need a reviewed identity mapping, asynchronous transaction support and checks of the actual physical schema and roles. Durable Bridge receipts, journal, recovery, audit, jobs and atomic notification intent remain separate work. Never represent a fixture result as a visitor receipt or connect the fixture to a live stage.


## Plan a database call

A host adapter can call `operationEngine(scope, packages, forms).plan(access, text)` inside its transaction. This shares the fixture's request checks. It returns a fresh insert, projected page or single versioned change description. For example, a request for a note in a list fails before the adapter builds a query. Planning has no storage side effects. Treat the result as private because it may contain submissions. Never accept a plan from a caller. The adapter must still enforce current grants, record visibility, answer filtering, conditional writes and replay.

## PostgreSQL transaction adapter

The [PostgreSQL exercise](postgres-operations.md) takes the same checked plans to a dedicated PostgreSQL connection. It adds explicit projection matching, a locked stage grant, conditional writes and a unique storage receipt. No service installs its tables or enables a plugin.
