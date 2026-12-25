# Rehearse a transactional email provider

[Owner guide](resend.md) · [Shared services](../architecture/14-services.md) · [Source](../../plugins/resend/adapter.ts) · [Checks](../../plugins/resend/adapter.test.ts)

**Offline 0.1.0.** The [provider declaration](../../plugins/resend/provider.json) records a proposed subset of `email.transactional` major 1. It is a repository fixture with repository-relative guide paths. It deliberately lacks an installable `plugin.json` until the [plugin contract](../architecture/02a-plugin-system.md) supports providers. No SDK, loader, live grant, HTTP client, public send operation, CLI or MCP action is added.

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

Expect `accepted`, then `denied`. Eight tests passed on Node 24.22.1, including concurrent, changed, delayed and uncertain attempts. The process holds all state. Exiting discards it. No installation or cleanup is needed. Agents may run this synthetic exercise only. They cannot set credentials, inspect live mail, approve routing or trigger sends.

## Provider boundary

- `prepare(stage, job, binding, input)` returns a frozen request or `undefined`. Only `input` represents untrusted parsed JSON. The host supplies a globally unique opaque lowercase UUID per intent, the current stage, authenticated consumer, positive binding generation, owner addresses and explicit approval for that stage. These are simulated assertions, never proof of permission. Mailboxes use a conservative ASCII subset with no display names. Fixed copy and address limits keep the body under 1 KiB.
- [Send Email](https://resend.com/docs/api-reference/emails/send-email) uses only `POST https://api.resend.com/emails`. The future [secret gate](../architecture/07b-secrets.md) must independently check the exact method, destination, stage, provider, generation, approved payload and headers. It alone inserts the bearer value for `mail.key`, refuses redirects, limits time and response bytes and blocks echoes. No response body, error message, address, request body or credentials in logs. The rehearsal never resolves a key.
- `classify({status, body, retryAfter})` takes parsed JSON and the optional raw Retry-After seconds string. A 200 with only a UUID id means accepted. Delivery needs independent evidence. [Error types](https://resend.com/docs/api-reference/errors) drive the following decisions.

| Response | Rehearsal decision |
| --- | --- |
| 409 invalid_idempotent_request | Conflict. Stop and compare the pinned payload. |
| Concurrent or other 409, 408, timeout, transport exception, 5xx, redirect or unexpected success | Unknown. A previous attempt may have reached Resend. Reconcile manually even if a later retry would be allowed by the provider. |
| 429 rate_limit_exceeded | Wait 1–300 seconds from receipt using [Retry-After](https://resend.com/docs/api-reference/rate-limit), five if absent. Hold malformed or longer delays without shortening them. |
| Other 429 | Hold for review. Distinguish daily or monthly email quota from a short rate limit. |
| Other 4xx | Failed. Check input, identity and permissions. |

`rehearsal(stage, fake, clock)` returns `attempt(job, binding, input)` for one site and stage. The clock supplies integer milliseconds. No timer runs. Only a short rate limit yields `{retryAt}` for the caller to schedule. Recheck permission on every attempt. Reuse identical bytes and the [Idempotency-Key](https://resend.com/docs/dashboard/emails/idempotency-keys) `wiblet/<stage>/<job>` (below 256 characters). Stop at three attempts or before 24 hours from the first attempt, whichever comes first. Expiry while waiting becomes Unknown. A changed generation or body conflicts. In-flight duplicates return pending and completed duplicates return the saved decision.

## Before integration

Keep the fixture out of application processes. Translate the declaration into the reviewed registry format and package its guides. Use the isolated engine for any plugin code. Bind one provider per site and stage. Enforce suppression, rate and purpose limits, no drafts without exact human approval, local capture defaults and immediate revocation. A key change or provider switch must advance the generation. Never fall back to another provider.

Replace the in-memory map with the [stage worker and durable jobs](../architecture/07a-bridge-runtime.md). Atomically record an authorised intent with the business event, deduplicated by site, stage, event, purpose and recipient identity. Protect the exact payload at rest, enforce retention, persist the first attempt and reservation before dispatch and fence concurrent workers. Keep only safe status and protected reconciliation evidence. On a lost acknowledgement, restore, rollback or clone, hold unfinished work for a person. Disabling must halt dispatch without deleting entries.

Require independent review and recovery, stage isolation, secret and permission tests before activation. Each stage needs its own deployable Bridge, database, worker, network, storage, runtime keys and release lifetime. A shared machine still shares hardware failure risk. No static release or ordinary plugin update needs an image rebuild for this fixture. No real provider, persistence, gate, installed plugin or G3 workflow was exercised.
