# Storing a stage’s background jobs

This disposable exercise takes [the pure transitions](jobs.md) through PostgreSQL. [The adapter](../src/job-store.ts) stores one command at a time. **It cannot authorise or perform a send.** No running service installs [the schema](jobs.sql). Use synthetic requests only. The journal rehearsal does not yet cover these tables.

## Reproduce

From the root with Node 24, workspace dependencies, a trusted local Docker socket and the local image `postgres:17.11` run

```sh
node --test apps/bridge/test/job-store.check.ts
```

[The check](../test/job-store.check.ts) runs a uniquely named disposable container on an ephemeral loopback port with a random password. It creates a separate database for a same-stage restore. Cleanup stops that container and Docker removes it. If interrupted, verify the exact `job-check-<uuid>` container before stopping it. Start fresh on the next run.

The test passed on PostgreSQL 17.11. Competing connections produced one claim, one intent and one owner decision. A stale worker lost its turn. A policy that had expired, a lease expiring during a write and an unexpected request left no intent. A claim already expired at the start moved to waiting and retried after its delay. A restored claim stayed Unknown in a closed queue. A login with access to the live schema could not read jobs.

## What commits

- The fixture pins one stage, database UUID and pairing epoch. Every transaction locks that binding and the matching live identity. The trusted caller must supply the original scope with every command and never retarget it to a newer pairing. Wrong identity or epoch fails before reading a job.
- The key identifies one immutable request, kind and original schedule in this database. Supply the exact synthetic request including destination as one string, up to 64 KiB. An identical enqueue returns `null`. Changing the definition under that key fails. A job row has one revision and state, with clock fields only during a lease.
- Each update locks the row, compares the expected revision and increments it once. The adapter samples the Bridge clock after locking. It requires a nonempty boot identity. A stale revision, missing row or unchanged timer pass returns `null`. A changed row comes back only after a confirmed commit. On connection loss, read the durable state before deciding anything. Never infer failure to send from a missing reply.
- For `recordSend`, compare the exact request and hold the requested current policy number under a shared lock. Only a transition from claimed to sending writes an intent. It references the immutable request by key and records revision, epoch and policy. Check policy age and the original lease again after inserting it. Failure rolls back both changes. **Even a successful command can return waiting or stopped instead.** No receipt, including sending, permits delivery.
- A worker can report uncertainty or let the lease expire. Either holds the send as Unknown. An owner decision needs the same identity and revision and a trusted assertion that old senders have been fenced. A restore requires a fresh database binding naming its predecessor in the same stage. Only restore inserts are possible there. Completed jobs stay done and everything else is held. There is no reopen path in this exercise.

## Enqueue with an enquiry

The [notification rehearsal](../../../docs/plugins/email-admission.md#try-postgresql-with-the-forms-examples) uses `enqueueExternalIn(client, scope, definition)` inside the winning Forms transaction. Give it the same connected client with an open transaction, the expected stage, database name and epoch, plus a new job key, exact synthetic request and scheduled millisecond. The helper locks the binding and refuses restored queues and existing keys. Roll back the entire operation on error. It never commits or claims the job. Earlier receipts skip the operation and retain their original alert status even if no job exists.

## Before integration

The fixture uses an owner connection and a fixed binding. Caller roles, the fencing assertion, clock and restored rows are trusted inputs. They provide no proof of identity, actual worker shutdown or restore integrity. Policy freshness alone says nothing about permission for a destination. A lease or permission may lapse during commit. Do not expose this interface to plugins or the network.

Next give the stage’s Keeper a versioned declaration for these tables, narrowly scoped database privileges, pairing changes and [journal coverage](README.md). Extend the transactional enqueue exercise to the reviewed runtime and join local completion to its application transaction. Bind authenticated owner decisions and an audit record to the exact job. Verify restored requests against the sealed source and keep the queue closed through recovery review.

Before any external effect, require the winning worker’s confirmed transition to sending, then recheck the current lease, policy, pairing, plugin and exact destination rights at the delivery boundary. Prove worker fencing and lost commit handling with process kills and a synthetic destination. Polling, calendar schedules, real delivery and reopening after restore all remain outside this exercise.
