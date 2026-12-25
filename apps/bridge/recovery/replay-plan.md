# Checking a full copy and its journal intervals

[The offline planner](../src/replay-plan.ts) works on the in-memory results of [the bounded reader](README.md). It produces row counts and transaction indexes only. It cannot restore a database, open a stage or run a job. This rehearsal covers the current policy and attempts row images. It rejects any other table, including jobs, intents, database identity and the journal itself.

## Try it

With Node 24 and workspace dependencies, run the [synthetic tests](../test/replay-plan.test.ts) from the repository root.

```sh
node --test apps/bridge/test/replay-plan.test.ts
```

The six tests passed. They cover an independently calculated SHA-256 value, large integers that JavaScript would round, interleaved writers, late commits, an empty final interval, truncation, repeated and missing intervals, stale or mixed identities, invalid table and transaction boundaries and size limits.

## What the caller must know

A trusted caller supplies the source fingerprint, stage, database UUID and pairing epoch. The fingerprint is a 64-character lowercase hexadecimal identifier for the paired source, synthetic here. Its derivation and authenticated distribution remain open. The caller must independently know the accepted full snapshot ID, latest snapshot ID and latest manifest digest. Never learn those expectations from the candidate copies. An older, internally consistent prefix can otherwise pass.

```ts
const full = describeCopy(source, completeFullRead, null);
const delta = describeCopy(source, completeDeltaRead, full.manifest.digest);
const plan = planReplay(trustedAnchor, [full, delta]);
```

Only describe a completed reader result. Never recompute a manifest to repair a damaged copy. Keep the records unchanged. Validation is a point-in-time check. Any future consumer must verify the bytes it actually consumes.

## Format 1

Hash the following JSON array followed by a line feed, then each record array followed by a line feed. Use Node’s compact `JSON.stringify`, UTF-8 and SHA-256 in lowercase hexadecimal. Preserve each PostgreSQL JSON field as its original string. Whitespace in that string counts. The byte count sums the UTF-8 lengths of all record fields before framing.

```text
[format, source, stage, name, epoch, previous, prior, mark, rows, bytes]
```

Here `name` is the database UUID. Both `previous` and `prior` are null only for the initial full copy. Each later interval names the preceding snapshot mark and preceding digest. Each mark identifies a local PostgreSQL snapshot through the reader’s private marks table. No raw snapshot or database identity row is installed elsewhere.

- The provisional ceiling is 128 intervals, 50,000 rows and 64 MiB of field data in total. Each interval allows 10,000 rows and 16 MiB, with 256 KiB per field. These limits apply to already materialised inputs. A future transport must bound decoding and time separately.
- Keep interval order. Within a delta, keep increasing journal line order. A later interval may start with a lower line number. Gaps are normal. Duplicate lines, repeated marks and a writer split across intervals fail the whole plan.
- Writer groups contain zero-based row indexes in first-appearance order. They can interleave. Never sort groups by writer or concatenate them as if they represented commit order. Treat the entire interval as indivisible. No plan is returned until the expected final mark and digest match.

## Before recovery

A digest detects changes against an independently trusted value. It provides no authentication, confidentiality or evidence that the source captured every change. The planner checks basic image shapes only. It does not validate original schema constraints, compare every before image or infer missing transactions from sequence gaps.

Next bind the manifest and sealed bytes to the authenticated pairing and owner recovery key described in [the backup design](../../../docs/architecture/07a-bridge-runtime.md#backup). Persist and verify the entire sealed interval before atomically acknowledging its mark and digest. Establish a trustworthy latest acknowledgement after admin loss. Until then, use only synthetic fixtures.

A future restore also needs complete table and schema coverage, atomic replay, sequence repair, a new database identity and a closed stage through verification. Keep [unfinished jobs](job-store.md) on hold for a person, including jobs that appeared to be waiting. Neither job replay nor sending is part of this format.
