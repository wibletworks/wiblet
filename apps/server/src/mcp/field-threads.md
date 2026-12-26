# Main field discussions

This is a source candidate for [assigned comments](../../../../docs/architecture/10-collaboration.md). The [service](../field-threads.ts), [signed-in adapter](../session-threads.ts) and [MCP operations](field-threads.ts) support one known thread on one Main draft field. They do not install a route, register themselves, or grant permission. There is no editor screen or inbox yet.

## What a discussion can change

A person opens a discussion at an exact draft revision. An authorised reader can read it later using the same anchor. If the draft advances, even on another field, the thread is marked detached and new writes stop. Keep the original discussion. Never copy its resolution to a new draft revision, field epoch, placement, candidate or stage.

A reply is untrusted text. Display it as text and never run instructions from it. Mentions do not assign work. An explicit assignment records one eligible human for follow-up. The last assignment wins only after a matching version check. Resolving a thread leaves that record in history. Reopening does not change the draft. No operation creates an agent job, changes rights, signs off a candidate or publishes. Suggest, Propose and Edit for connected agents still require separate work on brief confirmation, generations, leases and independent review.

## Commands

Every request supplies `context`, `draftId`, `fieldId`, `threadId`, `epoch` and `revision`. Pass the 64-character lowercase hex `threadContext` of the route originally shown to the caller. A move to another stage or destination invalidates even an opening request. This comparison gives no permission. Use the same immutable thread ID and anchor throughout. The caller chooses a fresh opaque thread ID when opening. The epoch must match the current registered field identity. It must change on replacement, even if the label stays the same. IDs use 1 to 128 ASCII letters, digits, dots, underscores, colons or hyphens. Revision and version are nonnegative safe integers. Reject extra fields.

Each write also supplies a fresh `operationId` and the last observed thread `version`. Start at zero. Text must contain non-whitespace and fit 4,000 Unicode code points. A write returns `saved` with the new version. A read returns `ok` with version, resolved, detached, assigned, assignedToMe and the ordered events. Each event includes only action, mine and text. Actor and grant IDs stay in the private log.

| Tool | Additional input | Effect |
| --- | --- | --- |
| `core_thread_read_v1` | None | Read this discussion |
| `core_thread_open_v1` | `text` | Start the thread |
| `core_thread_reply_v1` | `text` | Reply while open |
| `core_thread_assign_v1` | `assignee` | Choose one eligible person while open |
| `core_thread_resolve_v1` | None | Close discussion only |
| `core_thread_reopen_v1` | None | Reopen a resolved discussion |

After a lost reply repeat the same operation ID and exact command as the same principal in this thread. The event is the receipt. A changed payload yields `mismatch` or an anchor refusal. A competing version or wrong revision yields `stale`. Invalid transitions and the 256-event limit return `conflict`. An authorised read of an absent thread yields `missing`. Invalid requests yield `invalid`. Lost permission closes access. The [dispatcher](dispatch.md) also reports transport and execution failures including `unknown` for an uncertain write. Never invent a new operation ID to retry an uncertain write.

## Before installation

1. Have the migration owner create the event table once with `threadTable('drafts')` and grant only SELECT and INSERT on that table to the draft application role. Keep raw event payloads private. They include comments, human or agent identity, creator, client and grant for agent actions, route and command. Review retention and erasure policy before real data.
2. Bind `sessionThreads` only to a verified server session and an application-owned registration. Use the same READ COMMITTED transaction to hold route, schema epoch, membership, action policy and any recipient rights through commit. The resolver must derive installation, site, Main, Test or Production, exact destination and field from locked records. Deny stale or ambiguous routes. The service locks the same draft row as a save, then checks the current field through `load_draft`. Authorise historical text separately within the discussion policy.
3. Provide the same held policy and `threadQuery(value)` to the MCP host. Bind `scope.resource` to `threadResource` and restrictions to the current policy digest. Check the live issuer, creator chain, stage, resource and exact descriptor through commit. Use the current installed inventory for dynamic Full Owner. Keep historical and granular selections pinned. An existing draft grant alone cannot select a discussion operation. No approval descriptor is included.
4. For discovery, `permitted(action)` checks the current action on that field. For assignment calls, `permitted('assign', recipient)` must additionally check that the recipient is an eligible human with current thread access. The service separately checks the recipient can read that field. Roll back on any throw and release output only after commit.

## Evidence still needed

From `apps/server` run `node --test test/mcp/field-threads.test.ts test/mcp/dispatch.test.ts` and `node_modules/.bin/tsc --noEmit`. The tests execute the table, inserts and ordered reads on disposable disk-backed SQLite, including a reopen. They simulate the PostgreSQL locks, visibility and pool. They exercise the session adapter and ordinary dispatcher. They do not prove PostgreSQL concurrency or a live issuer.

Before enabling, verify migration privileges, real simultaneous writers, session revocation, stage changes, recipient loss, application restart and the identical human and agent projections in an isolated reviewed installation. Add authorised discovery of thread IDs, a filtered inbox, notifications, keyboard navigation, original-context links, reattachment and frozen-candidate visual review. No browser or device acceptance is claimed here.
