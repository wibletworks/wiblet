# Rehearse a transactional email provider

[Owner guide](resend.md) · [Shared services](../architecture/14-services.md) · [Source](../../plugins/resend/adapter.ts) · [Checks](../../plugins/resend/adapter.test.ts)

**Offline 0.2.1.** The [contract 1 manifest](../../plugins/resend/plugin.json) registers an offer for inspection. The [offline profile](../../plugins/resend/provider.json) pins additional test expectations. It grants nothing. The package contains local owner and developer guides. No SDK, loader, live grant, HTTP client, public send operation, CLI or MCP action is added.

## Package inspection and migration

Inspect the whole `plugins/resend` folder. Contract 1 identifiers cannot contain dots. Version 0.2.0 replaces the 0.1.0 rehearsal name `mail.key` with `mail-key`. Never alias or copy the old credential. Require a fresh stage binding, exact package pin, sender review and separate owner approval. Existing attempts keep their original pin. Hold them if the old binding is unavailable. To withdraw, disable selection and revoke the grant before considering another reviewed pin.

In a temporary local clone at `1db2afb` with Forms from `f9c17ef` and this package, `validatePlugins([formsFiles, resendFiles], [])` returned two pins. Each argument is a map of every regular file’s relative path to its unmodified bytes under a stationary trusted folder. Resend 0.2.1 had SHA-256 package digest `b2803e98102bab67da1b39cb02667e954ab34c27e5497b64d2d664662f510ff8`. All 27 checks passed with `node --test internal/plugin/validate.test.mts apps/server/test/plugin-package.test.ts plugins/resend/adapter.test.ts` in that combined tree.

The [folder inspector](../../apps/server/src/plugin-package.ts) now validates the service declarations on its captured inventory. The [off-only store](offline-store.md) accepts Resend 0.2.1. Its earlier rejection of `settings` is resolved. Run `node --test apps/server/test/plugin-package.test.ts` with Node 24 from the repository root. All seven tests passed, including the pinned package installation and reopening, malformed declarations and a direct provider dependency refusal. An off record cannot be used to send. Contract 1 can express a required bearer reference and exact POST destination. It cannot enforce a domain-limited sending grant, stage isolation or redirect refusal. These remain mandatory at the host gate. The offline profile, tests and adapter are inert files for the generic validator. Never import them into a live host.

## Registration and selection

The declaration offers provider ID `resend` from publisher `wiblet-works`, package version `0.2.1`, for `email.transactional` major 1 and purpose `submission.notice`. Registering that offer never selects it. The host must resolve one explicitly approved provider ID, version, digest and binding generation per site, stage and capability. A missing, incompatible or suspended selection gives no external route. Never pick the last registered provider or switch pending work to a replacement.

The [combined SQL check](email-admission.md) exercises the separate generic registry at `95bbf0e` alongside this adapter. The host supplies `approvedStage` to this adapter only after resolving this exact selection and checking current grants. The consumer sees only the capability and a recipient reference. It never imports a provider or supplies a key name, API address or binding. Keep the optional dependency and five-field notice below in sync with the Forms fixture at `f9c17ef`.

## Site and consumer example

A site author keeps the normal Forms submission. Never call the adapter from page code. A plugin author can declare the optional dependency from chapter 14 and propose the following **data** after a stored, eligible enquiry. The host must bind it to an authenticated consumer and a single accepted event. No visitor fields cross this boundary.

```json
{"plugin":"forms","uses":"email.transactional","major":1,"purpose":"submission.notice","requiredFor":"notify"}
```

```json
{"uses":"email.transactional","major":1,"purpose":"submission.notice","recipient":"office","template":"submission.notice.v1"}
```

Only those five properties and values are accepted. No free text, addresses, headers, batches, HTML, attachments, marketing or webhook actions. Other purposes require their own reviewed templates and grants. Other majors need a new binding and compatibility review. Forms needs no provider import or key. An unavailable notification must leave the stored entry intact.

## Run the host example

From the repository root on Node 24, using only synthetic data and an injected fake response, run

```sh
node --input-type=module <<'JS'
import { rehearsal } from './plugins/resend/adapter.ts'
const notice = { uses: 'email.transactional', major: 1, purpose: 'submission.notice',
  recipient: 'office', template: 'submission.notice.v1' }
const owner = { stage: 'test', approvedStage: 'test', consumer: 'forms', generation: 1,
  sender: 'mail@example.invalid', office: 'desk@example.invalid' }
const job = '12345678-1111-4444-8888-123456789abc'
const attempt = rehearsal('test', async () => ({ status: 200, body: { id: job } }), () => 0)
console.log(await attempt(job, owner, notice))
console.log(await attempt(job, owner, { ...notice, recipient: 'visitor' }))
JS
node --test plugins/resend/adapter.test.ts
```

Expect `accepted`, then `denied`. Eleven tests passed on Node 24.22.1, including concurrent, changed, delayed and uncertain attempts. The process holds all state. Exiting discards it. No installation or cleanup is needed. Agents may run this synthetic exercise only. They cannot set credentials, inspect live mail, approve routing or trigger sends.

## Event admission before dispatch

