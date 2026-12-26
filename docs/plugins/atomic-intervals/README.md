# Atomic interval claims for independent plugins

**Proposed public SDK capability, off.** The [type sketch](contract.mts) describes `storage.atomic-intervals` major 1 for any publisher. The [offline fixture](contract.test.mts) uses synthetic equipment access. It registers nothing and grants no site access. G4 covers enquiries only after Forms. Website accounts and [Bookings](../bookings/README.md) remain gated separately. No provider, payment or external delivery participates.

## Reproduce

From the repository root with Node 26.11.1 run `node --test docs/plugins/atomic-intervals/contract.test.mts internal/atomic-intervals/race.test.mts`. Eleven tests passed. Each creates its own temporary SQLite file and removes its folder on completion. Rerun for a clean start. A failed assertion blocks this example. Do not point it at existing data.

## What the owner would approve

Require an explicit current owner decision for each capability major, exact publisher, package ID, version, digest, site, stage, resource, qualified operation and action. Bind to the active grant generation and expiry. Reject missing, wildcard, expired, revoked or incompatible grants. No automatic carryover to upgrades or other stages. Recheck at execution and on every retry, including inside the future commit boundary before disclosing a receipt. Disable by fencing outstanding writes and revoking the binding. Preserve attempts for reconciliation.

The host separately authenticates a current active site member and intersects their right with the grant. Admin identity cannot substitute. Actor, time, stage, pin, resource, capacity and rights are trusted host context. Never take them from request fields. The example fixes one namespace per database, one resource and one claim operation. Its synthetic clock reads 100. Only the member and key vary within that attempt namespace. A shared implementation must also isolate namespaces and realms explicitly.

- `equipment.times` uses only `read`. A permitted slot returns its reference, offer revision and bounds. The revision tracks terms, never usage. Full and empty slots look identical. No occupant, quantity, remaining capacity, receipt or activity timestamp leaves this read. Missing and inaccessible targets give the same denial.
- `equipment.take` uses only `claim`. For example, send `{"ref":"left","revision":1,"key":"attempt","units":1}`. The host resolves approved terms and checks positive safe integers and a closed shape. Unknown identity or stage fields fail. A read grant cannot claim. An authorised write may report full, so scope and rate-limit writes separately.

## Commit and recover

For the example, intervals include their start and exclude their end. These are synthetic ticks. The plugin must supply reviewed domain rules and zone handling separately. Serialize every overlapping insert and update for the resource. Check the peak committed units across the requested range, including intervals starting inside it. Never add together disjoint usage. Store the allocation, scoped attempt with canonical input, receipt, audit reference and outbox occurrence in one durable transaction before acknowledging. A stale revision, unavailable capacity or invalid input writes nothing.

An interruption before commit rolls everything back. After a lost acknowledgement report **outcome unknown** and retry unchanged under the original authorised binding. Resolve the existing key before mutable checks. Reuse with different input conflicts. Never create another effect for a replay. The receipt proves historical acceptance only. If the old binding cannot be reconciled, stop and seek authorised recovery. Preserve the attempt ledger across pin changes and restore it together with allocations, audit and outbox before reopening. Never infer a fresh entitlement from the ledger.

## Competing processes and recovery

The [local host](../../../internal/atomic-intervals/local.mts) uses one SQLite file per synthetic resource. The [race tests](../../../internal/atomic-intervals/race.test.mts) fork the [writer](../../../internal/atomic-intervals/writer.mts) in a fresh private temporary directory. The first writer pauses with an uncommitted transaction. The second must see SQLite busy before the test permits the first to commit. It then retries under the write lock. Distinct overlapping claims gave one success and one full response. Duplicate claims returned one receipt, with replay flagged on the second. Revoking the generation while a writer waited denied the write and subsequent read.

The test parent kills only its own writer at a signalled point immediately before or after commit. Reopening showed zero or one row respectively in each of attempts, allocations, audit and outbox. A new process retried the original key. Both runs ended with exactly one of each and SQLite integrity check **ok**. This covers local process death, not device power loss.

## Limits

This isolated host exercises fixed synthetic claims and a durable generation fence. It does not authenticate sessions or test backup restore, distributed locking, live isolation or PostgreSQL. No package mount, business state machine or production API exists here. Keep installation off until independent runtime checks, approval, signing and recovery rehearsals pass.
