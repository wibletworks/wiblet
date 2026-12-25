# Review a Forms inbox with synthetic records

**Offline exercise only.** No admin route or plugin is enabled. The ordinary compiled intake stays off (503). The separate signed stage rehearsal at `913d8342` and accepted and lost-response recovery rehearsal at `70cc3888` did not exercise this view. Use invented data only. There is no delivery, file export or deletion here.

## For owners and operators

Choose the intended stage and approved page. The directory shows the published form name and page path. A form with no visible submissions can still appear. Totals, state counts and last received time cover only records this view may read. A missing total means the view cannot show counts. A blank last time with zero records is expected.

Choose a form, then narrow by state or a word in an allowed name or message. A result can have no personal fields. Open a record to see the submitted wording, in its original order, where access permits. A later edit to a question does not rename old answers. A duplicate link appears only when both records are visible in that form. A retention period describes the state rule. It is no promise of a deletion date.

Select up to 25 records to move. Check each result separately. Refresh stale records before deciding again. Undo uses the version returned by the move. If a colleague has edited the record, review it again. Notes need separate permission. A project dashboard can show less than the standard inbox. Switching pages, stages or accounts should clear selections, details, search and pending Undo controls.

| Result | What to do |
| --- | --- |
| `off` | Leave the control disabled. No operation ran. |
| `unavailable` | Clear old results. The service or record cannot be shown. |
| `forbidden` | Ask the owner to check the view and current grant. |
| `empty` | Show no visible matches. Clear the filter to try again. |
| `stale` | Reload the approved view. Do not retry a change blindly. |
| `expired` | Reopen the view with fresh access. Discard old tokens. |
| `invalid` | Check the request version and fields. |
| `too-large` | Reduce page size. Leave an oversized detail closed. |

## Contract for the UI and policy composer

Run `node --test internal/plugin/record-view-v1.test.mts` with Node 24. The [versioned types and pure validators](../../internal/plugin/record-view-v1.mts) and [synthetic examples](../../internal/plugin/record-view-v1.test.mts) are the handoff. Keep the source and review server-side. Only the compact JSON string from `JSON.stringify` crosses into the host as user input. The fixture call is `syntheticRecordViewV1(source)(review, wire, now)`. Times are positive Unix milliseconds. Never use a caller clock or cache a review between requests.

1. The host verifies the exact Wiblet Works Forms 1.1.0 package from `2df1f8b989aa06e9c5345e7927cb2e8021421771` with digest `c1e4a7f7e38dade6490591c469d8a19ac4aaf21576552f94fbeac22d8d402341`. This profile mirrors its [declared operations](operations.md). Version strings alone do not select it. Other packages need their own reviewed versioned mapping.
2. Build `RecordSourceV1` for exactly one site, stage, database UUID, generation, pin, approved revision and candidate. Use the approved placement for each directory entry `{form,name,address,digest}`. Address is a simple same-site page path such as `/visit`, distinct from the submission endpoint and reply email. Require a reviewed display name and unique placement. Omit ambiguous entries. Never infer identities from answers or draft data.
3. Join each row to its submitted form and immutable schema digest. Supply ordered questions with ID, label, kind, required flag and one closed role. The parallel values array uses the same order. Verify the event and typed answer values upstream before this structural check. Map line name to `name`, email address to `from`, longText to `message` and other answers to `more`. The role tags are `name`, `address`, `longText` and `answer`. No executable declarations, queries, styles or plugin scripts. Keep primary roles unique. No guessing from labels.
4. Supply a fresh `ReviewV1` per authenticated person, session, view and grant generation with expiry. The host must bind this to the same verified source and current policy. For each approved form and digest carry its settings revision and intersect the policy composer’s field selection with operation, column, question, row and view permissions. Pass explicit UUIDs and per-digest field IDs only. Historical fields need independently approved mappings. Missing fields grant nothing. Notice settings confer no access. Include no provider or recipient configuration. Missing review returns off. Only explicit synthetic mode runs.
5. Render all values as plain text. Avoid logging search text, tokens or record bodies. No endpoint accepts source, grant, projected columns, previous state or authority from the browser.

Every request has `v: 1` and an action. Except for directory, include `form`. A row selector is `{ref,version}` with a UUIDv4 and positive expected version. Extra keys fail. Replies carry `v: 1` and `status`. Only `ok` carries a payload.

| Action | Additional inputs | Successful payload |
| --- | --- | --- |
| directory | none | forms with optional total, states and last |
| list | query, state or null, limit 1–25, cursor or null | rows with ref, version, form, state, received, summary and a page-level cursor or null |
| detail | row | row plus digest, permitted answers with submitted schema and value, optional note, duplicate ref, history and retentionDays |
| move | unique rows and to | results with each ref, result and changed version and Undo token where applicable |
| undo | row and token | results for one fresh move back |
| note | row and value up to 5,000 characters | results for one replacement |
| export, delete | row | always forbidden or off |

```json
{"v":1,"action":"list","form":"workshop","query":"","state":null,"limit":10,"cursor":null}
```

Read needs `read`, `forms.read`, form and state columns and received metadata. List search is a literal substring on projected name and longText only, trimmed, NFC normalized and lowercased, up to 100 UTF-16 units. Hidden answers, email, notes and labels never affect matches. The proposed detail permission is an additional host review gate. **The existing list declaration cannot supply detail.** Do not widen it or substitute export. History exposes up to 50 action/time pairs and omits note events without note access. The retention rule is 730 days for new/open, 365 for handled and 30 for spam.

Move and Undo need `handle` and `forms.sort`. Note needs `handle`, `forms.note`, detail and the note column. Export and delete each need their matching right and qualified operation even to reach off. No automatic grants for owners, members, editors or agents. Validate the whole batch before checking each row. Results are changed, unchanged, stale or unavailable. A hidden row looks absent. Each successful move issues a single-use `undo` bound to its prior state and resulting version.

Order by received descending then UUID ascending. Opaque random cursor tickets bind the full review including site, stage, pin, form permissions, view and session, plus form, query, state, limit, last row and a server-only digest of all ordered, projected matches including their versions. Only the opaque ticket goes to the reader. A change to a matching row on any page invalidates paging. Edits to hidden rows in this or another form leave paging unchanged. A record entering or leaving the filtered results also requires a refresh. Both ticket kinds expire after five minutes or earlier at review expiry. A host keeps separate pools of up to 256 cursors and 256 Undo tickets, evicting oldest first within each pool. Moves cannot displace cursors. Restart discards tickets and all simulated edits. Requests are capped at 32 KiB and replies at 128 KiB. The synthetic source allows 128 forms, 512 schemas, 50 questions per schema and 1,000 rows.

## Remaining review gates

1. Review the directory and role mapping with the composer and UI owners. Verify signed historical schemas, exact placement, policy revision and authenticated view selection. Approve a separate detail projection before exposing any additional data. Pure validators cannot establish provenance, grant freshness or stage identity.
2. Implement a restricted stage transaction under the same authority locks as revocation. Recheck the database, release, pin, grant, actor, row visibility and question ceiling before every read and write. Use fixed reviewed identifiers, bound values and SQL predicates for visibility before search, aggregation, duplicate lookup and keyset pagination. Enforce snapshot stability, limits and timeouts in storage. Never send full rows for client filtering.
3. Require conditional row/version changes, durable attempt identity, exact retry receipts, audit and recovery in the same transaction. Prove partial batch semantics, stale Undo, uncertain commit and restore with isolated PostgreSQL and signed HTTP. Review separate export and irreversible deletion workflows independently. Keep launchers closed pending those proofs and an independent access review.
