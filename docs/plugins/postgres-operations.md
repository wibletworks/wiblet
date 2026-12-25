# Check declared operations on PostgreSQL

**Disconnected work for maintainers.** The [adapter](../../apps/bridge/src/plugin-operations.ts) issues PostgreSQL statements through the Bridge's existing pg dependency. No route calls it. A site owner cannot enable it. Keep grants and visitor intake off. Never install the [companion tables](../../apps/bridge/src/plugin-operations.sql) on a running stage.

## Checks

From the repository root with Node 24 and workspace dependencies installed, run

```sh
apps/server/node_modules/.bin/tsc -p apps/bridge
node --test apps/bridge/test/plugin-operations.test.ts
```

Type checking and the six [driver tests](../../apps/bridge/test/plugin-operations.test.ts) passed with Node 24.22.1. They check role selection, bound values, opaque references above the safe integer range, projection and answer restrictions, conditional changes, stale or revoked decisions, receipt replay and an uncertain commit. A test double cannot verify SQL syntax, lock behaviour, permissions or persistence.

## Join a winning receipt to notification admission

Use a trusted checkout containing the local Git object `dff683a840224bffcbad4a1776c788538d495b95`. The [test helper](../../apps/bridge/test/plugin-admission-kit.ts) reads fixed host modules and trial SQL from that revision with replacement objects and lazy fetch disabled. It imports the host modules from a private temporary folder under the Bridge tests and removes the folder on completion. It loads no provider package. A missing revision stops the exercise. Keep this temporary dependency out of service startup.

```sh
node --test apps/bridge/test/plugin-admission.check.ts
```

The three [joined driver tests](../../apps/bridge/test/plugin-admission.check.ts) passed on Node 24.22.1. They run the actual visitor, registry, admission and job-store functions with a scripted transaction client. An interruption before commit left no staged records. A lost reply after simulated commit returned the original receipt on retry without preparing another job. A missing provider, missing admission adapter, trap or undeclared consumer left the submission without work. A different client and a revoked final decision both failed. This test cannot establish database atomicity.

### Host contract

For one independently authorised submission use `visitorAct(expected, review, admit)` from the adapter as an [Act](../../apps/bridge/src/acts.ts) inside [visits](../../apps/bridge/src/visits.ts). The host binds the visitor key, exact form digest, issue time and trap result to the current request. It must provide real policy locking, age and flood checks. The exercise creates a fresh visitor driver with a synthetic open policy and no source address. It does not test sustained traffic.

1. The outer transaction reserves the form key and receipt in `live.attempts`. Only the winner runs the operation. The adapter checks the current transaction ID, form, key, receipt, operation and rush flag. It uses that receipt for the plugin attempt and journal. It never commits on behalf of the visitor driver.
2. Only a reviewed consumer declaring the optional [mail capability](declarations.md) can request admission. The test builds a distinct synthetic 1.1.0 consumer from the documented example. Forms 1.0.4 remains unchanged. An undeclared, trapped or rushed submission records off. A declared consumer without an admission wrapper records unavailable. Neither path creates a job.
3. The host supplies a private wrapper equivalent to `(store, source) => withNotice(store, { ...source, epoch, registry, render })`. Supply the current paired epoch, separately approved registry and a pure preparation function. The wrapper receives the checked site, stage, database identity, consumer pin and receipt metadata. It receives no answers, source address or usable attempt key. The insert must use the same client exactly once. The test renderer emits only the receipt ID and purpose. No transport runs.
4. The pinned admission adapter locks its own policy and writes a decision in `notice_trial.decisions`. A queued decision must match a waiting external job in `job_trial.jobs`, the trial outbox. The operation checks the decision's site, stage and consumer and records the job ID and notice generation. An unavailable provider still permits storage. A broken transaction, missing decision or failed authority recheck aborts the entire write. No old receipt is scanned or promoted when a provider becomes available.
5. The caller must roll back on any error. Only the outer visitor transaction can report a committed receipt. After uncertainty reconcile the same key, form and answers through that driver. An existing receipt bypasses admission. Changed answers yield the original receipt with `other` and do not replace it. Never use a second key to retry uncertainty.

