# Review uncertain external jobs on Test

This private source patch implements the [offline attention queue](../../../../docs/architecture/29-observability.md#independent-review-amendments) for an uncertain external effect. It gives an operator a way to involve a responsible person while email is down. There is no send, job transition, lookup against an external provider or automatic retry here.

## Operator journey

1. Under **Needs review**, choose **Open** beside the case. The most urgent come first, and times are by this browser's clock. On the affected record, check the Test review alias, observation time and evidence age. An unknown outcome can mean the provider accepted the work before the reply was lost. Check the record before doing anything else. Never resend from this screen.
2. **Request review** sends the case to the operations review queue. Operations can also find a new case before anyone requests help. Acknowledging it leaves the deadline and evidence intact.
3. On the next authorised read at or after the deadline, the duty owner sees an overdue case. The deadline is stored with the review and cannot be extended by another observation of the open case. This routing works without a notification worker. The host must give the responsible role an appropriate page of authorised records.
4. After acknowledging, an authorised handler can choose **Close this review** and confirm **Record as handled elsewhere**. The operational review closes. The job outcome stays unknown. A higher, independently committed job confirmation can subsequently update the evidence. Neither result proves inbox delivery.
5. If the response is lost, choose **Check again**. The [Workbench panel](../../../admin/connected/attention-card.tsx) clears uncertain results and suppresses concurrent commands. It discards late responses after the session changes. A fresh read is the only recovery step it offers after an unclear write.

The fixture marks evidence stale after five minutes and escalates after thirty minutes. These are illustrative thresholds measured from observation time. They concern one review and say nothing about overall host or visitor health. Refresh to see current status. There is no running alert scheduler.

## Installation contract

- The [queue service](queue.ts) accepts a trusted adapter to a committed [Bridge job](../../../bridge/src/jobs.ts) and its original receipt, binding, release and handler. Import only a known Test effect. Allocate one stable UUID per logical effect. Verify the source identity, installation, workspace, destination and pairing outside the tool boundary. No client may submit observations. A restored database with a different identity requires separate reconciliation.
- Use the [table](queue.sql) only in a dedicated synthetic schema. Its append operation stores the audit decision and review together. The latest version of a ticket is authoritative. An old row with a deadline is historical. Repeated observations are deduplicated, a late timeout cannot supersede a newer confirmation and one source job cannot bind to a second alias. The runtime needs a trusted search path and a transaction host that commits only on success. Keep ownership, DDL, update, delete and truncate outside its privileges. No database roles or migrations are installed by this patch.
- For a human request supply a current session-bound `operator` and for the inbox supply a page of at most 32 already authorised effects from one target and actor. Check both the actor and sponsor before pagination. Hold the exact resource, source, policy and grant through commit. Advance the policy epoch even on revoke and restore. Sign-out, expiry or a changed decision must withhold output. Give `expires` as `null` only for a saved grant that never expires, as the shared [registration](../../../../internal/operations/registration.mts) does. That is for an agent through the typed operations: `operator` and `inbox` serve people, whose sign-in always ends, and refuse `null`. A missing or odd value is refused everywhere. On a lost or conflicting mutation reload the ticket. Never infer a review from a count.
- The [shared types](../../../../internal/operations/attention.ts) carry the public projection. The durable journal stores digests of the source identity and decision party, versions, times, action and phase. Guard those digests as sensitive operational data. Keep the original authority and provider evidence separately. No address, recipient, raw job key, query string, comment or provider payload is needed on the card.
- Mount the [typed operations](operations.ts) in the normal dispatcher only after approval. Pass a held transaction and independent current resource authority. Save explicit versioned, scoped pins and intersect them with actor and sponsor rights. A visible record cannot create an entitlement. The issuer remains responsible for a consistent whole-list snapshot and for supplying the same policy to UI and MCP. The source adds no default routes or grants.

| MCP operation | Additional authority and input |
| --- | --- |
| `core_attention_status_v1` | Current status right on this exact effect, empty object |
| `core_attention_request_v1` | Request review of an open effect |
| `core_attention_acknowledge_v1` | Acknowledge an open or requested review |
| `core_attention_handled_v1` | Record outside handling of an acknowledged review |

Every change requires status permission plus the corresponding right and pin. Submit only the resource UUID, current version and a fresh request UUID. Reuse a request UUID only for the identical command and party at the same policy epoch. A matching replay returns current status without another audit entry.

## Offline verification

From the repository root with Node 24 and the frozen workspace dependencies available, run the following.

```sh
node --test apps/server/test/attention.test.ts apps/server/test/mcp/dispatch.test.ts internal/operations/catalogue.test.mts internal/operations/registration.test.mts
(cd apps/admin && node --import tsx --test test/attention-card.test.tsx)
apps/server/node_modules/.bin/tsc -p apps/server --noEmit
```

The [service tests](../../test/attention.test.ts) exercise the table in isolated SQLite fixtures, including file reopen, a lost reply after commit, denied audit insertion, hidden records, clock boundaries, source drift and registered MCP invocation. The [UI tests](../../../admin/test/attention-card.test.tsx) cover rendering, explicit confirmation and controller behaviour. The final MCP permission wait crosses the review deadline in a regression test. Both the human and MCP results must then show stale evidence and the duty owner. Server type checks and focused admin type checks passed using the server's installed React declarations. The full admin project cannot resolve those declarations on its own here. With the declarations mapped, the same 108 existing errors remain with and without the new files.

This is an isolated adapter and UI component. PostgreSQL privileges, the import from the Bridge and MCP sign-in have [their own proof](../attention-host/README.md#postgresql-proof), and so has [the screen in a browser](../attention-host/README.md#browser-proof). The [review authority](../attention-host/authority.md) saves who may review what. A place in the Workbench's menu and MCP over a real network still need integration and independent proof. The earlier diagnostic profile on a separate branch does not cover this workflow.
