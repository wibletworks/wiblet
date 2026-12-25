# Review per-form settings on one stage

**Isolated PostgreSQL candidate.** No settings screen, worker, service or stage has been connected. This extends the [in-memory model](form-policy.md) with a [host adapter](../../internal/plugin/form-policy-stage.mts) and [append-only tables](../../internal/plugin/form-policy-stage.sql). Neither Forms package changes.

## For the site owner

In the proposed screen, confirm the site, stage and form before editing. Each newly reviewed form starts with **Alerts off** and no selected question fields. Choose only fields staff need. Their existing permissions still apply. A site developer or an agent cannot approve these settings.

To request alerts, review the office mailbox, sender and template with the selected service on that stage. Save once. If approval expires, the form changes or someone else saves first, reopen the settings and review them again. After an uncertain save, reload before retrying. A visible revision change is a reason to compare settings.

This trial switches alerts off on **every release change**, including for unchanged forms. Check **Enquiries** directly. Reapprove alerts for future entries only. A previously queued alert on a changed or removed form must stay on hold for review. Never ask a visitor to submit again because an alert did not arrive.

## For the admin and stage adapters

The earlier [five-key edit](form-policy.md) remains unchanged. The first persisted revision is **1**. Always use the revision from readIn instead of assuming zero. Both settings calls return only form, digest, revision, alerts and fields. Clear stale results on any scope change. No mailbox, approval handle or owner assertion comes from project code.

Create `stageFormPolicy(release, host)` with trusted site, stage, database UUID, epoch, plugin ID, package digest in pin, generation, candidate and binding. All calls take one checked-out client in the caller’s open READ COMMITTED transaction. Never use a pool directly. Roll back the whole transaction on any exception, including a failed journal check. Check the COMMIT result and reconcile uncertain commits by reading the persisted state.

- Lock the current release and paired stage identity before policy changes. The adapter checks live.bridge, job_trial.binding, current database name, epoch, restore flag, release generation, pin, candidate, storage binding and clock high-water mark. Keep the operation checks for prepared layout, schema, grant, writer identity and expiry from 62505d55. The policy lock cannot replace those checks.
- The host’s reviewed callback must independently authenticate the complete approved build, package and enabled scope under those locks. Return ordered form, digest and ordered field IDs for each checked definition. The digest must cover the exact input schema, required flags, presentation and action. A list of field names cannot prove that binding. The adapter compares the entire catalogue on each use.
- reader and owner are trusted host authorisers. Lock the current human owner's grant for the exact stage, form and release. Return actor UUID, matching scope and expiry in Unix milliseconds. For a change, bind the exact edit and any approved mapping too. Refuse revoked or missing grants. Database time checks expiry at read or insertion. Revalidate on commit in the eventual host path.
- saveIn compares revision and digest. A successful edit appends one revision. projectionIn returns only selected IDs also present in the trusted field grant. Apply row, answer, view and operation restrictions separately before mapping values. This adapter exposes no enquiry read or delete operation.
- route returns an independently approved mapping for that exact release, form and digest, or undefined. Each enabled save needs a higher **form route generation** than any previous approval for that ID, even after retirement. The opaque 64-hex approval digest must bind the stage, consumer, form, registry generation, mailbox, sender and template. Keep the actual mapping in protected host storage. The shared registry generation and form route generation are distinct. The trial stores only generation and digest. There is no secret, provider selection or direct routing here.

## Receipt and worker integration

Use the winning insert path only. Verify the submitted attempt and eligibility in the existing host first. Call admitIn after inserting live.attempts and before writing plugin_ops.journal, in the same top-level transaction. The trial checks the inserting transaction, receipt and form. Its xmin check assumes no subtransaction or prior update of that row. Preserve ordinary replay lookup before this path.

Pass the existing writer as the callback. Off and unavailable must record that outcome without a job. Only eligible includes the opaque route evidence. Intersect that evidence with the current locked registry and notice policy before creating a job. Record the enquiry, operation mapping, decision, optional job and journal together. The adapter then checks the visitor journal writer, original receipt, release, record digest and allowed result before adding a unique policy receipt. It does not verify payloads or dispatch tickets. Keep the existing operation lease and outbox checks.