The new `plugin_ops.journal` records one entry per successful mutation with the receipt, transaction ID, release generation, candidate, grant fingerprint, actor pseudonym or visitor marker, operation, row reference, prior version and notification outcome. It contains no submitted values. The visitor foreign key prevents removal of the original attempt while its audit entry exists. The plugin comparison window below does not expire Bridge receipts, journal entries or decisions. Coordinated expiry and a retention policy are still required. This is an operation audit. Recovery still needs complete before and after images and sequence state.

## Disposable PostgreSQL guard

The [test-only guard](../../apps/bridge/test/plugin-operations-docker.ts) follows the recovery rehearsal at `1882ad6b` with separate resource labels. Use the reviewed Apple Silicon OrbStack installation only. The guard checks the canonical user-owned socket, OrbStack listener, CLI, daemon and architecture. It pins the socket inode and uses an explicit local host, empty CLI configuration and restricted environment. Docker and Compose overrides, proxy settings and SSH sessions stop the exercise.

The local PostgreSQL 17.11 image must match `linux/arm64`, ID `sha256:a470461db3d4079fb4cb545328a6ef7c7d1ffc33e6981f5d3e2cfda1634d297e` and repository digest `postgres@sha256:2d2b8998d31037bf721cfdf764d76ba74171b4fab3431b7f72c27c56ddbdf9e3`. The fixture never pulls or starts an image by tag. A changed installation or image needs separate review.

The [three simulated guard tests](../../apps/bridge/test/plugin-operations-docker.test.ts) and read-only preflight passed locally. Neither command creates resources.

```sh
node --test apps/bridge/test/plugin-operations-docker.test.ts
node --input-type=module -e "import {localDocker, preflight} from './apps/bridge/test/plugin-operations-docker.ts'; preflight(localDocker())"
```

**Independent PostgreSQL 17.11 result at `176e747b75f774004d049199b93fb4f963eec395` · 1 of 1 passed.** Concurrent identical submissions produced one row and one receipt. Changed bytes were refused. Two changes at the same version had one winner. Authorised note editing, filtered export, deletion and replay after deletion passed. Four successful attempts remained. Revocation and a changed generation each blocked access.

Only the driver double simulated a lost commit reply. The PostgreSQL run did not cover restart, a public Bridge receipt, notification, recovery or activation.

**Independent PostgreSQL 17.11 result at `aee5ee20b2719fb2ac9783730e3db09d48456005` · 1 of 1 passed.** The expanded visitor check rolled back seven tables together. Concurrent submissions shared one receipt and one waiting job. An absent provider produced no backlog. Retry, revocation and generation change passed. This run used the earlier admission wrapper without a dispatcher.

The expanded check needs the same pinned Git object as the joined tests. After independent guard review with a free database test slot, run

```sh
node --test apps/bridge/test/plugin-operations.check.ts
```

