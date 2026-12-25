# Claim an enquiry notice for a mock provider

[Owner guide](resend.md) · [Admission](email-admission.md) · [Provider registry](provider-registry.md) · [Adapter contract](resend-api.md)

This is a local worker exercise for `email.transactional` major 1. It uses [the reviewed package fixtures](../../tools/email-check/fixtures.mjs) and an injected function that records calls in memory. No network, credential, container, running stage or actual delivery is involved.

## Try it

Use Node 24 in a trusted checkout with Bridge dependencies installed and run from the repository root

```sh
node --test apps/bridge/test/notice-dispatch.test.mjs
```

The [seventeen tests](../../apps/bridge/test/notice-dispatch.test.mjs) passed on Node 24.22.1. Twelve concurrent attempts for one job resulted in one mock acceptance. Independent SQLite connections reopen [the worker table](../../apps/bridge/recovery/dispatch.sql) for every statement. The cases include a stale worker, a lost reservation reply, an expired send, rate limits, malformed evidence and revoked grants. Temporary files are removed on completion. PostgreSQL locking and live delivery have not been demonstrated by these tests.

## Host API

Only the trusted host calls [the dispatcher](../../apps/bridge/src/notice-dispatch.ts). The provider package, Forms, site code, visitors and agents have no access to these functions. An agent can run the synthetic check without receiving a grant.

1. Give `admitDispatch(one, outbox)` the winning operation’s transaction. Supply the physical source identity (site, stage, database and pairing epoch), independently known event and job IDs and consumer pin, original decision, creation time in milliseconds and exact immutable prepared payload. Only a queued decision creates a ticket. Key or receipt collisions abort admission. Preserve off and unavailable outcomes in the operation store. Never call admission from polling, receipt reads or recovery.
2. `dispatch(one, job, host)` reads only an existing ticket for this source. For this call each `one(sql, parameters)` must return a single row or undefined after its own confirmed commit. Do not wrap the worker in a transaction spanning the mock handoff. A lost commit reply must stop the caller. Read the persisted state before making another decision.
3. The host’s `read(job)` must load the immutable outbox and fresh approved binding independently. The host supplies a single pinned adapter and a current registry, explicit external permission, exact owner-approved sender and office, and the provider file map from the trusted installed snapshot. Every routing, address, key, package or grant change must increase the generation. An off-only installation is never an enabled snapshot.
4. The worker matches the stage, database, epoch, original event, package pins, purpose, recipient reference, template, service major and generation. It checks the complete provider inventory and the secret and sender references against the owner grant. The regenerated request must exactly match the original bytes. Changing a binding or choosing another provider cannot reroute a job.
5. `resolve(ref)` receives only scope, provider pin, generation, job, secret name and exact method and URL. It returns an opaque host operation bound to this request or refuses. It never returns a key. The mock rechecks authority after resolution and the committed sending reservation. No second provider is consulted. Never expose the host operation or the provider response to the consumer.

The table records scope, identifiers, a request fingerprint, timing, revision, attempts and status. Protect it as private operational data. Keep the exact bytes in protected outbox storage. Do not log the payload, provider answer, address or credential. The operation owner retains the relation between the receipt and the original form key.

## Start the mock under the authority lock

The required `MockHost.handoff(job, initiate)` supersedes the unguarded call at `75502c84`. The existing `read` and `resolve` methods supply preliminary evidence and a dormant callable only. There is no fallback if the gate is missing. The host must implement this sequence in the combined fixture.

1. Open a short transaction in the paired stage. Acquire locks in one agreed order shared with admission, revocation and other workers. Lock the provider and notice policies against changes, the source pairing and the full dispatch ticket against competing transitions. Reject restored or detached sources. Every owner change, including turning off external access, must advance the provider and notice generations together in one transaction. A revoke followed by a new grant must never reuse a generation.
2. Read the original outbox and current authority in that transaction. Verify the installed package, generation, owner grant, address configuration, credential binding and explicit stage permission while protected against changes. Call `registry.recheckIn` using that client. If refused, return without initiating. On success pass the locked `notice_dispatch` row and fresh `{ outbox, approval }` to `initiate(row, evidence)` exactly once while still holding the locks. Reading on another connection or reusing a cached approval breaks the contract.
3. The synchronous callback checks the revision, lease, proof, source, job, receipt, sending state, attempt, current selection, bytes and time. A true result means the fake started. It must record the call synchronously before returning a promise. Never defer the start to a timer, perform independent retries or call the mock elsewhere. A false result gives no permission to start.
4. Commit and resolve the gate without waiting for delivery. Propagate transaction errors. The dispatcher waits for the mock response separately. An uncertain gate outcome becomes Unknown even if the mock promises acceptance. A normal refusal before initiation holds a still-current ticket. A stale worker cannot overwrite a newer decision.

