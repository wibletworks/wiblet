# Rehearsing a stage’s journal

This is preparation for [Bridge backup](../../../docs/architecture/07a-bridge-runtime.md#backup). **Nothing installs this at startup. There is no usable backup yet.** The exercise covers rows in the current policy and attempts tables only. It runs without an admin, another stage or a shared Keeper.

Both checks require a trusted local Docker socket. They reject TCP and SSH endpoints before starting any container and pin the selected Unix socket through cleanup. A local socket that forwards elsewhere is outside this check.

From the repository root with Python 3, Docker and the local image `postgres:17.11` run

```sh
python3 apps/bridge/recovery/check.py
```

[The check](check.py) starts a uniquely named disposable container without a network, published ports or host mounts. It loads [the live schema](../src/live.sql), a synthetic identity and [the journal](journal.sql) once as the database owner. It stops and removes its own container on exit. If interrupted before cleanup, verify the exact `journal-<uuid>` name in Docker and stop just that container. Repeat with a fresh one. Never run this installer on an existing stage.

## What a copy means

- A stage’s Keeper owns the private `recovery` schema. The existing grants on all tables in `live` would let Live edit the journal there. Its only way to add lines here is to change the covered tables. A trigger records both row images and the top-level transaction ID, including for writes in savepoints. Rollback removes the lines too. Truncation is refused.
- A copy starts in a fresh repeatable read transaction. Keeper supplies the stage and database UUID from its trusted folder. Both must match the installed identity and the current `live.bridge`. The previous mark is a UUID for a PostgreSQL snapshot kept in this database. An unknown mark fails. Only an explicit full copy starts with SQL `NULL`.
- The same snapshot governs the mark and the cursor. For a delta, PostgreSQL shows committed rows and we skip writers already visible at the previous snapshot. A writer with a smaller line number can finish later. Keep intervals in order and use line order **inside** each interval. Sequence gaps are normal. Keep IDs and JSON as text through transport to preserve large numbers.
- Exclude the identity, journal and marks from every full copy. Never transfer these tables between databases. A restore needs a fresh identity, empty journal and acknowledged new full copy before opening. A whole volume rolled back with its identity intact still needs the separate loss checks.

## Bounded reader

[The reader](../src/recovery.ts) opens its own connection. Give it the local Keeper address and trusted pairing details. For example, after a synthetic full read, test the next interval in memory with

```ts
const source = { stage: 'test' as const, name: reach.name, epoch: peer.epoch };
const first = await readInterval(address, source, null);
const next = await readInterval(address, source, first.mark);
```

Only use a previously acknowledged position for an actual incremental backup. The returned mark carries the stage, database UUID, pairing epoch and local snapshot ID. The reader checks those fields on input and returns the previous ID too. The epoch comes from the trusted caller. PostgreSQL checks database identity and local marks. Neither authenticates an external acknowledgement. Reject a stale, modified or unrelated acknowledgement at the future signed boundary.

The reader counts up to one row over budget in the same snapshot and checks the mark belongs to this transaction. It fetches 16 rows at a time through an empty final page. It rejects missing or excess rows, invalid journal order and failed commits. It buffers at most 10,000 rows and 16 MiB of UTF-8 field data, with 15 seconds for the whole attempt. These are provisional ceilings. Tests may tighten them. Framing, JavaScript objects and one incoming page cost extra memory. Counts detect truncation but cannot authenticate content. The reader returns plaintext in memory only.

With Node 24, workspace dependencies and a local Docker socket, run [the integration check](../test/recovery.check.ts) from the root. It uses a separate disposable PostgreSQL 17.11 container with a random password and an ephemeral loopback port.

```sh
node --test apps/bridge/test/recovery.check.ts
```

It passed for an empty full copy, 32 rows in one transaction, multibyte accounting, limit failures, incorrect identity or epoch, a cursor cut short after 16 rows, a blocked query and a retry from the same mark.

## SQL contract under test

Use one dedicated owner connection. Here `$1`, `$2` and `$3` are bound parameters. Only the test uses literal synthetic values.

```sql
BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT recovery.start_copy($1, $2, $3);
FETCH 16 FROM records;
-- Repeat FETCH until empty, then commit.
COMMIT;
```

The result of the select is provisional. The full cursor returns table and row, the delta returns line, writer and change. Each JSON value is limited to 256 KiB, so 16 rows carry at most 4 MiB of JSON before framing. The caller controls fetch size. An oversized change aborts the original write. This provisional limit needs review before activation.

On any failure discard the entire interval and retry from the last acknowledged mark. Even a committed mark alone proves nothing about delivery. A lost commit reply can leave an unused local mark. Future delivery must seal and durably store the whole interval, verify continuity against the last acknowledged position and atomically advance the admin’s mark. Never acknowledge a page or publish half a transaction. Do no application writes on the copy connection.

## Evidence and next step

The check passed on PostgreSQL 17.11. A transaction stayed open across a full copy and a later writer’s delta. Its insert and update arrived together in the next interval. A rolled-back partial read could be retried. The check also exercised delete, denied access, write rollback, oversize rejection, disabled capture, wrong identity and isolation.

Before wiring startup, add a versioned installation and coverage check to each stage’s Keeper alongside its explicit table grants. Validate the exact trigger definitions, event masks and table identities. Include schema names before adding plugins. Cover every newly declared durable table, including secret changes, and journal schema changes in their transaction. Confirm that Live cannot bypass capture. Restore still needs atomic replay, sequence repair, loss detection and a hold on uncertain jobs. Today a disabled trigger blocks copying while disabled, but a privileged removal and reinstatement can hide a gap. Start a fresh full copy after any suspected gap. Delta scans and storage grow with history. Measure them and define safe retention before polling. Sealing, signed delivery, restore verification, jobs and file ordering remain open. Copies on the same physical host share its failures.
