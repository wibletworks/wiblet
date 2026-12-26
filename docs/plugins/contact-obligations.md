# Review a participant without guessing their identity

**Private Test exercise only.** This optional [service](../../apps/server/src/contact-obligations.ts) records a request for an independent contact review. The source keeps the original record. Only an explicitly authorised recipient sees a review reference, its state and whether they have read it. The queue creates no person or link. The optional joined exercise below uses the separate Contacts directory to make a reviewed link. Neither changes subscriptions, bookings or analytics or sends a message.

The service has no installed routes, saved grants, background worker or production stage. The [focused test](../../apps/server/test/contact-obligations.test.ts) binds it to the standard MCP SDK in memory, with synthetic authority and private temporary SQLite files. From a prepared checkout with the server dependencies and Node 24, run `node --test apps/server/test/contact-obligations.test.ts`. No listener or provider is required.

## Follow one request

In the exercise the source commits an order and requests review of one guest slot. A purchaser is a separate participant even when the two people share an inbox. Use the operations below only if listed. No tool accepts an actor, identity match, destination, receipt or grant from its caller.

| MCP name | Direct action and arguments | What to expect |
| --- | --- | --- |
| `core_contact_review_inbox_v1` | `inbox {}` | Pending and uncertain items for the current recipient, newest first. An empty inbox says nothing about restricted records. |
| `core_contact_review_inspect_v1` | `inspect { "ref": "<ref>" }` | Check the current generation. An unavailable reference may have expired, moved or become restricted. Refresh the inbox. |
| `core_contact_review_read_v1` | `read { "ref": "<ref>" }` | Acknowledge seeing it. The obligation stays open. |
| `core_contact_review_claim_v1` | `claim { "ref": "<ref>", "request": "review_1" }` | Reserve the existing intent once. Keep this exact request ID and reference for an uncertain retry. |
| `core_contact_review_reconcile_v1` | `reconcile { "ref": "<ref>" }` | Ask the owning service for evidence. Only a confirmed linked or dismissed outcome closes the item. |

Replace `<ref>` with the opaque reference from the inbox. **Unknown** means the reservation has no confirmed outcome. Never infer that a link succeeded or retry a contact edit because the reservation exists. Recover the original decision from the authorised source. If responsibility changed, ask the owner to investigate the old intent and issue a fresh generation. Do not transfer a prior claim, receipt or read state. The fixture supplies synthetic proof. There is no installed contact decision screen.

## Use the joined Test inbox

The [inbox](../../apps/admin/src/ui/ContactInbox.tsx) and [directory](contacts.md) share a private fixture. They have no installed navigation entry. An operator can follow this sequence in the [Chromium check](../../apps/admin/browser/contact-inbox.check.ts).

1. Under **Contact reviews**, choose **Mark read**. The review remains open. **Claim review** reserves this participant for your current grant. **Check decision** reports when no decision is confirmed.
2. Give the review reference to the authorised independent reviewer through the host’s private review process. Confirm the exact source, participant slot, intended person and revision. The fixture supplies this decision in code. Neither the operator nor their sponsor can approve it here. That holds for a link and for the detachment that corrects one.
3. Open the confirmed person in Contacts. Enter the same reference in **Link review reference** and choose **Link**. A missing or stale approval makes no change. For an uncertain save, use the directory's pending retry. Do not make another person or start a second link.
4. Choose **Check decision** again. **Link confirmed** clears this request from the inbox. An inaccessible record, missing receipt or later detach can make a decision unavailable. Stop and have the source owner reconcile the original records. **Refresh reviews** rechecks visibility. Remount on any actor, source or grant change.
5. With separate management permission, choose **Pause reviews** to hold unfinished work and skip new events. Review held and missed events with the owner before choosing **Resume held reviews**. Only current, still-authorised generations return. A newer assignment supersedes the older generation even during pause. Missed events need an explicit new source decision. These controls affect only this source's review recipe.

| Additional MCP name | Direct action | Purpose |
| --- | --- | --- |
| `core_contact_review_status_v1` | `status {}` | Read the pause state and revision. |
| `core_contact_review_pause_v1` | `pause { "expected": 1 }` | Hold the revision just inspected. |
| `core_contact_review_resume_v1` | `resume { "expected": 2 }` | Resume that exact paused revision. |

