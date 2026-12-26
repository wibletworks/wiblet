# Private Test repository for Forms 1.1.1

This source is a supervisor entry point for a **fresh local Test repository**.
It does not enable an installation. The earlier Visitor17 run used 1.1.0.
Its results do not establish 1.1.1 delivery or PostgreSQL permissions here.

1. Package the Bridge source and SQL together and preserve the relative
   `tools/plugin-sdk` module and SQL paths. The management database owner
   applies `management.sql`, `intent-management.sql` and `owner-delivery.sql`
   once, in order, after identity, installation, drafts and release migrations.
   Keep those logins separate from Keeper.
2. Under a current pairing and owner lease, supply an independently trusted
   Ed25519 owner public key, signature over `testPlanMessage(plan)`, loss
   signal and current check. Match the physical management, Test and production
   IDs against independent supervisor inventory. No production connection is
   passed. Check the owner, policy, epoch, database, keys and exact review
   through commit. Loss must abort the signal. Never use a request as authority.
3. After ordinary Keeper setup, call `provisionTestOff` on the private PG17
   Test socket. Keeper's vault must enable each new login with distinct SCRAM
   credentials in that transaction. Retain those credentials only in the
   vault. The restricted connection factory opens the named role directly
   with a fixed pg_catalog search path. The existing SDK and installed-stage
   SQL share the Keeper-owned `job_trial.binding` relation. Only this binding
   is created, with no job fixture. Never overwrite a prior pairing. Reconcile
   any uncertain commit before continuing.
4. Supply the authenticated session transaction, captured local package,
   ordinary project validators and restricted login factory to
   `testOffRepository`. Call `prepare()`, obtain the separate authorized
   signature over the returned message and call `record(signature)` once.
   This returns a private StageOwner for the signed OFF dispatcher. Retain
   the original snapshot and ticket under supervisor custody. No raw
   credentials or signing keys go to the dispatcher.
5. Complete owner decision, reserved delivery and confirmation before
   `installedStage` reopens the two stores and checks the receipt. The
   installation still needs the restricted visitor writer, intake approval
   and ordinary listener. No activation, provider or service grant follows
   from repository setup. On restart reconcile the original exchange instead
   of creating another ticket.

The focused tests use synthetic signatures and scripted SQL. Real vault,
pairing lease, role enforcement and installed delivery still require an
isolated integration run.