The [disposable check](../../apps/bridge/test/plugin-operations.check.ts) creates a dedicated labelled bridge network and one labelled container with a random password, tmpfs data and one ephemeral IPv4 loopback port. It verifies resource identities before use. It uses the proposed consumer based on the [documented Forms example](../architecture/02a-plugin-system.md#a-package), a fixture of Keeper's declared columns and roles, and invented grants. It checks rollback across seven tables, a single waiting job and no backlog after a missing provider. Expect a missing grant to refuse, two simultaneous submissions to return one receipt, only one concurrent change at the same version to succeed, a filtered export, a replay after deletion and refusals after revocation and a generation change.

Cleanup checks the full IDs, names, labels, image, tmpfs, port and network membership before stopping and removing the exact container and its empty network. On interruption or ownership drift leave uncertain resources alone. Review the original full IDs together with `plugin-ops-<uuid>`, `plugin-ops-<uuid>-net` and the matching `org.wiblet.plugin-ops=<uuid>` label. Never remove resources by prefix or prune the host. Keep execution closed on failure.

## Exercise a single mock dispatcher

**Historical synthetic PostgreSQL check passed at `01fea19e3e226224fd5a8b555f6f61082828058d`.** The handover at `1959da34` records the isolated result. The invented 1.1.0 digest was `8590d879eb0e561728cec05f8695de3dbdde967fd7b073f31c3d4f024aae2755`. Keep this history separate from the [versioned package](#check-the-versioned-forms-package). Two other reviews covered individual parts. The registry at `90549fb470e817084535cea76ab50e7d608199d9` passed its separate PostgreSQL check for owner and stage scope, concurrent selection, revocation, rollback, locks and switching providers without rerouting. The dispatcher at `ba6142509affc3967ea912fe6beb6a408bb40759` passed 17 independent dispatcher tests including the locked callback. The earlier `75502c84` could still start a mock after the final sending update and a revoke. Do not substitute that revision.

The [pin loader](../../apps/bridge/test/plugin-dispatch-pins.ts) needs both full revisions in the local Git object database. It takes the registry adapter, registry SQL and provider rules from the first revision. The other host modules, ticket and outbox SQL, mock adapter and packages come from the second. It disables replacement objects and lazy fetch and removes its private temporary directory. It checks the complete Forms 1.0.4 and provider 0.2.1 package digests and a synthetic Forms 1.1.0 consumer digest. The test host supplies manifest hashes, owner evidence, a synthetic handle and fixed example addresses. The consumer declares only the generic capability.

Run the [service-free check](../../apps/bridge/test/plugin-dispatch-pins.check.ts) first. This checkout runs both cases and requires the extra objects listed below. It passed with a scripted visitor transaction and an in-memory SQLite ticket. It checked receipt replay, matching rendered bytes, one mock initiation across two dispatches and refusal after removing host approval.

```sh
node --test apps/bridge/test/plugin-dispatch-pins.check.ts
```

After review and allocation of the single disposable database slot, use the [combined check](../../apps/bridge/test/plugin-dispatch.check.ts) under the same [guard](#disposable-postgresql-guard). Run separately from the earlier database exercise.

```sh
node --test apps/bridge/test/plugin-dispatch.check.ts
```

- Start disabled. The host approves a null selection to advance registry generation zero to one and creates the disabled notice policy at one. Each change locks the registry first and advances both generations with the owner audit in one transaction. A failed change must leave both policies and audit unchanged.
- The winning visitor transaction must persist its receipt, operation, decision, waiting payload and dispatch ticket together. Injected failure must clear all seven original tables and the ticket. Suppression must survive a new selection without creating work. A fixture trigger blocks updates and deletes of the waiting payload. Only `notice_dispatch` may claim or advance a delivery.
- For handoff the same client locks the pairing and registry, rechecks the original decision, locks the enabled notice generation and locks the full ticket. A competing revoke must block. A revoke committed before initiation must prevent it. The synchronous callback verifies the locked revision, lease and evidence before starting the fake. The host commits and releases before supplying the fake reply. Rollback cannot undo initiation.
- Expect one start across competing workers, no rerouting after handle rotation and no further starts after Unknown. The exercise simulates a stopped worker, a superseding ticket transition, lease expiry, a lost response and a lost gate acknowledgement. It does not kill PostgreSQL or exercise restart, real clocks or actual connection loss.

The mock records only job IDs in memory. There is no credential, external request, background worker, public intake, admin approval route or production authority. A real host still needs coordinated grant and configuration locks, authenticated pairing, recovery and a single permanent delivery ledger. Keep activation off.

## Check the versioned Forms package

**The independent versioned PostgreSQL exercise passed at `5af2d9215dc391607cafe923fd38d1ad32291554`.** It persisted the exact package, preview candidate and compiled question digest. Reusing the winning key with the earlier digest returned a conflict without another submission. Eight tables rolled back together on interruption. Concurrent identical submissions and dispatchers produced one receipt, one waiting payload and one mock start. The lock probes, revocation, rotation and suppression checks passed. A superseded worker, lease expiry, lost acknowledgements and rollback after initiation produced no duplicate start. Unknown remained terminal.

The 49 service-free checks also passed. Only a scripted history exercised a receipt originally issued under 1.0.4. This run did not migrate an older database, exercise signed HTTP or administrator access, use a scoped login, restore the outbox or send email.

The [build check](../../apps/bridge/test/plugin-dispatch-build.ts) reads `plugins/forms-1.1.0` as data at `2df1f8b989aa06e9c5345e7927cb2e8021421771`. It uses compiler `4c23e35c72ecfbe92b0bff6035c9472d58bbb3ac` to build both disabled examples with the synthetic draw input. The question asks for email and message. The fixture binds a private preview candidate to the two fragments. It has no signed publication or approved deployment.

| Checked input | SHA-256 |
| --- | --- |
| Preserved 1.0.4 package | `b645af4528831ff68903b284ac6e801e0ada878fcc3553b6323503a7746877bd` |
| Versioned 1.1.0 package | `c1e4a7f7e38dade6490591c469d8a19ac4aaf21576552f94fbeac22d8d402341` |
| Raw 1.1.0 manifest | `29b08e3157f23c18b835f8c9bf6a82fdfd17e7a7239dfc407417fe7cad385e36` |
| Two-form build | `7d100b5b2bd05e5650cd68619cf712a1b41f2dbd7a40d3997f171d621d2d2842` |
| Question | `c96e3ad26931808ee6a50c962f1c2210327c938430865b0f24610e2ea13a2b4e` |
| Fixture preview candidate | `bfb5a8063e7e66f13811811f7b58d4f55ac2f9d9b66d9645028e03aaa328592d` |

The service-free command above passed both cases. It derives a new synthetic grant from the validated consumer and provider declarations. It refuses conflicting same-version history. In a separate scripted transaction history, an identical 1.0.4 retry kept its receipt after switching to the 1.1.0 adapter. Reusing that key with a different form digest returned `other` and the original receipt. No old submission acquired a job or ticket. This tests Bridge receipt comparison with a retained synthetic key. It does not migrate a database or rebind storage proofs.

Recovery revision `db9c3e36943c346f6876f9415003764c6e6709df` is required locally for a refusal check. Its coverage is restricted to the 1.0.0 example manifest. It refused this new package despite an unchanged table schema. Keep activation closed until recovery independently covers both versions, the exact reviewed builds, keyed attempts, grants, journals, decisions, payloads and tickets. Never requeue uncertain work during restore.

With an allocated slot and the [same guard](#disposable-postgresql-guard), run only the [versioned entry point](../../apps/bridge/test/plugin-dispatch-version.check.ts) for the new package. It reuses the [stage exercise](../../apps/bridge/test/plugin-dispatch-stage.ts) and checks the persisted package, candidate and form digest alongside the original receipt. The earlier command still selects the historical reconstruction.

```sh
node --test apps/bridge/test/plugin-dispatch-version.check.ts
```

## Seal one queued submission for the owner

**PostgreSQL capture pending.** The [source reader](../../apps/bridge/test/plugin-dispatch-cut.ts) is a separate test extension to the versioned fixture. It uses the owner and receiver code at `02225a1c38f603e220d6a1d38180272688165918`. This revision can compare two exact package histories for off or unavailable notifications. It rejects queued work. Never relabel a queued notice to fit that verifier.

Run the [service-free check](../../apps/bridge/test/plugin-dispatch-seal.check.ts) with Node 24 and all pinned local Git objects. It passed with a synthetic receipt and seven placeholder records. It checks envelope staging, the signed receipt, exact retained ciphertext and the visitor-only plan. The generic planner must reject the combined copy.

```sh
node --test apps/bridge/test/plugin-dispatch-seal.check.ts
```

Only with a reserved disposable slot, run the [PostgreSQL capture](../../apps/bridge/test/plugin-dispatch-cut.check.ts) under the [same guard](#disposable-postgresql-guard).

```sh
node --test apps/bridge/test/plugin-dispatch-cut.check.ts
```

1. Pause before the first claim. The optional `inspect(turn, source)` hook runs after the winning transaction and retry. The host supplies its own transaction runner, pinned setup, attempt key, receipt, job and current notification generation. No visitor selects a table, supplies SQL or receives the result.
2. In a new transaction take shared table locks without waiting. Require exactly one row in each of the eight tables. Join the visitor and storage attempts, mapping, journal, enquiry, decision, waiting job and ready ticket. Check that they share the original writer, package, form, candidate, stage and receipt. Recheck current provider selection and rendered bytes. A different generation must fail. Preserve PostgreSQL JSON text directly to retain the original integer and timestamp representations.
3. Release locks before sealing. Use fresh synthetic pairing and owner keys and separate private temporary folders for the visitor subset and the combined envelope. Verify the visitor plan with dispatch disabled. Compare the retained combined ciphertext and signed manifest to the offer. Remove both folders after the check. The original fixture can then continue its mock dispatch tests. Neither envelope can initiate dispatch.

The combined envelope remains opaque to the supported replay planners. A successful staging acknowledgement proves retention in the exercise only. It does not verify the semantics of the queued work, restore any row or reconcile a retry. This single fixture has no complete catalog or sequence coverage, grants, historical release inventory, durable recovery keys or safe resume path. The independent scoped login at `edb14584` lacks permission to write the shared transaction metadata and outbox. Do not give the login broader privileges or split the transaction. Signed HTTP access, restricted writer integration and a separately reviewed owner verifier for pending effects remain open.

## Review a scoped transaction

**Independent rollback evidence at `74311898143ca10f16a39b556d39c304d8997921`.** The three-database HTTP exercise passed in 13.81 seconds. Signed management and stage checks covered a sealed Forms 1.1.0 GET and two same-key POSTs. Both performed a physical insert through a scoped login and rolled back. All five authority rows blocked competing updates. A changed generation and revoked grant refused the operation. Both responses were 503 with no receipt and no remaining submission, attempt, mapping or journal row. This verifies the rollback boundary only. The synthetic grant covered a form and digest.

The independent recovery exercise at `ca1a70b36c64b9d302461e0e861922821484677b` used three actual versioned fixture adds and a fenced source. It verified owner-sealed rows, sequence, receipts, journal and outbox with a closed restore and uncertain work held. The earlier pre-claim check remains limited to opaque retention. Neither result proves restoration of a signed HTTP submission through the new scoped adapter.

For the [scoped adapter check](../../apps/bridge/test/plugin-operation-scope.check.ts), use Node 24 and the local objects above. It imports the exact stage lease module at `74311898` with scripted PostgreSQL responses. It creates no database resources.

```sh
node --test apps/bridge/test/plugin-operation-scope.check.ts
```

The six scoped service-free cases passed. They exercised the lease functions, real versioned planner, visitor receipt logic, registry, mock ticket reservation and projected read. Interruption before commit left nothing in the scripted store. Loss after commit and an exact retry produced one receipt and one ticket. Changed answers or key, an unexpected login, stale authority, an extra field, a different row number and a changed row version failed.

1. Only the Test host constructs [BoundOperation](../../apps/bridge/src/plugin-operation-scope.ts). Bind the exact metadata grant, paired epoch, ephemeral login, approved attempt or explicit reference, number and version triples. Supply `fence` using the stage's enter and leave checks and `rows` using its scoped query on the supplied client. Neither callback receives arbitrary SQL.
2. Use `adapter.restricted(bound).take(host, expected, review, checkedAttempt, admission)` with a trusted transaction runner, stable Bridge secret and locked policy reader. The reader must enforce real policy age and the operation mapping. The runner must confirm commit, roll back failures and discard a failed connection. A missing commit reply leaves the result uncertain. Reconcile with the original attempt and key. The adapter checks current authority even before looking up a previous receipt.
3. For a list use `adapter.restricted(bound).invoke(pool, review, request)`. Require explicit allowed rows and the exact projection. Reject all-row grants, export, mutations, unexpected returned fields and stale versions. The stage resolves physical numbers internally. A missing lease column, including a derived similarity link on a later submission, fails closed. There is no fallback to the broad package roles or automatic attempt expiry on this path.

### What the metadata checks require

At `cc7e7dcf` the adapter sampled the writer only before the lease check. A scripted callback could change the transaction and still return the old writer. The corrected adapter checks the exact Test login, effective role, expiry, role attributes and transaction ID both before and after every lease check. The first sample must match any expected writer. The second must match the first even when no writer was previously supplied. These checks require no new privileges. Include this correction when reviewing the earlier adapter. Keep row locks inside the restricted host operation. Never grant the login general `UPDATE` access to support `FOR SHARE`. Verify the actual locks and denied writes in PostgreSQL.

The adapter compares the PostgreSQL transaction ID before and after the scoped row operation and again around the whole call. The visitor driver also checks it around a receipt lookup. The host must own the transaction and never commit inside a callback. Detection of a different transaction cannot undo a premature commit.

For a new submission the fixed parameterised checks in [the scope adapter](../../apps/bridge/src/plugin-operation-scope.ts) return a single confirmation without selecting answers or payloads. They require the winning visit, storage attempt, mapping and journal to share one writer. The key, form, digest, reference, actor, operation, release, storage binding and grant must match. If the decision is queued, the same writer must have reserved a fresh waiting external job, decision and ready ticket. Check the selected provider and consumer, locked notice generation, stage, epoch, source and initial revision. A missing link or ticket aborts the write. A later exact retry does not require that ticket to remain ready.

The separate HTTP driver at `2403f933` can hand a checked attempt to this interface only after the stage supplies a reviewed metadata credential. Its existing `intake` call exercises a different database path. For the restricted exercise, keep the original key, address context, digest and answers from the signed attempt. The host supplies the matching decision with a trusted issue time and the caller's exact approved grant. Use the same transaction client for the pinned notification wrapper and the physical operation. Keep dispatch outside the transaction.

**Still closed.** The rollback login cannot access shared metadata, receipts, registry or outbox. The scripted client models those operations. The stage owner must independently approve and inspect the narrowly scoped metadata access on that same connection before any database claim. Do not hand the login broad table rights or move part of the write to an administrator connection. The launcher remains unchanged.

### Independent review of a scoped commit

**Keep intake closed.** The separate PostgreSQL run at `2403f9337adde44abb0a2e84f1ce050956e612c7` passed with simulated management and the disposable operation host. Six HTTP posts using three keys produced three internal receipts, one page containing only the three messages and one mock start. The three decisions were off, unavailable and queued. The lost mock reply stayed Unknown. HTTP still returned 503 without exposing a receipt. The signed rollback run and this committed simulation do not establish a committed signed submission.

The adapter under review is `cc7e7dcf44eef5585721752b89c10e415410f250`, tree `94b490249fc7cda395ee92d50fb3f087eef1f77d`. Review the two adapter commits against `8e2eff469568d8b989a889ebddadaef8969982a5`. Inspect the [scope](../../apps/bridge/src/plugin-operation-scope.ts), [transaction](../../apps/bridge/src/plugin-operations.ts), [visitor driver](../../apps/bridge/src/visits.ts) and [scripted cases](../../apps/bridge/test/plugin-operation-scope.check.ts) together. The service-free checks above exercise the old lease module with a scripted client that accepts metadata statements. They cannot establish database privileges.

#### Handoff to the stage host

The scoped login at `74311898` explicitly excludes extra schema access and unexpected object grants. The adapter still issues direct metadata statements, including locks and a high-water update even for a list. The new stage boundary needs a reviewed implementation of those fixed operations and matching adapter calls. A role grant alone cannot supply per-attempt isolation. Keep the existing checks for role membership, object definitions, expiry, pairing, publication and physical layout. Do not relax the catalog checks to accept whatever happens to be installed.

| Host operation | Limit on the same transaction client |
| --- | --- |
| Bind authority | Verify the signed site, Test database UUID, pairing epoch, exact package and manifest, candidate, generation, layout, policy, operation and grant. Keep a separate host approval for the exact parsed attempt. The visitor grant fingerprint includes the form digest but omits the attempt key and answers. |
| Resolve or reserve a receipt | Restrict lookup to the approved form and key. Return only the receipt, time and comparison material to the trusted driver. Preserve the original Bridge secret privately. An identical retry can return before `policyIn`, so the outer fence and review must cover retries. Bind a new reservation to its seal, operation, rush flag and current writer. |
| Apply one add | Require the current transaction's winning receipt. Bound counts and similarity lookup to the package and table. Return only the generated number internally. Tie one storage attempt, mapping and journal entry to that receipt and authority. Refuse an unapproved derived column. Never grant general cleanup or mutation rights. |
| Record the notice | Use the same client for selection, decision, waiting payload and ticket. Recheck the current provider and notice generations and epoch. Keep the dispatch schema private and resolve the ticket table on a trusted search path. Permit no worker claim, status change, reroute or backfill through the intake login. |
| Read as an administrator | Issue a separate read lease for a current authenticated principal, explicit references, internal numbers, versions and columns. Only the bound page may be read. Deny unrelated mappings, raw attempts, journal, payloads and provider configuration. Keep clock advancement under host control. |

For the integration driver, replace the original `intake` and `call` paths with the restricted methods above. Keep the reviewed activation and policy evidence independent of the browser request. A later submission with identical answers can acquire a derived `like` column. Resolve that field under the current transaction before approving the physical insert or refuse the operation. Never drop it just to match a narrower lease.

The visitor host owns one `BEGIN` and one confirmed `COMMIT`. The admin adapter owns its transaction. On each path the lease checks, scoped row hop and metadata operations must share the physical connection and transaction ID. Restore the login role after every hop. Never accept SQL text or identifiers from a request, grant unrestricted base-table access, switch to the fixture administrator or finish a partial write on a second connection.

#### Evidence needed from the next disposable run

Use the [guard](#disposable-postgresql-guard) only after assignment of the exclusive slot. The existing `http-commit.check.ts` at `2403f933` uses the original intake path. It cannot certify the scoped adapter. Record the exact new stage revision and test entry point before starting. Inspect the restricted calls and catalog assertions first.

1. Confirm the login is denied direct access to unrelated attempts, answers, grants and outbox data. Refuse a different key, digest, source address, stage, epoch, generation or expired credential. Exercise revocation during the transaction and after it commits. Check the five authority locks from a separate observer without performing writes for the requesting login.
2. Interrupt after ticket reservation and before commit. Require no surviving row across all eight tables. Sequence gaps can remain. Then commit once, lose the reply and repeat the identical signed attempt. Require one live receipt, one storage attempt, mapping, enquiry, journal, decision, waiting job and ticket. Match the writer before any worker transition. A changed submission cannot replace the original.
3. Repeat with notifications off and unavailable. Neither outcome may produce later work. Repeat the same answers under a different approved key to cover the similarity link. For a permitted page require the expected reference, version and message only. Refuse an unapproved column, stale mapping or version and revoked reader.
4. Allow only the in-memory mock after commit. An uncertain start stays Unknown across retries. Record the HTTP status and whether the browser actually received a receipt separately from internal counts. Report only counts, test identifiers and cleanup evidence. Keep keys, addresses, answers, seals and credentials out of output. Leave activation and external delivery disabled.

## Supply trusted inputs

Call `postgresOperations(destination, key, packages, forms)` in the host. Start from the [storage inputs](operations.md#wire-the-fixture). Use the physical database UUID, stage `dev`, `test` or `production`, and the prepared layout digest in `layout`. This adapter expects the database name `wiblet_<stage>`. Use a separate stable stage comparison key. Never provide a provider credential. A new key, database, package or form set needs a reviewed migration before reuse. The fixture has no migration path.

The returned `binding` identifies the storage inputs. The `authority` helper identifies one approved scope for a generation and candidate. It covers the operation and visitor form digest or the person's identity, rights, table, rows, columns, view, answer permissions and exact ordered projection. Both helpers are private. Calculating a value cannot grant access. The fixture separately provisions the approved values in `plugin_ops.current_release` and `plugin_ops.grants`, which default to disabled. No policy writer ships here.

Use `invoke(pool, review, request)` with a dedicated host pool and the [compact request](operations.md#a-project-dashboard). Only the request comes from outside the host. The trusted async review callback receives the checked-out client twice, inside one transaction. It must independently verify the prepared layout, authenticated principal, session, exact publication and operation, grants and attempt issue time. It returns a fresh `OperationDecision` each time. For a page, supply `projection` as the ordered approved columns. Even a different subset fails. For mutations preserve the original key, issue time and bytes. The test supplies invented decisions. A signed preparedness check that reports off never qualifies.

The transaction locks the package's current release for update and the matching grant, Bridge identity and prepared record for share. It repeats the checks before committing. Release changes and revocations must update those same locked rows. This orders racing calls per package. An external authority needs a coordinated cutover before it can rely on those locks. The callback alone cannot prevent an external revocation race.

## What changes

The [shared planner](operations.md#plan-a-database-call) checks each declaration and input first. The adapter derives Keeper's namespace and switches locally to its read or write role for package queries. It checks the selected role's attributes and membership. Only checked identifiers enter SQL and values use parameters. A failed switch aborts the transaction. There is no fallback to broader table access.

- The host maps opaque UUIDs to exact bigint row numbers in `plugin_ops.records`. It stores the original form digest, operation, initial state, time and keyed match there. The declared table holds the answers. A similar independent submission gets a separate row and a possible link. Hidden references become null.
- Reads restrict physical IDs before state filtering and paging. An explicit form digest, column and question grant filters extra answers before returning the page. Up to 10,000 mapped rows per table, 50 returned rows and 256 KiB of reply JSON. Reduce the page size on overflow. The host can still read unprojected answers internally.
- Updates and deletes compare the row number and version in SQL. An update increments the version. A failed comparison rolls back the whole transaction, including the attempted receipt. Deletion removes the mapping and leaves the comparison for replay.
- The attempt table has a unique package and keyed attempt pair and a unique UUID receipt. On success the adapter returns `added` or `changed` and that receipt. An exact authorised retry returns the original result. The 10,000-attempt limit and 90-day key window follow the [fixture rules](operations.md#interpret-the-result). An uncertain commit returns `unknown` and discards the connection. Reconcile with identical bytes and the original key under fresh authority. A refusal cannot settle an earlier uncertain result.

## Gates before use

Keeper's layout at `dd7fd2a3` gives the scoped roles no login or members. Live cannot assume them. Only the disposable check uses its own cluster administrator to exercise role selection. Never give that account to Live or grant membership to force the check through. A reviewed execution boundary and companion table privileges are still required.

The standalone storage receipt does not acknowledge a visitor submission. Use the visitor transaction for all submissions. The standalone call refuses adds for declared consumers. No public route or real policy is connected. Recovery at `b28fb646` covers policy and attempts only. It still needs declared table data, identity sequences, companion records, key continuity, grants and their revocation history. Neither publication rollback nor an empty replacement database can substitute for recovery. No retention worker, provider dispatch or real user data belongs in this exercise.


One row-version question remains open. Deleting a referenced row can clear a derived similarity link on another row through `ON DELETE SET NULL` without incrementing that other row's version. Do not rely on its version alone to detect link changes. Review the required refresh and concurrency behaviour before activation.
