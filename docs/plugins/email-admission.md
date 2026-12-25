# Save a notification decision with an enquiry

[Owner guide](resend.md) · [Shared service design](../architecture/14-services.md) · [Provider API](resend-api.md)

This offline exercise joins the generic provider registry, two validated packages and the Forms availability examples. It writes to disposable files, closes and reopens them and checks what survived. It sends nothing. Wiblet still needs an installed consumer, reviewed host permissions and a stage worker before it can use this path.

## Try the SQLite check

From a trusted checkout with Node 24 on PATH, Python 3 and the Forms and Resend packages in this checkout, run

```sh
python3 tools/email-check/run.py
```

The [runner](../../tools/email-check/run.py) creates a temporary directory for SQLite and removes it on exit. The [driver](../../tools/email-check/check.mjs) and [shared fixtures](../../tools/email-check/fixtures.mjs) now use the local validator, registry, Forms and Resend in this checkout. No other branch or Git history is needed. The fixture checks the reviewed Resend 0.2.1 digest before importing its synthetic adapter. Stop on a mismatch and review changed bytes rather than replacing the digest. No package manager, running service or actual account is needed.

All six tests passed with Node 24.22.1. The seven ordered Forms cases leave four synthetic receipts, two off decisions, one unavailable decision and just one queued payload. A missing office and a malformed address are exercised separately. Repairing the mailbox leaves the old event unavailable and permits a fresh one. The other tests cover missing or ambiguous selection, revocation, a changed package, mismatched stages, a forged destination, absent history, rollback and duplicate attempts after a lost answer.

## What the example joins

Forms 1.0.4 contains a notice example but has **no declared consumer role**. The test checks the original bytes first. For the positive path it constructs a distinct 1.1.0 candidate only in memory and validates it against the earlier pins. It adds the following declarations to a copy of the Forms manifest. This does not install, change or release Forms.

```json
{
  "settings": {"office": {"type": "email", "required": true}},
  "uses": [{"service": "email.transactional", "major": 1, "purpose": "submission.notice", "recipient": "office", "template": "submission.notice.v1"}]
}
```

The host takes the provider role from the validated manifest. It selects one exact package for the stage and grants the consumer only the declared purpose. The synthetic driver represents these trusted decisions in memory. The notice carries no recipient address, provider ID, URL, secret, submission values or destination override. The host test driver alone selects the adapter after checking the pin. It uses the provider’s immutable request builder with invented addresses. It never invokes a transport.

## Transaction contract

The [admission exercise](../../tools/email-check/admission.mjs) takes a host transaction exposing `one(sql, ...values)`, a trusted event and policy snapshot, the parsed notice and a pure renderer. No plugin or visitor may call it. The current profile has one allowed purpose and one recipient reference per event. A different recipient must never turn a replay into another job.

1. Authenticate the caller and validate the five notice fields before reserving an ID. Bind the database to the trusted site and stage. Only the host may assert a fresh event. Supply a unique job UUID and keep the original consumer pin through retries.
2. Only a winning event insert allows a new registry decision. A duplicate loads the original decision. Missing history or conflicting identity stops the operation. Replays never render a new message.
3. Persist off or unavailable even if there is no provider. Missing addresses yield unavailable. A queued row pins the job, consumer and provider, binding generation, template and exact synthetic request bytes. Roll back both inserts on error. Acknowledge only after commit. A queued row alone cannot authorise delivery.
4. Before any future dispatch recheck the registry against the independently loaded event and approved generation. Hold changed bindings, expired policy, uncertain clocks or lost leases. Never substitute another provider. Restore unfinished work under a hold and require independent evidence that earlier workers have stopped.

[Trial tables](../../tools/email-check/trial.sql) use Node’s file-backed SQLite only in this check. The entry is a synthetic ID representing a saved enquiry. The database contains no visitor answers. The example assumes trusted host inputs and does not secure the files against an administrator.

## Try PostgreSQL with the Forms examples

Use a synthetic checkout, Node 24, pnpm 12.30.1, a trusted local Docker Unix socket and an already loaded Debian `postgres:17.11` image with Perl. With the workspace dependencies present, run from the repository root

```sh
node --test apps/bridge/test/notice.check.mjs
```

For an offline checkout with the packages already cached, `pnpm install --offline --frozen-lockfile --ignore-scripts` prepares the dependencies. The [PostgreSQL check](../../apps/bridge/test/notice.check.mjs) starts one uniquely named disposable container using `--pull=never --network=none`, no bind mounts or published ports and no PostgreSQL TCP listener. The local pg client talks over Docker exec to a Unix socket inside that container. No provider call is possible through the example. It stops the exact container ID on completion. Docker removes that container and its anonymous storage. If interrupted, verify the specific `notice-check-<uuid>` from that run before stopping only that ID. Never point this test at a running stage.

The test passed on PostgreSQL 17.11 and Node 24.22.1. It ran the same seven Forms cases through [visits](../../apps/bridge/src/visits.ts) with a synthetic enquiry operation and a new connection pool after each case. Four receipts produced one waiting job. In an additional race, six clients reached the insert together and twelve attempts returned one receipt. There was one new job. Changing the answers under that key did not replace the entry. An error before commit rolled back the receipt, enquiry, decision and job. Losing the reply after commit and retrying with alerts disabled kept the original queued decision.

A missing mailbox, failed preparation or obsolete generation left a stored enquiry without a job. The check rejected wrong site, stage, database, pairing epoch, policy rollback and attempts to change or erase decisions. Deleting the synthetic enquiries succeeded. PostgreSQL refused to delete the original attempt referenced by an alert decision. Replaying that form key still returned its first receipt without creating work. No job entered sending. This demonstrates reconnects, not process or hardware recovery.

### Host contract

The [trial schema](../../apps/bridge/recovery/notices.sql) follows the live schema and [job tables](../../apps/bridge/recovery/jobs.sql) only inside the exercise. Provision one site and rising policy generation per isolated stage. External notices default off. The test injects trusted synthetic grants for the selected cases.

The host wraps an eligible [operation](../../apps/bridge/src/acts.ts) with [withNotice](../../apps/bridge/src/notices.ts). Supply a reviewed consumer pin, matching registry, site, stage, database name, epoch and synchronous side-effect-free preparation function. Never expose this to a visitor, agent or package. Only the winning insert runs the operation. It locks the policy and stage identity, stores the enquiry and resolves the fixed notice. Off and unavailable markers contain only the original receipt and status. A queued marker points to one new immutable [job request](../../apps/bridge/recovery/job-store.md) in that transaction. A receipt read cannot create a marker. Each decision references the original attempt. Without the form key to receipt mapping, a repeated key could receive a fresh receipt and bypass a previous suppression. The trial blocks deletion of referenced attempts and has no expiry operation. The answers can be removed independently. Restore the attempts and decisions together and keep the queue closed on missing or mismatched history. Before activation, design a bounded retention policy and coordinated expiry only after replay is impossible.

### Before connecting to a stage

The disposable database uses a trusted test login. The Forms operation and permission snapshots are synthetic. No Keeper migration, installed consumer, public grant, worker, delivery or capture inbox is active. Before activation, verify the installation and isolated runtime, authenticated consumer and policy updates, spam eligibility, privileges, encryption at rest, retention, journal and restore coverage, clock rollback, fencing and the exact stage secret gate. Preserve separate stage databases, workers, networks, keys and storage. Never run against real data to demonstrate readiness.
