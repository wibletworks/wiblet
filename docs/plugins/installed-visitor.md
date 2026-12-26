# Private Test visitor handoff

This module is for the Test stage only. It is not enabled on startup. The earlier Visitor17 run at `ada0311a` used Forms 1.1.0 with a constructed action and temporary views. Its database result does not cover the new module.

## Build and delivery

The signed SDK exchange installs [Forms 1.1.1](../../plugins/forms-1.1.1/plugin.json) OFF. In the authenticated Keeper, read the original spent acquisition using the SDK repository’s locked read. Pass its signed envelopes, pinned pairing and independent management and Test captures from the private stores to [visitorBuild](../../apps/bridge/src/installed-visitor.ts). Never take a key, approval or filesystem path from a visitor.

The resolver verifies both signatures, exact nonce, epoch, owner, signed bytes and full retained package identities. Use the returned release HTML and snapshot together. The project supplies its reviewed declarations, compiler and drawing digest. Preserve the generated same-origin form addresses in the page. The example build digest is `5d081d41e474641b587d91b055ffd97e32db48d7f1183b87fb68cb2d5b1789fb`. No example source is executed. A static page must never embed one shared submission key. The ordinary Pages retry path retains the individual attempt key.

## Test approval and first receipt

1. In the [installed host](../../apps/server/src/forms-stage.ts), record the confirmed SDK delivery with `record` and `install-off`. Keeper must have the exact paired stage and both retained copies. A file on disk never starts intake.
2. Get independent current owner approval for `open-submissions`. Pass the switch decision, compiled digest, exchange nonce, policy, expiry and candidate to `intake`. The [stage transaction](../../internal/plugin/stage-host.mts) checks the stored receipt, signed release and active policy. This grants bounded intake only. The selected guide and reader stamp do not change. Use `close-submissions` to stop that generation independently.
3. The optional `runLive` Test binding accepts the normal Pages submission on the private visitor socket. A dedicated restricted connection handles winning attempts. The [writer](../../apps/bridge/src/plugin-operations.ts) checks the role, approval, form, duplicate comparison and current grant, then [stores one reference](forms-receipt-storage.md) and an OFF provider decision in that transaction. The operation journal trigger creates the pending receipt. Any failure rolls back. The visitor sees no grant or internal reference.
4. Only after a genuine committed visitor submission may a separate approved switch select this release. The reader checks `form_receipts.pending`, the provider receipt, original journal, reference and physical row for that exact Test generation. A delivery, intake decision or submission alone never selects the package.

## Operator prerequisites

Leave this configuration absent on ordinary installations until the SDK repository, dedicated role provisioning, pairing, signed release supervisor and rendered Pages integration have been verified together. No new service starts by default. No provider dispatch or Production changes are enabled.

For an allocated disposable Test only, Keeper needs the approved plugin layout, Live, jobs, SDK OFF, operation and package history schemas. Apply the provider stage and journal before the Forms receipt migration. Apply [the intake migration](../../apps/bridge/src/installed-visitor.sql) in a transaction. Security-definer triggers must belong to dedicated non-login owners with narrowly scoped grants. Only the restricted writer may execute the admission check. Give no visitor direct access to the queue or physical tables. These migrations have not been verified against a running database together.

## Checks

Run `node --test apps/bridge/test/installed-visitor.test.mjs`. This uses temporary signing identities, actual package bytes, the release compiler and ordinary visits logic with scripted storage. Independent guarded PostgreSQL and rendered Pages checks remain required. Verify both form addresses, no provider jobs, a single committed enquiry and pending receipt per key, retries, withdrawal, failed inserts, missing journal rollback and independent readback before leases. Keep Production unchanged.

## Reopen a paired Test installation

For a disposable Test installation, use a fresh owner approval for Forms 1.1.1. Keep the management store and Test store in separate private directories. An older Forms archive in the Test store blocks this install. Preserve that archive and its receipts. There is no in-place upgrade or automatic rollback here.

The [private Live listener](../../apps/bridge/src/live.ts) accepts an optional paired owner on Test alone, separately from the visitor listener. Use the signed owner decision, reservation, delivery and confirmation in that order. A missing reply requires reconciliation. Do not retry by copying files into the store. Stop the installation listener before starting the visitor phase. Use a current authenticated owner connection for each phase.

The [stage adapter](../../apps/bridge/src/installed-stage.ts) takes the stage folder, management store, authenticated StageOwner and independently retained receipt. Call `installedStage` after confirmation. It reopens the SDK exchange, waits for the read transaction to finish, checks both copies and binds the current Test pairing. The signed exchange proves delivery only.

- Pass the returned `store`, `scope`, and `host: stage.supervise(keeper)` with the trusted selection reader to `installedTestForms`. Keeper supplies the verified signed release plan, current authorization, connection and compiled form checks. The intake decision must match the original nonce, receipt, candidate, policy and release bundle. Closure and withdrawal still require their own authority.
- For a separately approved visitor binding, supply `hold: stage.visitor(binding, project)` alongside the restricted connection and operation authorizer to `testIntake` through Live. The adapter reopens both copies, compiles the exact exchange and locks the installation and intake on the caller's transaction. Loss of pairing or expiration of the acquisition review stops new admissions. Call `stage.close()` when the supervisor stops.
- Provision the SDK stage scripts under Keeper in order after Live and the job binding. Use `postgres-off.sql`, `intent-stage.sql`, `paired-stage.sql`, `stage-exchange.sql`, `receiver-claim.sql` and `dispatch-owner.sql` in [the SDK](../../tools/plugin-sdk), then [the independent decision writer](../../apps/bridge/src/off-owner.sql). Keep the acquisition writer and decision login separate. After the intake migration, apply [the installation lock](../../apps/bridge/src/installed-stage.sql) in a transaction. Its dedicated non-login definer needs row locking rights on the joined relations. Only the restricted operation writer should receive execution of both admission functions. No direct table access is required for that writer.

The [focused tests](../../apps/bridge/test/installed-stage.test.mjs) use real local package files and signatures with scripted database responses. The joined PostgreSQL migrations, restricted logins, conflicting withdrawal, Pages submission and resulting reader switch still need an allocated Test run. This adapter does not start an ordinary launcher, activate Production or send mail.
