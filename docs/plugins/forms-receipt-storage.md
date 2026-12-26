# Saving Forms 1.1.1 receipts on Test

## What the receipt means

A visitor receipt confirms that the enquiry was saved. Email is optional. An off or unavailable alert does not require another submission. Turning alerts on later must leave the original decision alone. A queued alert still needs a worker and confirmation. If the outcome is uncertain, reconcile it before any further attempt. The Test recorder cannot deliver mail.

The optional private Test binding invokes this writer with notifications OFF. The normal launcher does not configure the required lease. Visitor17 at `ada0311aa` and Queue17 at `384d812f` used Forms 1.1.0 on separate paths. They establish neither activation nor durable delivery on this version.

## Interface for the visitor and SDK maintainers

Use [storeFormsReceiptIn](../../apps/bridge/src/forms-receipt.ts) in the trusted Forms action, inside the winning `visits` transaction. The host still owns validation, signed request and placement checks, form policy, lease acquisition and transaction completion. Only the transport returns a visitor response. Never expose the internal result to the visitor.

```ts
// Inside Act.run(client, attempt, taken), after validating the operation.
const saved = await storeFormsReceiptIn(client, attempt, taken, plan, lease)
// The transaction owner rechecks the holds and commits before acknowledging.
```

- Supply the checked-out restricted Test client and a trusted `lease.insertIn` that writes one row and returns its mapped reference and number under that same client. There is no direct table fallback. The attempt must already exist on this transaction. On any error roll back the entire transaction. Do not catch and commit, start another transaction or fall back to a direct insert. On a repeated key, the visitor layer checks its sealed request and returns the original receipt or conflict before invoking the writer.
- Supply the trusted operation engine's add plan for the enquiry table. Its cells must match the approved shape and the exact attempt. Question has email and message. Enquiry adds name and the dated answer in `more`. Caller-provided state, notes, row numbers, SQL identifiers and route settings are forbidden. Only the trusted trap decision can mark spam. This module neither handles nor deletes entries.
- Acquire the release, stage activation, consumer package and effective form policy under the host locks. Bind the installation, site, paired database and epoch, release ID, positive activation generation, live policy number, definition, form revision and expiry to `FormsLease`. Derive these from the verified release and current approvals. Do not derive authority from the request. The Test adapter supports the two reviewed 1.1.1 definitions only.
- Supply `reopenIn(client)` under both management and stage replacement locks. Return the actual retained byte maps. Both must match package digest `3fea2e6d39ebb402118eec70571c41c335d0af7847977817334847992f3d9a01`. An OFF inventory entry alone cannot authorize activation. Hold the current owner or creator chain and stage policy through commit. The monotonic withdrawal signal and synchronous current check must invalidate even on a revoke-and-restore. Use a trusted millisecond clock. The host must also enforce boot identity and monotonic policy age.
- Set `notification` to null when the form has no opt-in. Otherwise supply `{value,target,authorize}` for the provider team's `stageProvider`. Its independently approved generation may differ from the release, pairing epoch, policy and form revision. Its callback checks the issuer chain, current grant, retained packages, opaque route and readiness. Include no key, URL, mailbox or visitor answer. The provider stage must be provisioned even when unselected. A valid unselected policy saves with alerts off. A missing policy table, failed SQL call or mismatched activation is an integrity failure and aborts the write.
- Return values are provisional until commit. The physical number is a decimal string. The internal reference and receipt are UUIDs. The immutable `forms.received` record is the acceptance journal. Its optional job links to the existing generic queue. There is no second dispatch queue. Worker authorization still requires current form and provider pending checks.

## Assemble and check offline

Run `python3 tools/forms-receipts/check.py` with Node 24 and the three exact local Git objects below. The [assembly script](../../tools/forms-receipts/check.py) exports them to a new temporary directory, then adds the four local files for the test. It neither fetches nor installs anything.

| Input | Revision |
| --- | --- |
| Main through #194 | `04a061878e96b0dea9e10077cc5c404a5b260785` |
| Reviewed Forms 1.1.1 package and admission | `e529a069772c75c3076a32211764dbc736fc5a89` |
| Provider stage and journal | `81e7118ccde2d5117682e0065ceab97de4063038` |

The [offline checks](../../tools/forms-receipts/offline.test.mjs) exercise the visitor API, inspector, provider registry, admission and storage writer using scripted SQL responses and a simulated commit boundary. They test two shapes, replay and conflict, opt-out, rush, spam, invalid settings, changed bytes, stale generation, rollback, expiry and withdrawal. They do not execute PostgreSQL, establish the host's lock authority or exercise real HTTP. For an integrated checkout with these dependencies already present, run `node --test tools/forms-receipts/offline.test.mjs` directly.

## Next independently allocated test

Prepare a fresh paired Test database with the verified Keeper layout for 1.1.1 and the live, job, provider stage and provider journal schemas in that order. Apply [forms-receipt.sql](../../apps/bridge/recovery/forms-receipt.sql) once as Keeper. This dedicated profile requires a matching receipt for every new `forms.send` attempt. The deferred constraint reads the physical enquiry and transaction identities at commit. Do not use it on an existing installation or change a shared live login. The migration grants no privileges. A narrowly reviewed trusted transaction role or restricted database API is still required for ordinary mounting. The four reader leases must never inherit queue or write rights.

On the same transaction use [exerciseIn](../../tools/forms-receipts/transaction.mjs) for a provisional readback. After commit independently compare the physical row, attempt, immutable reference, original decision and first provider journal entry. Require matching writer identities and optional job and evidence only for queued outcomes. Test stale and restored pairings, competing policy changes, old bytes, mismatched activation, injected rollback and an intentionally missing receipt at commit. Verify that changing a provider cannot backfill or redirect a prior submission. Recheck the observer inventory and unchanged synthetic Prod. No external dispatch is part of this profile.