The local harness holds a SQLite write reservation and reads synthetic in-memory approval synchronously. It changes permission or generation immediately after the second sending update, and separately records Unknown in that gap. Each prevents initiation. These deterministic interleavings do not demonstrate PostgreSQL locking.

## Join the winning receipt

The optional hook in [withNotice](../../apps/bridge/src/notices.ts) runs after the job and decision inserts on the same client. The local test exercises this hook, the actual enqueue function and the SQL ticket insert. It scripts the policy and job tables and uses SQLite for the ticket only. An uncommitted ticket is invisible from another connection. Rollback leaves no ticket. A committed job reaches the injected mock once.

The intended host composition for the operation interface at `aee5ee20` and registry interface at `90549fb4` is

```ts
const admit = registry.noticeAdmission(
  (store, context) => withNotice(store, { ...context, reserve: reserveMockIn }),
  render,
)
```

Supply this as the operation’s winning receipt callback only in a combined test. The registry must lock the same scope and generation as the notice policy. A ticket insert failure propagates to the outer transaction. At dispatch, require a successful `registry.recheckIn(client, event, enabled, decision)` before returning evidence from the same locked host review. Include the original job bytes and receipt from the operation store, never a new address supplied by the worker. This branch has no running composition of those parallel revisions. A combined PostgreSQL check must still exercise the join, revocation and rollback under concurrent sessions. Leave the hook absent outside that exercise.

## Reconcile an interrupted worker

The original receipt records admission. Its queued marker and the waiting job supply evidence for the dispatcher. Neither authorises a second worker to send. Use the existing ticket for the same stage, database, epoch and job as the sole source of dispatch status. Never copy its state back into a suppression decision. If records disagree or a queued ticket is missing, stop for investigation. An absent ticket confers no permission to create one.

After a lost write acknowledgement or a stale revision, discard the local result. Read the committed ticket on a fresh connection before deciding what to do. The local test interrupts the statement callback on either side of a commit and reopens the file. It does not kill a process or test database failover.

| Last durable state | Reconciliation |
| --- | --- |
| Claimed before any send reservation | Wait for the original lease to expire. A new claim must win a revision check and repeat all authority checks. |
| Sending, even if the mock returned acceptance locally | Wait while the lease is valid. At expiry record Unknown. Never reclaim a send reservation. |
| Accepted with the database reply lost | Keep Accepted. Do not send again or infer delivery. |
| Unknown | No more handoffs, retries or status changes by the worker. Preserve late evidence for a separate owner review. An already handed-off request may still complete. |

Order initiation against revocation and transitions to Unknown. Whichever commits first blocks a later start. Revocation cannot retract a request already initiated. Exclude these jobs from the generic job runner at the source. A waiting row in that table is never a second dispatch lease.

## Failures and replay

- A claim lasts 30 seconds. A revision comparison on every change prevents an expired worker from advancing a newer claim. An expired claim before reservation can be reclaimed. An expired sending reservation becomes **Unknown**. A late acknowledgement cannot reopen it. After the last authority read, the worker compares the persisted revision, state, scope and proof again, retaining the original lease and attempt count. A worker paused during that read cannot proceed past a committed Unknown. The clock is checked again on return, including when a lookup fails.
- A changed approval, package, route or payload leaves the job held. Reconnecting does not wake it. Resolve uncertain sends manually. Acceptance alone provides no proof of delivery.
- Only an explicit short rate refusal can schedule the same immutable job again. Wait 1–300 seconds from receipt of the refusal, with at most three attempts. The mock uses a conservative 24 hours from original admission. Expiry, an observed backward clock, timeout or ambiguous provider response leaves the job Unknown.
- Use a trusted increasing clock. The worker remembers the greatest time it has read during a dispatch, starting at the stored update time. A failed or backward reading during the handoff stays uncertain even if the next reading recovers. Multiple machines, reboot detection and real fencing require stronger coordination than the local exercise. A restored ledger must stay closed. Never reconstruct tickets from a scan of saved enquiries.

The dispatcher owns only its own table. Do not run another worker for the same external effect. The host must still provide authenticated and transactionally consistent authority, an isolated adapter, a transactionally protected implementation of the handoff gate, revocation, retention and audited recovery. The injected mock is the only implementation exercised here.
