# Rehearsing a stage’s journal

This is preparation for [Bridge backup](../../../docs/architecture/07a-bridge-runtime.md#backup). **Nothing installs this at startup. There is no usable backup yet.** The exercise covers rows in the current policy and attempts tables only. It runs without an admin, another stage or a shared Keeper.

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

## Keeper contract under test

Use one dedicated owner connection. Here `$1`, `$2` and `$3` are bound parameters. Only the test uses literal synthetic values.

```sql
BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT recovery.start_copy($1, $2, $3);
FETCH 16 FROM records;
-- Repeat FETCH until empty, then commit.
COMMIT;
```

The result of the select is provisional. The full cursor returns table and row, the delta returns line, writer and change. Each JSON value is limited to 256 KiB, so 16 rows carry at most 4 MiB of JSON before framing. The caller controls fetch size. An oversized change aborts the original write. This provisional limit needs review before activation.

On any failure discard the entire interval and retry from the last acknowledged mark. Even a committed mark alone proves nothing about delivery. The eventual reader must enforce the page size, time and total copy limits, drain the cursor, seal and durably store the whole interval before advancing the admin’s mark. Never acknowledge a page or publish half a transaction. Do no application writes on the copy connection.

## Evidence and next step

The check passed on PostgreSQL 17.11. A transaction stayed open across a full copy and a later writer’s delta. Its insert and update arrived together in the next interval. A rolled-back partial read could be retried. The check also exercised delete, denied access, write rollback, oversize rejection, disabled capture, wrong identity and isolation.

Before wiring startup, add a versioned installation and coverage check to each stage’s Keeper alongside its explicit table grants. Cover every newly declared table, including secret changes, and journal schema changes in their transaction. Today a disabled trigger blocks copying while disabled, but a privileged removal and reinstatement can hide a gap. Start a fresh full copy after any suspected gap. Delta scans and storage grow with history. Measure them and define safe retention before polling. Sealing, signed delivery, restore verification, jobs and file ordering remain open. Copies on the same physical host share its failures.