Call the rehearsal first at event time, including when mail is Off. An authenticated, eligible Forms event carries the same host-issued job UUID on every replay. Supply the stage, positive policy generation and authenticated consumer even when no addresses exist. Missing `approvedStage` on that first valid call records `suppressed`. Local capture and an approved service with a missing or invalid sender or office have the same external outcome. The latter is unavailable until repaired. A repaired address applies only to new events. Repeating that job with a later approval or different mailbox still yields `suppressed` and makes zero transport calls. A fresh event gets its own ID. An invalid caller, mismatched stage or malformed notice returns `denied` without reserving a key. Suspending an already admitted retry denies dispatch while preserving its existing record.

The in-memory map models only the decisions. The host must record either a permanent no-send marker for that event or an authorised intent in the same transaction as the entry. Keep the marker free of addresses and answers, unique per stage and event, through the entire replay horizon. Never turn a missing historical decision into new work. Development and Test default to a stage-private local capture marked **Not sent**, with access and retention checks and no external job. Production defaults to Off. The adapter does not store a captured message or provide a capture inbox.

## Provider boundary

- `prepare(stage, job, binding, input)` returns a frozen request or `undefined`. Only `input` represents untrusted parsed JSON. The host supplies a globally unique opaque lowercase UUID per intent, the current stage, authenticated consumer, positive binding generation, owner addresses and explicit approval for that stage. These are simulated assertions, never proof of permission. Mailboxes use a conservative ASCII subset with no display names. Fixed copy and address limits keep the body under 1 KiB.
- [Send Email](https://resend.com/docs/api-reference/emails/send-email) uses only `POST https://api.resend.com/emails`. The future [secret gate](../architecture/07b-secrets.md) must independently check the exact method, destination, stage, provider, generation, approved payload and headers. It alone inserts the bearer value for `mail-key`, refuses redirects, limits time and response bytes and blocks echoes. No response body, error message, address, request body or credentials in logs. The rehearsal never resolves a key.
- `classify({status, body, retryAfter})` takes parsed JSON and the optional raw Retry-After seconds string. A 200 with only a UUID id means accepted. Delivery needs independent evidence. [Error types](https://resend.com/docs/api-reference/errors) drive the following decisions.

| Response | Rehearsal decision |
| --- | --- |
| 409 invalid_idempotent_request | Conflict. Stop and compare the pinned payload. |
| Concurrent or other 409, 408, timeout, transport exception, 5xx, redirect or unexpected success | Unknown. A previous attempt may have reached Resend. Reconcile manually even if a later retry would be allowed by the provider. |
| 429 rate_limit_exceeded | Wait 1–300 seconds from receipt using [Retry-After](https://resend.com/docs/api-reference/rate-limit), five if absent. Hold malformed or longer delays without shortening them. |
| Other 429 | Hold for review. Distinguish daily or monthly email quota from a short rate limit. |
| Other 4xx | Failed. Check input, identity and permissions. |

`rehearsal(stage, fake, clock)` returns `attempt(job, binding, input)` for one site and stage. The clock supplies integer milliseconds. No timer runs. Only a short rate limit yields `{retryAt}` for the caller to schedule. Recheck permission on every attempt. Reuse identical bytes and the [Idempotency-Key](https://resend.com/docs/dashboard/emails/idempotency-keys) `wiblet/<stage>/<job>` (below 256 characters). Stop at three attempts or before 24 hours from the first attempt, whichever comes first. Expiry while waiting becomes Unknown. A changed generation or body conflicts. In-flight duplicates return pending and completed duplicates return the saved decision.

## From a queued event to the mock

The [dispatcher exercise](email-dispatch.md) checks the pinned provider against a new host snapshot before every mock call. It supplies the same stable job identifier, compares the complete prepared string, and resolves only a named host operation. The shared test driver injects the provider adapter and the mock separately. A worker cannot obtain a key or choose a replacement route.

## Before integration

Keep the fixture out of application processes. Use reviewed package snapshots and explicit grants for each stage. Use the isolated engine for any plugin code. Bind one provider per site and stage. Enforce suppression, rate and purpose limits, no drafts without exact human approval, local capture defaults and immediate revocation. A key change or provider switch must advance the generation. Never fall back to another provider.

The [PostgreSQL exercise](email-admission.md#try-postgresql-with-the-forms-examples) persists the original outcome and waiting job. The adapter’s retry map still needs the [stage worker and durable jobs](../architecture/07a-bridge-runtime.md). Atomically record an authorised intent with the business event, deduplicated by site, stage, event, purpose and recipient identity. Protect the exact payload at rest, enforce retention, persist the first attempt and reservation before dispatch and fence concurrent workers. Keep only safe status and protected reconciliation evidence. On a lost acknowledgement, restore, rollback or clone, hold unfinished work for a person. Disabling must halt dispatch without deleting entries.

For the recovery prototype at `6d9e5cb`, only admitted external jobs should enter the job store. Pin the exact serialized request, schedule, stage, database identity and pairing epoch. A confirmed `recordSend` transition to sending still needs a fresh check at the gate. Fence stale workers before any recovery decision. The host must sample trusted stage time under lock and compare wall time against monotonic uptime and boot identity. A rollback, uncertain elapsed time or lost lease must hold work for reconciliation. A restarted clock cannot renew the 24-hour window. The fixture assumes a trustworthy increasing clock and cannot prove these guarantees.

Require independent review and recovery, stage isolation, secret and permission tests before activation. Each stage needs its own deployable Bridge, database, worker, network, storage, runtime keys and release lifetime. A shared machine still shares hardware failure risk. No static release or ordinary plugin update needs an image rebuild for this fixture. The PostgreSQL and off-only installation checks are separate. No real provider, live secret gate or complete G3 workflow was exercised.