The notice wrapper at ba614250 reads a stage-wide switch. It still needs this additional per-form gate. Acquire locks consistently across intake, worker and revocation, starting with the release, then owner or routing evidence, provider selection and notice policy before job mutation. Check for lock inversions with the actual worker. pendingIn is necessary before dispatch, never sufficient. False or an exception means hold. Also check current job state, registry generation, exact immutable payload and the existing worker lease. Never re-create an earlier decision.

## Roll forward and recover

Call migrateIn with the previous catalogue generation during the approved release transaction, after changing the locked release row and before commit. Use zero only for an empty policy store. The catalogue records the new generation against the same stage identity. An unchanged digest retains only its field selection. Added, changed and returning forms start empty. Removal appends a tombstone. Every active form advances its revision. Prior approval generations remain a lower bound. No operation rewrites existing enquiry rows, attempt keys, journal entries or receipts.

This is a policy migration only. The storage binding includes the ordered form set. Preserve old storage mappings, receipt proofs, schema labels and eligible retry identities under the [separate migration plan](forms-multiple.md). Do not backfill old decisions. A restored epoch or a different database must fail closed until independently reconciled. Retention rules and expiry of personal records remain separate.

Run schema setup as a separate owner. Give no plugin role access. The isolated writer needs schema usage and SELECT and INSERT only on these three companion tables. Keep pairing and release lock privileges inside the trusted host. Never grant the schema owner login to runtime code. The fixture grants narrowly named update columns on synthetic parent tables for PostgreSQL row locks and simulated releases. Production privilege separation still needs review.

## Evidence and independent rehearsal

From the repository root with Node 24 and TypeScript 5.7 run

```sh
node --test internal/plugin/form-policy-stage.test.mjs internal/plugin/form-policy.test.mjs
tsc --strict --noEmit --module nodenext --target es2022 internal/plugin/form-policy-stage.mts
node --check apps/bridge/test/form-policy-stage.check.mjs
```

Five [scripted adapter checks](../../internal/plugin/form-policy-stage.test.mjs) and five model checks pass. The adapter checks use scripted rows. They cannot verify SQL parsing, privileges, transaction isolation or persistence. Type checking and fixture syntax passed. The fixture refused to run without allocation before loading the driver. See the independent database result below.

**Only the allocated independent reviewer** should run the [disposable fixture](../../apps/bridge/test/form-policy-stage.check.mjs) with the repository’s pg dependency available to apps/bridge, local Git objects 90549fb4 and 62505d55, Apple Silicon OrbStack and the reviewed PostgreSQL 17.11 image already present. Do not supply database, remote, proxy or Docker environment overrides.

```sh
WIBLET_FORM_POLICY_TRIAL=allocated-local-test node --test apps/bridge/test/form-policy-stage.check.mjs
```

The pinned registry guard checks the local socket, listener, image, ownership labels, private network, loopback port and temporary storage. It removes only its own verified resources. A guard failure stops the exercise. If cleanup is interrupted, record the fixture identity and verify ownership before recovery. Never use global cleanup.

Expect one test covering restricted writes, expired authority, two racing saves, a winning visitor journal, rejected replay, interrupted migration, retirement, reintroduction and unchanged receipt references. It uses synthetic pairing, release, registry and visitor evidence. Before activation separately exercise actual scoped roles, grant revocation under contention, both forms, lost replies, job reservation, cross-stage refusal, full storage migration and sealed restore with no replay.

## Independent result for the policy adapter

On commit `1607b9e3dc2107e256eb8cd097342239037af3a3`, tree `e735deadb057ce69dc0950f5e424947874268ce0`, an independent reviewer reported one passing PostgreSQL 17.11 exercise in 4.497 seconds. The reviewer restored the baseline and reported 17 passing focused checks and a successful documentation audit.

The database refused DELETE and expired owner evidence. Exactly one competing save succeeded. Field grants narrowed the result and stale routes failed. A fresh receipt, journal entry and queued marker committed together. The fixture rejected replay. An interrupted migration rolled back and preserved pending eligibility. Retirement, a schema change and reintroduction returned the form at revision 4 with alerts off and no fields. A stale approval failed. A higher generation applied to future entries only. The earlier pending check stayed false and the original receipt, journal reference and row identity remained unchanged.

The reviewer used synthetic parent metadata and owner approval. The queued marker exercised no real job, worker, HTTP request or delivery. Named UPDATE columns supported row locks on synthetic parents only. This result grants no production metadata privileges and does not cover any later composition.
