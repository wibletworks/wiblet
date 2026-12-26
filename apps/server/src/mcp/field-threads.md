# Main field discussions

This is a source candidate for [assigned comments](../../../../docs/architecture/10-collaboration.md). The [service](../field-threads.ts), [signed-in adapter](../session-threads.ts) and [MCP operations](field-threads.ts) support one known thread on one Main draft field. The [policy and request for people](../draft-threads.ts) find a draft’s discussions and hold the current access to them. They do not install a route, register themselves, or grant permission. There is no editor screen or inbox yet.

## What a discussion can change

A person opens a discussion at an exact draft revision. An authorised reader can read it later using the same anchor. If the draft advances, even on another field, the thread is marked detached and goes on: whoever was asked to change the field can still answer and resolve it after they saved. It keeps its first revision as its anchor. Nothing moves it to a later one. Opening needs the current revision. Never copy its resolution to a new draft revision, field epoch, placement, candidate or stage.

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

After a lost reply repeat the same operation ID and exact command as the same principal in this thread. The event is the receipt. A changed payload yields `mismatch` or an anchor refusal. A competing version, another anchor than the discussion’s own, or opening on a draft that was saved since yields `stale`. Invalid transitions and the 256-event limit return `conflict`. An authorised read of an absent thread yields `missing`. Invalid requests yield `invalid`. Lost permission closes access. The [dispatcher](dispatch.md) also reports transport and execution failures including `unknown` for an uncertain write. Never invent a new operation ID to retry an uncertain write.

## Who can take part

Whoever can read a field now can read and write its discussions, a reviewer too. That is decided by `granted_fields`, the same rule as for the draft, together with whether the field is still in use. A field that was put away takes its discussions out of sight, and brings them back unchanged. The epoch is a digest of the field’s site, collection, ID, owner, type and target. None of these can change for an ID, so only another field has another epoch.

A discussion can be given to anyone with an account who can read the field now, never to an agent. Everyone who could be given it is listed by name for people who can read the field. Someone who loses access keeps their name on what they wrote, and an assignment to them stays in the history but no longer offers them.

## The request for people

`draftThreads(pool, place)` answers one JSON body for a verified session. `place` has the installation’s ID, the stage and the destination. The site is the installed one.

