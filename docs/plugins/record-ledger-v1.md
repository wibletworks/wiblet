# Try a durable inbox with invented records

**Offline developer exercise.** The [ledger](../../internal/plugin/record-ledger-v1.mts) uses a private SQLite file and the [approved synthetic view](record-view-v1.md). It opens no service. No PostgreSQL installation, stage credential, delivery, deletion, export or compliance decision is included. The Forms 1.1.0 package, stage and admin UI are unchanged.

Run the [examples](../../internal/plugin/record-ledger-v1.test.mts) from the repository root on Node 24.

```sh
node --test internal/plugin/record-ledger-v1.test.mts
```

The tests use disposable local directories, close and reopen files and remove the fixtures afterwards. Never supply a running database or real submissions.

## For owners and chosen readers

The [owner decision](../decisions/direction.md) allows an owner and people they choose to read Forms. In this exercise, owner status grants reading within the host's approved view. Moving an enquiry and editing a note each require separate approval. The preview cannot export or delete records. Always confirm the site and stage before reading.

A form may appear on several approved pages. An older submission can have an unknown source. Leave it unknown even when there is only one page today. Counts and last received time cover only visible records. Search looks at the names and messages shown in the list. Open the entry for any permitted reply address and original question wording. Show missing questions as absent. A “withheld” marker could reveal that a hidden question exists.

Refresh to include new arrivals. A stale page requires a fresh search. When moving up to 25 entries, check each result. A changed entry can be moved back within five minutes while its version still matches and the ticket remains available. Undo cannot overwrite someone else's note. A lost response needs the same attempt and exact request. A successful replay can include a now expired Undo token.

## Privacy wording and retention

The [proposed receipt policy](../../internal/plugin/record-ledger-policy.mts) treats privacy text and retention as a single reviewed next-release change. Drafts have no effect. The fixture requires a host-approved active policy for the exact site, stage, database, generation, candidate, revision, installed package, form and submitted schema. Changed wording or days require new approval. A digest checks consistency only. The host must authenticate approval independently. This exercise models first admissions in one release only. It does not publish or switch releases, prove recovery of earlier releases or test different retention policies across releases that reuse a schema digest.

Each synthetic receipt keeps the approved policy, digest, original wording, initial state, receipt time and original deadline together. A state change or Undo flags the transition for review. It leaves the original evidence intact. Notes do not change retention. The existing Forms guidance calls for two years from receipt for unhandled enquiries and one year after handling. Thirty days for spam is proposed. Reopening, calendar boundaries and handling near the original deadline still need agreement. The fixture uses elapsed 24-hour days with maximums of 730 unhandled, 365 handled and 30 spam. It calculates an initial deadline for new or spam entries only. It does not calculate a replacement deadline, enforce expiry or remove records.

For existing receipts, never extend retention automatically or apply new wording retroactively. A shorter historical deadline needs a separately authorized owner migration with an audited impact preview, explicit approval and recovery review. Preserve original evidence. No migration runs here. A privacy line and this rehearsal cannot establish legal compliance.

## Contract for the UI and policy composer

