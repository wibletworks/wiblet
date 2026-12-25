# Background work in one stage

[The job transitions](../src/jobs.ts) rehearse [work in the background](../../../docs/architecture/07a-bridge-runtime.md#work-in-the-background) in memory. There is no running timer, storage, authorisation check or delivery. The functions take trusted, typed rows and propose changes. Only the caller can make them durable.

## Try it

From the root with Node 24 and workspace dependencies run

```sh
node --test apps/bridge/test/jobs.test.ts
```

[Six synthetic tests](../test/jobs.test.ts) passed. They use explicit times and no sleeps, network or mail. For example, this simulates a worker disappearing after it recorded an external request.

```ts
import { advance, schedule, tick } from './apps/bridge/src/jobs.ts';

const source = { stage: 'test' as const, name: '11111111-1111-4111-8111-111111111111' };
const now = { wall: 100_000, up: 50_000, boot: 'a' };
const queued = schedule(source, 'sample', 'external', now.wall);
const claim = tick(source, [queued], now)[0]!;
const sending = advance(claim, claim, 'recordSend', now)!;
const later = { ...now, wall: 130_000, up: 80_000 };
const held = tick(source, [sending], later)[0]!; // unknown
```

## What can run again

- A timer pass considers at most 32 distinct keys in one stage and database. Scheduled claims default to off in Development. Turning claims off still allows expired leases to be examined. Select due and expired rows before applying the batch limit.
- A claim counts as one try. A failure before recording any send, or a lost claim at 30 seconds, waits one second before becoming eligible again. Each delay doubles up to a minute. The tenth safe failure stops the job. The job keeps its key throughout. The batch size, lease and delays are provisional.
- Supply one trusted [Bridge clock reading](../src/clock.ts) per pass. Due times are absolute wall milliseconds. Moving the wall forward can make work due sooner. Lease age uses the longer elapsed time on either clock. A changed boot ID or a backward wall clock expires the lease. Some systems have no boot ID. A restore must always use the explicit restore path.
- Only a local claim can complete via `localDone`. An external claim must first enter `sending`. Its original lease continues. Clear confirmation while current finishes it. An ambiguous result or expired send becomes **Unknown**, even on the tenth try. There is no automatic retry from Unknown, including for services that may deduplicate.
- An owner who verifies the outcome may mark it done or, only after ruling out both delivery and a still-running sender, allow a delayed retry within the attempt limit. A stale revision returns `null`, including for a repeated decision. A mismatched key, stage or database throws. Neither permits work.
- When restoring into a fresh database for the same stage, hold every unfinished job as Unknown. Even a waiting row may have run after the copy. A completed job stays done. An earlier database’s decisions no longer apply.

## Before a worker can use this

First add a declared, journalled jobs table and outbox to the stage’s Keeper setup. Include the immutable operation and recipient references, a unique job key, revision, state, clock fields and attempt count. Validate persisted shapes. Enqueue in the same transaction as the triggering change. Reject key reuse for different work. Lock the current row and condition each write on its identity and revision. A duplicate claim proposal must lose that write. Commit a local effect and its completion together under the same key.

Persist the exact external intent and the transition to sending together. Only the worker with a confirmed, successful conditional write could proceed. On a lost commit reply do nothing and reconcile. Recheck the lease, stage policy, pairing, plugin status and destination permissions before any external action. Fence old workers before owner resolution or restore. Authenticate and audit each owner decision. Prove these boundaries with competing workers, process kills and a synthetic destination before enabling anything.

Calendar recurrence in the site’s time zone, durable deduplication, queue fairness, owner screens and [backup and replay](README.md) are still open. The pure tests cannot demonstrate those guarantees.
