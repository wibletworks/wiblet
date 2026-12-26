# Try a Forms notice with Resend offline

## For site owners

The Test exercise uses invented receipts and mailboxes. **No message leaves the computer.** It needs no Resend account, real address or key. There is no mounted email settings screen. Continue to check your saved enquiries directly.

In this exercise the owner configures a preset, selects the registered email provider and separately approves one form and its office mailbox. Delivery stays off. An earlier receipt remains silent. Withdrawing the choice holds queued work. Selecting again leaves that work held and requires fresh form approval for future notices.

An accepted simulation means the recorder returned a success response. It gives no evidence of delivery. Unknown means the outcome is uncertain. Never replay such a notice automatically. A failure affects the alert alone.

## For developers and agents

From the repository root with workspace dependencies installed and Node 24, run

```sh
node --test tools/resend-check/trial.test.mjs
```

Expect two passing tests. The fixture validates the reviewed Forms 1.1.1 package and compiled enquiry definition and checks the Resend package digest before loading its trusted adapter. It exercises [owner operations](resend-settings.md) through `providerOperation` and `stageProvider` with an in-memory policy client. The host supplies synthetic owner authority and retained packages. The registry projects enabled registrations from their declarations. Installation and enablement are assumed. A management lock has no send grant. The fixture supplies a separate synthetic grant and checks the exact form, route and generation in the notification queue.

`formNotifications` admits a receipt through the generic `email.transactional` decision. Only the recorder integration resolves the pinned adapter, calls `prepare` once and maps `classify` results into queue outcomes. Six in-memory attempts cover five distinct job keys. A 429 delays the second attempt by seven seconds with the same frozen request. Concurrent dispatch, duplicate admission, a changed reference, expiry, timeout, 503, 403 and an idempotency conflict are checked. No transport opens the prepared URL. The receipt and attempt history disappear on exit.

## Placement worker and owner route

The second test calls the installed placement worker implementation with a scripted store, receipt and authority. Supply the trusted host with `resendTestCapture(site, generation, route, replies).capture` from `internal/plugin/resend-test-capture.mts` as the `capture` input to `installedFormNotice`. This closed synchronous adapter binds the reviewed Resend pin and fixed synthetic mailboxes. Only the exact example recorder still accepts an ID alone. Missing or mismatched providers hold. The store must commit the sending intent independently before returning. The worker repeats the registry, authority, immutable receipt, expiry and lease checks before invoking the adapter. Only acceptance can request confirmation. The capture list counts attempts, including refusals.

An ambiguous response or missing confirmation leaves Unknown or a sending lease for the reaper to mark Unknown. Even a definite refusal currently maps to the conservative Unknown journal state unless a rate refusal can be scheduled. Never automatically replay Unknown. An owner must reconcile the external outcome separately. The fixture simulates a lost confirmation and expiry. It does not restart a database.

The optional host operation `deferRate(source, sending, due)` must atomically compare the exact sending row and revision with its journal and persist the next waiting revision and due time. Require a definitive rate refusal, fewer than three attempts, current approval and generation, the same immutable request, a trusted nondecreasing clock and a due time within 24 hours of original admission. Reject a changed or restored binding. The worker bounds the delay to 1–300 seconds. Only the scripted store exercises this transition. Current PostgreSQL journal rules forbid sending to waiting. Leave this port absent until the central journal owner implements and verifies that transition. No second job or recorder should be attached.

Run `node --test apps/server/test/provider-settings-route.test.ts` for the owner route. The test uses a scripted session database. Ordinary startup leaves the route off. When the supervisor supplies `notices`, the [private Test runtime](test-notice-handoff.md) mounts the [settings adapter](../../apps/server/src/provider-settings-route.ts) for same-origin POST requests under `/api/plugins/email/` with a strict owner session. The router caps JSON at 192 bytes and rejects bearer authorization. Reject ambiguous headers at ingress and enforce transport timeouts. There is no settings screen.

## Remaining integration work

The supervised Test host connects Forms receipts to the journal and uses synthetic Resend capture. Verify that each sending or confirmation admission commits in the same transaction as its journal update. Verify withdrawal races, rollback, restart and clock rollback against the actual stage database. These service-free tests do not prove PostgreSQL durability, browser operation or delivery.