Use the compact [v1 request shapes](record-view-v1.md#contract-for-the-ui-and-policy-composer). Only the JSON string is browser input. The synthetic host supplies the exact installed review, current identity, time and stable mutation attempt UUID. The following additions belong to this fixture.

```json
{"v":1,"action":"union","forms":["visit","tour"],"query":"","state":null,"limit":10,"cursor":null}
```

```json
{"v":1,"action":"open","ref":"10000000-0000-4000-8000-000000000001"}
```

- **Directory** returns `placements` with the approved primary page first. Additional paths must match the approved form and digest. Counts require explicit permission.
- **Union** requires 1–128 distinct readable forms in one review. A missing grant refuses the whole selection. The order is newest receipt first, then UUID ascending. The list supplies no email. The detail summary can include `address` only with detail, the reply column and the exact historical field grant.
- **Open** checks the current review by opaque reference and returns the current version, authorized historical answers and `sourcePath` or null. Hidden and missing references both return unavailable. A duplicate link requires visibility in the same form. History contains at most 50 action and time pairs. A retention grant supplies `original` with `notice`, `policyDigest` and `deadline`, plus `reviewTransition`. These replace the earlier illustrative state duration in this fixture.
- **Move, note and Undo** remain single-form requests. Use the version from the current record. One transaction stores each attempt result, conditional updates, changed-row audit and any Undo tickets. Invalid batches make no change. A well-formed batch can return changed, stale, unchanged and unavailable together. Undo uses the stored prior state and a fresh version check. Only a successful Undo consumes its ticket. A different request under the same attempt fails. Recheck current access before replay.
- **Still closed** are rush marking, filtering and counts, provider status, withheld-field indicators, intake close and reopen controls, export and deletion. They need their own approved metadata and rights. Export and delete each require the matching right and qualified operation even to return off. Otherwise the request is forbidden. Neither path reads or changes a record. Do not infer rush from spam or delivery from a saved receipt. A future generic service status must omit message contents and credentials. Intake controls need an independent owner decision separate from publishing.

## Storage and review gates

The [fixture schema](../../internal/plugin/record-ledger-v1.sql) holds one synthetic installation. Seeding validates v1 inputs and stores fingerprints of up to 64 independent host reviews. Owner evidence must be current and match the person and installation on every call. The owner path derives only Forms read and retains explicit row, column and question ceilings. The chosen-person path uses explicit grants. Revoke by disabling the installed review under the same transaction boundary. A role change needs a fresh review and revocation of the previous one. An enabled fingerprint cannot establish real authentication.

Seeding sets the trusted clock floor to the latest initial receipt. Each request checks the monotonic host clock under the write lock. A separate writer could add a later receipt or audit without advancing that clock. Before any move, note or Undo, the host checks the authorized row’s receipt and all its audit times. A clock earlier than either gives the same stale result as a version mismatch. Equal timestamps are allowed. An inaccessible or missing reference returns unavailable before the time check. No request scans unrelated rows for a new clock floor. Future admission writers must maintain the trusted clock in their transaction.

An exact retry rechecks current access and clock and returns the stored result even after time catches up. It never reapplies a change, consumes a ticket or appends an audit entry. The shared clock can still advance. For a stale result, refresh the record and use a new attempt only after reviewing the change.

The fixture takes a SQLite write lock before checking review identity, grant, scope, expiry and clock. SQL selects permitted references and form before aggregation. It joins selected fields on historical digest and column role before values reach host search. Only the bounded host projection is filtered and paged. The private cursor holds up to 1,000 authorized references from the first page request. Later pages intersect that membership with fresh authority and verify all ordered projected matches and versions. Newly inserted references wait for refresh under an unchanged review. A changed review requires a restart. The server binds the opaque ticket to the exact review, actor, session, stage, form selection, query, state, limit and last key. Each review has separate pools of 32 cursors and 32 Undo tickets with oldest-first eviction and a five-minute maximum. No global record counter or digest goes to the client.

Before restricted PostgreSQL integration, keep the following gates open.

1. Authenticate current ownership or chosen-person grants and signed historical source on the same scoped transaction as revocation, release and pairing locks. Verify the writer before and after each fence. Allow only reviewed fixed operations, with no general table grants. Connect to authoritative stage rows and receipts without creating another authority.
2. Move bounded projection, literal search, stable snapshot membership and keyset continuation into restricted SQL. Prove the same normalization, row and answer ceilings, hidden-edit isolation and per-review limits with concurrent inserts and revocation. Avoid exporting a snapshot to the browser.
3. Join approved policy and original deadline to the actual admission transaction. Protect audit and receipt evidence with restricted privileges. Replace local comparison hashes with protected attempt proofs. Set reviewed retention and capacity for attempts, snapshots, audit and recovery. Verify concurrent CAS, lost commit, restore and expiry in isolated PostgreSQL and signed HTTP. SQLite transaction tests provide no stage or production evidence.
