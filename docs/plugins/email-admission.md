# Save a notification decision with an enquiry

[Owner guide](resend.md) · [Shared service design](../architecture/14-services.md) · [Provider API](resend-api.md)

This offline exercise joins the generic provider registry, two validated packages and the Forms availability examples. It writes to disposable files, closes and reopens them and checks what survived. It sends nothing. Wiblet still needs an installed consumer, reviewed host permissions and a stage worker before it can use this path.

## Try the combined check

From a trusted checkout with Node 24 on PATH, Python 3 and Git supporting `--no-lazy-fetch`, run

```sh
python3 tools/email-check/run.py
```

The [runner](../../tools/email-check/run.py) reads exact local Git objects for the generic validator at `1db2afb`, registry at `95bbf0e` and Forms at `f9c17ef`. It copies this checkout’s Resend folder and [test driver](../../tools/email-check/check.mjs) into a temporary directory. The expected Resend 0.2.1 package digest is listed in the provider guide. A missing commit or different digest stops the exercise. Use a local clone containing those commits and the reviewed bytes. Never substitute an unreviewed digest. No package manager, running service or actual account is needed. Temporary files disappear when the runner exits normally.

All six tests passed with Node 24.22.1 and Git 2.54.0. The seven ordered Forms cases leave four synthetic receipts, two off decisions, one unavailable decision and just one queued payload. A missing office and a malformed address are exercised separately. Repairing the mailbox leaves the old event unavailable and permits a fresh one. The other tests cover missing or ambiguous selection, revocation, a changed package, mismatched stages, a forged destination, absent history, rollback and duplicate attempts after a lost answer.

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

## Before connecting to a stage

In PostgreSQL, put the original decision and any job enqueue in the same transaction as the accepted enquiry. Use the winning insert in [the visit flow](../../apps/bridge/src/visits.ts) and the [operation transaction](../../apps/bridge/src/acts.ts). Receipt reads must never create work. Keep no-send evidence through the replay horizon even after answers expire. Protect payloads at rest, enforce retention and restrict immutable records to the proper stage.

The job-store exercise at `6d9e5cb` still needs a shared transaction, guarded enqueue, journal coverage and proof of fencing. It was not invoked here. Test actual PostgreSQL isolation with concurrent writers, process failure, restore and clock rollback before activation. Neither the synthetic status nor a registry selection grants network access. Agents can run the offline example but cannot choose a provider, grant a right, inspect submissions or initiate a send.