| Body | Answer |
| --- | --- |
| `{ "action": "list", "draftId": "…" }` | `context`, the draft’s `revision`, the `fields` this person can read, each with its `epoch` and the `people` who can be given a discussion, and up to 200 `discussions`, open ones first. `more` says that there are others. |
| `{ "action": "read", "input": { … } }`, or another of the six actions | What the [command](#commands) answers. A read also has `written`: who wrote each event, whether that was an agent, when, and whom it was given to. |

In the list `detached` says that the draft was saved since, and `changed` that this field now holds something else. No earlier value is returned. The MCP result has no names, and is otherwise the same as a person’s.

## How an agent finds a discussion

`threadDiscovery(revision, host)` gives one more operation, `core_thread_list_v1`. It takes `{ "draftId": "…" }` and needs no field or thread ID. It answers what a person who can read the same fields finds, in the same order and with the same limit:

- `context`, `revision`, `more`, and `fields` with each one’s `epoch`, which is all that opening a discussion takes
- `discussions`, each with `fieldId`, `threadId`, `epoch`, `revision`, `version`, `at`, `resolved`, `detached`, `changed`, the `beginning` of the first comment (up to 280 characters) and whether it is `assigned`. That is all that the six operations take for it.

It has no names, no IDs of people and nobody who could be chosen. Fields that the agent can’t read are left out before anything is counted, so `more` doesn’t tell of them. The current fields and epochs are read once more before the answer leaves, and a field lost by then ends the call.

It is chosen by itself, for one draft on one stage: `scope.resource` is `threadsResource(draftId)`. The six operations are chosen for one field with `threadResource`. Neither choice gives the other, and finding a discussion doesn’t let an agent read the rest of it.

## The screen

`apps/admin/connected/discussions.tsx` opens over the editor of any entry, from **Discussions** in the editor’s menu (the three dots). It is there only while `GET /api/installation` answers with `"discussions": true`.

- The list has the open discussions first, then the resolved ones, each with its field, how it began, when, and who was asked to take it on. **Start a discussion** takes a field and some words.
- One discussion has everything that was said, **Reply**, **Resolve** or **Open again**, and **Ask someone to take this on** with the people who can read that field.
- *The field has changed since this began* and *The entry was saved since this began, but not this field* come from `changed` and `detached`. No earlier value is shown.
- Where words were erased it says *What was written here has been erased.*
- Comments are plain text. Links and HTML aren’t made of them.
- Words that weren’t sent stay when the window is closed, until the person leaves the Workbench. They aren’t stored in the browser.
- After no clear answer the button says **Try again** and sends the same request with the same operation ID, so it can’t be done twice. After `stale` everything is read again and the words stay.
- It reads again after each action and when the window gets the focus. It doesn’t poll, and nothing outside it says that there is a new comment.

`discussion-link.ts` checks every answer before the screen uses it, and sends nothing twice by itself.

## How long discussions are kept

They are kept until someone removes them. Nothing is removed by itself, nothing calls this module, and it has no usual length. **How long to keep them, and what to do when someone asks for their words to be erased, is still for the owner to decide.** Until then use invented data only.

`threadRetention(admin, place)` in [`thread-retention.ts`](../thread-retention.ts) works with the migration owner’s connection. The server’s login can neither change nor delete an event. `place` is `installation`, `site`, `stage` and `destination`, and other stages aren’t touched. There are two orders:

| Order | What goes | What stays |
| --- | --- | --- |
| `{ remove: 'resolved', before: '2027-01-31T00:00:00Z' }` | Whole discussions that are resolved now, and were resolved before that moment | Open ones, however old, and those that were opened again |
| `{ remove: 'words', actor: '…' }` | All that this person or agent wrote, in open discussions too | That they wrote, when, and their opaque ID. Everything others wrote |

```ts
const kept = threadRetention(admin, place);
const order = { remove: 'resolved', before: '2027-01-31T00:00:00Z' } as const;
const found = await kept.preview(order);          // { discussions, comments, proof }, and nothing has changed
const said = await kept.remove(order, found.proof); // 'done', or 'changed' when it is no longer exactly that
```

- After `changed`, look again. Nothing was removed.
- An order that isn’t exact, or a moment that hasn’t come yet, throws an error.
- Removing waits up to 5 seconds for those who are reading or writing, and they wait for it. If it can’t start in that time it throws, and nothing was removed.
- A repeated request doesn’t bring erased words back: it answers `mismatch`. When a whole discussion is gone, its receipts are too. Repeating the request that opened it can then make it again, if the draft is still at that revision.

**What it doesn’t reach.** Words stay in backups and database dumps made earlier, so a restore brings them back: repeat the order after one. It doesn’t find what someone else quoted, or a person’s name in another’s comment. An erased person’s ID stays in what they did and in what they were given, because the receipts depend on it. Their name comes from their account and goes with that. An agent’s words are its own: erase them with the agent’s ID.

## Before installation

1. Have the migration owner call `setUpThreads(admin)` after `setUp`. It is safe to repeat. It creates the event table, an index and three functions, and grants the draft login SELECT and INSERT on the table, never UPDATE or DELETE. Raw events hold comments, identities, creator, client and grant for agent actions, route and command. Decide [how long discussions are kept](#how-long-discussions-are-kept) before real data.
2. Call `draftThreads(pool, place).answer(session, body)` only for a session that the server verified itself, from its own origin. A session that ended throws `SignedOut`. Keep the same `place` for as long as the discussions should be found: another installation ID, stage or destination has its own.
3. For the MCP host call `holdField(value, place, agent, { draftId, fieldId })` in its transaction, and pass the result with the agent as owner and `threadQuery(value)` as the lease. It holds the agent’s delegation and the site’s structure, and checks the field and any recipient. Bind `scope.resource` to `threadResource` and restrictions to the current policy digest. Check the live issuer, creator chain, stage, resource and exact descriptor through commit. For finding, call `holdDraft(value, place, agent, draftId)` in the same way. It takes the same locks in the same order, and its result is the transaction. Use the current installed inventory for dynamic Full Owner. Keep historical and granular selections pinned. An existing draft grant alone cannot select a discussion operation. No approval descriptor is included.
4. Roll back on any throw and release output only after commit.

## Evidence

With Docker, from the root run

```sh
node --test apps/server/test/mcp/field-threads.test.ts apps/server/test/draft-threads.test.ts
```

The first file runs the table on disposable SQLite, with simulated locks, visibility and pool. The second uses PostgreSQL 17, the server’s limited login, real accounts, sessions and grants, and two connections. It covers two people writing at once, a request sent twice at once, a save that comes first, access or a session that ends while a request waits, a field put away and brought back, an agent that is ended during a call, an agent that finds a discussion and answers it, for another draft or stage and after it lost a field, and a dump that is restored to another database, where a repeated request still has its receipt and access is asked again. One case leaves out the turn that people’s requests share, and so depends on the draft’s lock alone. In that file only the MCP grant is a double, so it does not prove a live issuer.

It also covers both ways of removing: exact orders only, never with the server’s login, another stage left alone, and someone who adds to a discussion before or during its removal. With a weaker lock on the table that last case fails.

The screen’s checks need no server or database. The first covers its requests, the second the screen in Chromium over a transport double:

```sh
pnpm --filter @wiblet-internal/admin exec node --import tsx --test test/discussion-link.test.ts
WIBLET_PLAYWRIGHT=/folder/with/playwright pnpm --filter @wiblet-internal/admin exec node --import tsx --test browser/discussions.check.ts
```

Before enabling, verify a live issuer and a real stage change in an isolated reviewed installation. A filtered inbox, notifications, a list for agents, reattachment and frozen-candidate visual review remain to be built.