Replace example revisions with current values. An immediate identical retry by the same principal returns the committed setting. A stale change cannot flip a later revision. Reinspect before making a new choice. The three controls require separate `reviewControls` pins and a current owner delegation check through `manage`. Existing review pins add no management rights.

The [joined provider](../../apps/server/src/contact-inbox.ts) uses one dedicated Test database for both services. Bind the trusted source identifier to its reviewed package, instance and workspace. Resolve the directory actor, sponsor, issuer, expiry, operations, row and history rights in `directory` under the same lock. Use only `directoryFor` for joined changes. Supply an independently verified, unexpired directory review keyed by the current opaque obligation reference. A claimed reference is a selector, never proof. Do not expose the internal claim resolver. Reconciliation matches the most recent participant link, operator, directory partition and exact saved request digest. The joined exercise supports confirmation of a link only. It cannot infer dismissal.

Run the [joined tests](../../apps/server/test/contact-inbox.test.ts) on a prepared checkout with Node 24 and the configured Chromium harness.

```sh
node --test apps/server/test/contact-inbox.test.ts
(cd apps/admin && node --import tsx --test browser/contact-inbox.check.ts)
```

These checks use synthetic authority. The management tests use the shared dispatcher. The browser uses a private test bridge. Neither proves an installed session, a mounted review issuer, live revocation during response delivery or a cross-database commit.

## Bind one trusted source

- Use one dedicated SQLite connection for the owning Test transaction. Construct `contactObligations(db, target, policy)` once per trusted installation, workspace, site and source instance. Pin the exact package digest. Serialise use of that connection, including across awaits. Other readers and writers use separate connections. All authority callbacks must be side-effect free and use current data protected by the same transaction or a stronger host fence.
- For a source such as Bookings, call `record({ event, record, slot, generation })` in the source write transaction before commit. Use opaque identifiers only. Allocate an increasing generation per record and participant slot. Change it on reassignment or a new decision. Roll back both writes on conflict. No raw participant details enter the ledger. No analytics input or export is required. For a different database, first design and review an atomic source outbox and replay boundary. Never make an existing booking depend on optional Contacts availability.
- Resolve the rule, version, accountable owner, narrow workload grant and recipient from trusted state in `activation`. Return null for disabled or ineligible events. A skipped generation cannot be backfilled by replay. Issue fresh versions and grants after suspension or replacement. Check current participant consent, assignment, source visibility and owner delegation in `visible`. Confirm the exact original decision, claim, participant, generation and proof in `receipt`. Return null on uncertainty. Never perform external work in a callback.
- Use the shared [operation registry](../../internal/operations/registration.mts) with `reviewBindings` and explicit reviewed fingerprints. The resource is `contact-review`, destination is `test`, and the plugin source pins the instance and digest. Bind the restrictions digest to recipient and source limits. In `access`, independently verify current identity, client, grant, sponsor, operation and expiry. Supply the held resource and saved finite approval. Never derive an approval from discovery, an existing full key or a visitor request.
- Use the returned operations with [composeOperations and operationTools](../../apps/server/src/mcp/dispatch.ts). Use the direct call only with a server-resolved principal. Both paths use the same contracts and locked service. Keep the host disabled until issuer, human session, approval UI, source decision lookup, revocation through delivery and restore behaviour are reviewed.

## Trial readiness

| Accepted design | Evidence here | Still needed before trial |
| --- | --- | --- |
| [Shared contacts](../architecture/17-contacts.md) | Separate slots, filtered review references, no matching by address | Verify installed consent, independent review issuance, erasure and restore together. |
| [Automations](../architecture/18-automations.md) | Source transaction, pinned rule, unique intent, restart-safe claim and receipt reconciliation | Installed rule authoring and simulation, missed-event review, causal limits and durable worker. No external action is attempted. |
| [Notifications](../architecture/19-notifications.md) | In-app obligation state, recipient filtering, read without resolution and generation replacement | Installed navigation, pagination, refresh cursors, snooze, preferences, grouped incidents and accessible operator checks. |

This exercise scans the small local queue. Keep all event and claim records through the replay window. Before restoring or migrating, stop writers and reconcile the source, generations, claims and decision receipts, including unseen later snapshots. A rollback of this database alone can lose deduplication evidence. Superseded unknown claims remain in the ledger for authorised recovery and cannot be acted on from the new generation.
