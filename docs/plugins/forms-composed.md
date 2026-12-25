# Rehearse two form placements and separate alert decisions

**Test candidate only.** The [fixture](../../apps/bridge/test/forms-composed-kit.mjs) has no application entry point. It composes the approved [stage policy](form-policy-stage.md) with pinned host modules without modifying a package, the signed HTTP branch, a migration or a recovery component.

## What the owner should see

A workshop has a dated enquiry on one page and a short question on another. Both should arrive in **Enquiries** under the right form name. Choose alerts separately for each form on Test. An approval for the workshop page must never select a recipient for the short question.

1. With only workshop alerts approved, send one invented enquiry and one short question. Both should be saved. Expect **Alert requested** on the first and **Alerts off** on the second.
2. Turn on short-question alerts. Retry the original question. The receipt and alert decision should stay the same. A fresh question should request its own alert.
3. Withdraw the workshop route. Hold its earlier pending work. Leave the other form alone. A new workshop entry should still be saved with **Alerts unavailable**.

This scenario uses synthetic owner decisions and opaque route references. No email is delivered. The proposed labels describe outcomes for a future screen.

## Run without services

Use Node 24 with the locked pg and parse5 dependencies available in apps/bridge and tools/docs-site respectively. With the dependency cache populated, the isolated checkout used these commands from its root.

```sh
pnpm --filter @wiblet-internal/bridge install --offline --frozen-lockfile --ignore-scripts
pnpm -C tools/docs-site install --offline --frozen-lockfile --ignore-scripts
node --test apps/bridge/test/forms-composed.test.mjs
```

Both [service-free tests](../../apps/bridge/test/forms-composed.test.mjs) passed on Node 24.22.1. They use local Git objects only. A shallow checkout missing one must stop. The temporary host modules are removed after the run. No site or package source executes.

| Local revision | What the test uses |
| --- | --- |
| 2df1f8b9 | Forms 1.1.0 package, validated as c1e4a7f7… at its full [recorded digest](forms-upgrade.md) |
| 913d8342 | Release checks, pending attempt parser, visits, operation engine and PostgreSQL visitor writer. The writer matches 62505d55 byte for byte. |
| 4c23e35c | Compiler, page placement seal, issuance and verification of stage-specific attempt keys |
| 90549fb4 and ba614250 | Generic service selection, notice writer and waiting-job insertion |
| 1607b9e3 | Policy catalogue, settings, receipt linkage and pending checks, independently exercised separately |

The complete build digest remains `7d100b5b2bd05e5650cd68619cf712a1b41f2dbd7a40d3997f171d621d2d2842`. It covers the same two schemas. The placement manifest and synthetic candidate are specific to this exercise. Never reuse the prior single-placement candidate or its storage binding.

| Page | Inputs | Compiled form digest |
| --- | --- | --- |
| /enquiry | name, from, message, day | `e135bf8f277757e6f2f9561b2b79c155c6ccc9416641b6f9893a04d8f31087c8` |
| /question | from, message | `c96e3ad26931808ee6a50c962f1c2210327c938430865b0f24610e2ea13a2b4e` |

Each page is sealed separately. Its exact compiled fragment and target must match the full build. The host selects the reviewed check by placement and binds each signed key to the site, stage, form ID and digest. Exchanged keys, mismatched fields and a bad date fail before receipt lookup. The tests use pendingForms hold and take directly with a synthetic decision. They do not establish signed management authority or exercise an HTTP endpoint.

The PostgreSQL adapter receives both definitions in one fixed order. The stage host wraps the winning visitor operation with admitIn on the same client. Off and unavailable write a suppressed notice decision. Eligible uses the approved per-form mapping and the existing generic notification path. The synthetic job contains only template and opaque route. Scripted driver replies exercise the call sequence, distinct receipts and decisions, retry preservation and route withdrawal. They cannot prove SQL permissions or durability.

## Allocated reviewer only

The separate [PostgreSQL check](../../apps/bridge/test/forms-composed.check.mjs) passed syntax checking and refused an unallocated run. An independent allocated run at 74659b9767c775a5957c2b672ead6e9e2f4b49c7 (tree 90df941c1bf4de2d74dae17bd41bf593c5cdb95e) passed 1/1 on PostgreSQL 17.11 in 4.739 seconds alongside 19 service-free checks and the docs check. The reviewer restored the baseline.

Four distinct physical receipts recorded queued, off, queued and unavailable. Only the four-field enquiry stored a day in more. The two-field question kept its off decision on retry after enablement. Changed payload returned other and exchanged keys failed. Two distinct routes produced only two waiting synthetic jobs. Withdrawal held the affected work and the next enquiry recorded unavailable. The fixture used a superuser harness and temporary physical roles. Owner approvals and routes were synthetic. Signed management HTTP, authority over real route locks and dispatch remain unproved.

**Repeat only with allocation.** After independent allocation, use the same offline dependencies and the Apple Silicon OrbStack conditions in the [stage exercise](form-policy-stage.md). The pinned operation guard verifies the local engine, exact image, network, loopback port, temporary storage and owned resources. Never supply connection overrides or use global cleanup.

```sh
WIBLET_FORMS_COMPOSED=allocated-local-test node --test apps/bridge/test/forms-composed.check.mjs
```

Expect four saved entries, two waiting synthetic jobs and no extra work on retries. The check joins the physical form, original digest, receipt, operation journal, decision, policy revision and waiting job. A withdrawn route should hold only its own pending job. This uses the existing disposable operation harness with its fixture administration connection and temporary row roles. It never invokes dispatch. No result here authorises that connection model outside the temporary database.

## Signed stage and worker handoff

The 913d8342 signed metadata catalogue admits exact statements. It lacks per-form policy lookup and final receipt linkage. The trial therefore uses visitorAct on the isolated database path. Do not add arbitrary statement forwarding, table grants or administrative credentials to the signed role.

- Bind one reviewed placement per request. Resolve the full ordered form set from approved bytes before deriving storage authority. Review each placement’s candidate, file, operation, form digest, insert columns and current stage grant independently. Preserve old receipts and comparison bindings through the [separate migration](forms-multiple.md).
- Add a narrow transaction-bound policy check for one winning receipt and exact placement. Require the active lease, writer, epoch, release and grant. Return only a decision, revision and host-held route reference. Keep catalogue changes, owner edits and full history inaccessible to visitor roles.
- Add a final linkage check after the journal insert, before commit. Require the same receipt, writer, digest, policy revision, notice, job and any dispatch ticket. Roll back on a mismatch. Keep off and unavailable outcomes immutable. Test a lost commit response and retries through the signed endpoint.
- The real worker must recheck pendingIn, registry generation, protected routing, job lease and immutable payload. Require the existing dispatch reservation and recovery evidence before dispatch. Rehearse revocation, concurrent policy changes and restore without replay. The fixture creates no tickets or recovery snapshots.
