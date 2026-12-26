# Bookings with website accounts

**Queued second after Forms. Offline design and isolated local checks.** The [owner chose the sequence](../../decisions/direction.md). [G3](../../architecture/07d-what-g3-builds.md) puts accounts and Bookings after piece 12. Keep both off pending Forms, the platform gates including sealed execution, and independent acceptance. No package, account, screen, operation or reservation is active on a site. There is no payment, provider call or delivery.

## Executable SDK registration in the disposable host

Run `node --test internal/bookings-local/registered.test.mts` with Node 26.11.1. Eleven [registration tests](../../../internal/bookings-local/registered.test.mts) passed. They use disposable in-memory and file-backed SQLite databases with synthetic Test data. The [typed SDK candidate](../../../tools/plugin-sdk/typed-registration.mts) checks operation names, majors, surface visibility and current permission before and after execution. The [host binding](../../../internal/bookings-local/registered.mts) supplies the transaction and the handlers. It pins the local implementation separately from either retained OFF package. No route is mounted by this exercise.

### Handoff to the central assembler

The five staff calls in the central transaction check below now go through this registry. The check loads the registration, catalogue and Test issuer helpers from `68b741af11b23b713bca8fc113fb3451c217cc0f`. The SDK candidate is a separate module, outside the published kit entry point. No Forms route or existing transport is modified.

The check runs `testOwnerSponsor` and `ownerLineage` with synthetic owner and credential epochs. A SQLite adapter supplies the Test sponsor and ordered chain, limiting each lifetime to the earliest expiry on its path. The saved grant has explicit null expiry. SQLite’s writer lock covers the transaction. The second human owner sponsors three successive Full Owner keys. The last key runs all five operations. Expiry of the first key blocks sponsor resolution even when both descendants request no expiry. Removing the second owner withdraws discovery while the first owner remains active.

The registry independently walks the same chain before and after an action. Every ancestor must still be an active Full Owner key for the same site and human. A granular child retains only its selected operations. Changing the immediate issuer is prohibited. Ending an intermediate key during an action rolls back approval use, receipt, event and audit.

The file-backed test opens two connections. While the first key is being withdrawn, a busy `BEGIN IMMEDIATE` in the local binding gives empty discovery and `unavailable` on calls and downloads. No handler has run. After the withdrawal commits, retry is denied and the outstanding approval stays unused. Reopening the file still blocks export replay and download. A lost acknowledgement after commit remains a separate unknown outcome.

The fixture seeds existing keys. Issuance, renewal, PostgreSQL row locking, credential authentication and real website sessions still require runtime review. Never apply this test schema to an installed site.

- Pass the exported `Subject` with site and stage. For a session, provide its handle in `session`, authenticated `person` and `realm` (staff or member). For an agent, provide `agent`, held `sponsor` and explicit `preset`. Compare all fields with current authority under the same lock. A changed person, creator or preset invalidates the binding. A different owner cannot reuse an approval, replay a private receipt or collect a download.
- The trusted host supplies one authenticated subject and a stage-scoped connection. Keep `prepareRegistration` and sample provisioning in a disposable test only. Never accept a subject, grant, package, database or registration from a tool argument.
- `bindStage(db, subject)` returns `list(surface)`, `call(surface, id, major, input)`, `mcp(name, arguments)` and a separately authorised download. Expose only the filtered list. Calls recheck authority even after discovery. A transaction that loses authority rolls back its receipt, event, approval use and audit.
- The scoped resource is the entire single synthetic gallery window. Its staff summary exposes record reference, revision, state and slot. No member identity, occupancy or private notes are included. Do not use this whole-window example for partial record grants. Restrict rows and fields before paging in a mounted host.
- A current explicit Full Owner key acts through its creator’s ordinary rights. Browser logout does not end a permanent key. Removing the creator’s owner role ends it, including after reinstatement. The agent and creator are both audited. A granular key requires the exact operation and calendar selections, matching code revision, generation and delegated rights. The example grants it calendar read only. Neither mode bypasses the human plan and approval checks or adds a separate agent approval step.
- Production registration requires the runtime owner to supply authenticated identity, trusted time, current approvals and the real storage transaction. Keep the existing SDK installation off until those bindings, the package revision and transport are independently reviewed. The local registry does not convert inspection rights into execution rights.

### Member example

Website and member API sessions may discover only `bookings.slots`, `bookings.mine`, `bookings.hold`, `bookings.confirm` and `bookings.cancel-own`. Staff and agent credentials cannot impersonate a member. Every read, mutation and replay checks the current member right. A member sees only their own summaries. The slot projection contains no occupancy or capacity.

For this test alone, the first gallery slot has three units with two already committed. Hold one unit using `{"ref":"s1","revision":1,"key":"hold","units":1}`. Confirm the returned reservation reference at revision 1 with a fresh key. Cancel it at revision 2 with another key. Retrying confirmation returns the historical receipt. Read `bookings.mine` with the reference and limit 1 to see cancellation. The fixture clock driver expires a hold after 60 synthetic seconds and releases its units. Neither the deadline, time zone, availability nor cancellation policy is a business default. Unknown policy must keep live writes closed.

### Read the next page

The registered calendar accepts limits 10–50 and member history accepts 1–50. Send the returned `next` as `cursor` on the same request, keeping the filter and limit unchanged. Stop when `next` is absent. For a native projection pass `view.result.next` to `calendarView(access, cursor)`. The standalone static calendar example below is separate.

The [page reader](../../../internal/bookings-local/pages.mts) filters the current member or native row and slot scope before taking one page. Each opaque continuation binds the caller, operation, stage, source revision and query. It survives reopening the same file. A changed target or malformed cursor gives invalid input. Revoked access gives denial. A sequence boundary excludes later inserts until a fresh first page. Current row states and rights are checked again on each request. This is not a historical snapshot.

Independent review found 13 staff rows at limit 10 and a truncated member history. The regression repeats eleven holds and cancellations. Staff now receive 10 then 3 rows, the member receives 10 then 2, and a narrower native view receives 10 then 1. Cross-member, cross-operation, changed projection, altered filter, changed limit and damaged cursor checks all passed.

### Overlap, recovery and the native calendar

Run `node --test internal/bookings-local/window.test.mts` for the [four storage tests](../../../internal/bookings-local/window.test.mts). All four passed on Node 26.11.1. The original three also passed five repeat runs. The synthetic gallery offers three one-hour slots starting at 09:00, 09:30 and 10:00 UTC. Each has a local limit of three, with a shared resource limit of four. These are test inputs. Actual availability, buffers, capacity policy and site timezone still need owner decisions.

The website and staff calendar read the same schedule. Holding a slot checks both limits inside the writer transaction. At each start instant the check counts held and confirmed units. A reservation ending at that instant releases its units first. The two outer slots can each use three units and still leave one for the middle slot. Competing workers requesting two in the middle and three on the right obtained one receipt and one full result. Reopening and retrying left one event, deadline, outcome and audit row.

A trusted website host may call `replaceWebsiteSessions` only after independently verifying recovery. It exchanges a current site, stage, member and account epoch for one new session in a transaction. Old sessions lose access even if their active bit returns. The same member can recover a receipt and confirm the hold after restart. Other members, staff and agents cannot act on their behalf. This fixture supplies synthetic verification inputs. It does not implement credential verification, signup, recovery email or a public account route.

For the [offline browser check](../../../internal/bookings-local/window.check.mjs), put the existing admin dependencies and Node Playwright on `NODE_PATH`, set `CHROMIUM` to a local executable if needed and run `node internal/bookings-local/window.check.mjs`. The first worktree build could not resolve React. Passing those module directories to esbuild fixed it. Chromium headless shell 1243 passed at 390 and 1200 pixels. A member held the middle slot. The native calendar exposed only its authorised row. An unapproved MCP cancellation was denied. After ordinary approval and cancellation, refresh showed Cancelled. Revoking calendar access removed the table. These are in-process registry calls with an offline browser projection. The installed package remains off.

## Ordinary package store and interactive check

The [sample snapshot](../../../internal/bookings-local/snapshot/plugin.json) is a read-only Contract 1 calendar declaration. The ordinary installer retained sample/bookings 0.1.0 at digest `44681e88c44558d017312927409b9608b3068d88f19f03d33a8f545a8930f3ea` in the **off** inventory of a disposable private store. The drift check makes only the disposable copy of use.md writable before editing it. Reinstalling the changed guide against the same digest fails even when the original export is read-only. The calendar checks use that pin. No signature, grant, runtime or website account is installed. The sample retention value is for fixture validation only.

Run `node --test internal/bookings-local/install.test.mts` from the root. For the [interactive native screen](../../../internal/bookings-local/browser.py), set NODE_PATH to the existing admin node_modules absolute path and run `python3 internal/bookings-local/browser.py` with Python Playwright and local Chromium. If the default browser is absent, set CHROMIUM to a compatible local executable. The default build was absent here. Chromium headless shell 1243 passed offline at widths 390 and 1200. Search hid and restored r1, keyboard Enter opened the record, then simulated revocation replaced the details. Only the projected screen entered the page. This checks interaction without the application shell or its styling.

## Credential and installed source check

Run `node --test internal/bookings-local/credential.test.mts` for the [credential checks](../../../internal/bookings-local/credential.test.mts). These passed using the SQLite dialect adapter. It replaces the PostgreSQL clock expression and omits PostgreSQL row locks, local settings and temporary table commit clauses. The separately observed PostgreSQL result below applies only to the pinned read fixture. No listener, website signup, external authentication, mail, payment or booking service is started.

The [fixture](../../../internal/bookings-local/credential.mts) reopens the exact retained 0.1.0 calendar with the ordinary private store. Missing or modified bytes prevent access. Retention grants no execution rights. The fixture’s separate application registration uses `defineOperation`, `composeOperations` and `operationTools` for a single read, `sample_bookings_calendar_v1`, with the example gallery query at limit 10. An authorised staff session and the scoped reader see the same synthetic r1 summary. The two website identities see only their own rows. The source stays OFF and contributes no installed tools.

The host generates four short-lived synthetic credentials per transaction. Only fingerprints enter the [temporary tables](../../../internal/bookings-local/credential.sql). Each read checks current realm, account epoch, stage, generation, policy, source and permission. Delegated reads additionally match the agent, client, grant and schema-bound operation fingerprint. An expired grant, provider request or withdrawn account suppresses access. A closed reader cannot revive when a policy is restored. No provider port exists. These checks exercise a synthetic scoped reader. They do not establish real login, Full Owner or installed transport parity.

For the reviewed PostgreSQL slot, the allocation owner supplies a fresh dedicated idle Test client on a disposable database and a private disposable store containing the exact OFF snapshot. Call `await proveCredentialFixture(client, store)` once and close the client. Never supply a pool, existing transaction, user database or production store. The runner creates only temporary objects, rolls back on success and failure, and returns the retained digest, OFF state, operation name and fixture revision after rollback. Treat rollback failure as a failed run and discard the connection. The offline revision was `e129c8e31386b50e1b68db30c97027e08b6bb536a152642fc0f225d93183f7bc`.

### Observed PostgreSQL 17.12 read check

The independent observer recorded one successful run in 9.7 seconds, exit 0. The operator that opened the connection is private and is not part of this source. It used the reviewed `affc0709` fixture, tree `96a55be1b6f79220e0b541f360faccd8fd63ffa1`. The allocation runner’s SHA-256 was `82277f4b00fc2450e950310b23a2e400825edeaffee19545453a0d0e3648f52b`.

The restricted login authenticated to PostgreSQL over loopback with SCRAM using private descriptor 3. The temporary synthetic identities exercised the native calendar and `sample_bookings_calendar_v1` against the exact OFF package. After rollback the client was idle and all four temporary tables were absent. The observer confirmed cleanup of the process, port and scratch directory.

This result covers database authentication and scoped synthetic reads. Website authentication, installed plugin execution, reservation writes, concurrent PostgreSQL writers and provider delivery remain unproved. The package stayed OFF. No real bookings, releases or external sends occurred. Any further service run needs its own allocation.

### Separate cancellation exercise, offline only

The PostgreSQL observation above did not run this exercise. The [0.3.0 declaration](../../../internal/bookings-local/cancellation/plugin.json) adds a handle right and one move to cancelled. Its digest is `ecb81c29ef80e8f4c9d08ce9f0ed6e72ad2e022af4530641c325c8900db04d4d`. The private installer requires mode 0700. The test copies the source to a disposable directory before setting that mode. It retains identical OFF copies in separate management and stage stores. The management store also retains the earlier 0.1.0 reader.

The [application fixture](../../../internal/bookings-local/action.mts) compares both copies and asks the shared [operation engine](../../../internal/plugin/operations.mts) to plan the exact state change. Only the fixture supplies a synthetic decision for this plan. The OFF package never becomes executable. The application checks the current staff identity, separate handling grant, scoped writer, provider prohibition, exact approval, stage, generation, record, prior state and revision. A SQL savepoint covers cancellation, approval consumption, receipt, audit attribution and one local event. Every call runs on the same dedicated client within an outer rollback. Run requests sequentially. No job, message or provider is dispatched.

Run `node --test internal/bookings-local/credential.test.mts` for seven tests. The three cancellation checks passed on the SQLite dialect adapter. An authorised `sample_bookings_cancel_v1` call changed r1 from confirmed at revision 2 to cancelled at revision 3. A native retry returned the same receipt. The member and native calendar saw the new state. Member and reader credentials could not cancel. Losing the sponsor’s handling right blocked the agent even while the sponsor retained calendar access. Changing the stage copy blocked replay. Withdrawal after the change restored all three effects on both surfaces.

The synthetic fixture revision is `c97d02af4005bbdcf849cf852ac3b285c4634bde47dc899d1810687e0c258228`. A future authorised slot may call `proveActionFixture(client, managementStore, stageStore)` with the exact sources above. It must check rollback and absence of the four read tables plus `booking_cancel_grant`, `booking_cancel_review` and `booking_cancel_event`. This needs independent review. The installed Bridge visitor adapter still handles Forms only. No signed activation, persistent write, real authentication or installed route is claimed.

## Check the SDK against the central host

From the repository root with Node 24.22.1, TypeScript 5.7.3 and Python 3 run `python3 internal/bookings-local/guard.py`. The [source join](../../../internal/bookings-local/guard.py) reads tracked files from the exact local Git objects listed below. It builds the public kit in a temporary directory, runs the [registration checks](../../../internal/bookings-local/guard.check.mjs) and discards the directory. Missing objects or build tools stop this exercise. It never fetches, mounts routes or requests a signature.

| Input | Reviewed by this local comparison |
| --- | --- |
| SDK source `8832b2b4595537f8cde69407f11eee4e37e08903` | Generated package report, expected declaration and lock from the public kit 0.2.0 |
| Central source `eb98de1a6675b13771d52867fd571c4a644040d4` | Historical off store, owner and sponsor checks and inspection result |
| Synthetic service revision `ef215c0810e831da6933782a01f60d6be7a3a13760673a4a40efbc50cba40d41` | Content hash of the rehearsal source set printed by the check. Separate from the installed package digest and any signed proof |

The first comparison passed against the actual off-store inspection code with synthetic answers at its database boundary. Withdrawal of the owner or sponsor blocked inspection. The package declares only a generic list. Both listed fields are personal. The kit excludes that operation from generated tools. **Zero executable tools are registered by installation.** Never substitute the window-based calendar command for the generic list, even though their labels match.

The two-owner registration test follows a member hold and confirmation through an approved cancellation by the second owner’s agent. The member can replay the historical confirmation and see the current cancellation in `bookings.mine`. Another member sees no matching row. Reassigning the session inside a hold rolls the write back.

Separately, the central registration helper checked five synthetic service bindings under a scoped transaction. The checks rejected changes to agent, sponsor, site, stage, restrictions, binding or source digest. Withdrawing authority on the final check rolled back even the attempted writes. Missing or mismatched approval returned **denied** on all four writes with all six business tables and the audit log unchanged. A deliberately lost acknowledgement after the capacity commit returned **unknown**. Retry the same key to recover that receipt. A fresh approved run and exact replay left four consumed approvals and four events. The native screen projection changed r1 from confirmed to cancelled, withheld r2 and disappeared on revocation. Browser interaction is checked separately below.

For integration the runtime and SDK owners need to agree a new package revision with declared, independently validated input and output contracts for each effect. Keep the rehearsal IDs outside the mounted catalogue. Bind real authenticated identities, approved scopes, exact artifact and operation fingerprints, stage generation, expiry, fresh signed approval and database transaction to that revision. Recheck after the effect before commit. The synthetic decisions here do not supply that authority. The coordinated signing and database allocation remain outstanding. No shared runtime or route is changed.

## Owner route and public schedule contract

The same command runs the [owner route check](../../../internal/bookings-local/owner.check.mjs). It uses the SDK above, project lock planner `f956bc44147e9d0857a72cf64100b587183c6d89` and the SDK’s existing mount on G3 server source `571c6cc8f927fe5801dd4353de79d88125df364e`. Node 24.22.1 passed the mounted handler checks with scripted identity and SQL. No new route or listening service is added.

The [0.2.0 declaration](../../../internal/bookings-local/schedule/plugin.json) has digest `25829147ca074e39cbeb48828d17ba8752df9aa1137b23bec8f0ebd8578b97e6`. The kit generates one **unregistered** read candidate, `bookings.schedule`. Its list input is `{"columns":["state"],"offset":0,"limit":10}`. State belongs to a separate publication record. It never reports capacity or appointment activity. The check refuses memo, slot, window, member, units and capacity. The personal calendar remains excluded.

The SDK owner handler exercised status, intent, exact retry, upgrade conflict, withdrawal, revoked access and missing capture. The test lock includes a separate SDK template to exercise the missing capture case. It is not a Bookings dependency. Recording intent left the store unchanged. A separate installer exercise retained 0.2.0 off. The scoped inspector saw only the schedule declaration. With both inspection rights the central catalogue matched the full SDK plan, with zero executable tools.

This revision does not grant the four reservation writes. Those need reviewed domain capabilities and signed owner authority. Keep the approved 0.1.0 history intact and review the new digest separately. The runtime owner still needs to connect the authenticated stage and approved database transaction before a live mount.

## Signed Test owner decision and receipt

The same guard command runs the [signed channel exercise](../../../internal/bookings-local/signed.check.mjs) on a fresh temporary SQLite file. It loads the SDK owner channel and acquisition verifier at `ff5ce54b9146cecedcb712b12e67b284d81441d9` and the creator lookup at `9366224635fc2217190a612700fb96bf16383933`. These are independent source pins in addition to the planner and server above. The source was restacked onto `402dedd0995a3a04ffb376c3ac66b495f0d5c3d3`. No remote source is fetched.

The signed request covers only the exact 0.2.0 schedule package staying off in Test. The SDK checks a separate human acquisition signature and a channel message bound to the review and job. An explicit Full Owner delegation without expiry resolves to its creating owner while current. It does not sign for the human, grant an additional operation to a granular delegate or extend the review deadline. The fixture translates the held sponsor queries to synthetic rows. Its SQLite trigger ends creator-bound owner keys and clears the decision on role loss. The trigger models the required behaviour independently of the production database.

Node 24.22.1 passed these checks locally.

1. A second process revoked the creator before the receiver acquired its transaction. No package bytes or receipt survived. Restoring the role left the old key ended. A new job rejected the earlier channel message and acquisition signature.
2. With a new human decision and signature the competing writer encountered SQLite busy while package bytes and receipt were committing together. A deliberately lost acknowledgement returned **reconcile**. Reopen and match job, fingerprint, digest, generation and off state before any retry. The recovered bytes validated under the original digest and duplicate delivery produced no new receipt.
3. A signed withdrawal fenced the job. A later attempt could not reinstall it. One historical receipt and one withdrawal remained.

This uses ephemeral keys, a simulated management session and in-process message delivery. It checks neither authenticated transport nor the live PostgreSQL lock order. It does not approve reservation writes, dispatch a provider or issue a release signature. Keep those paths closed pending the separate runtime and database rehearsal.

## Rehearse five staff actions on temporary stage data

Run `node --test internal/bookings-local/stage.test.mts`. All three [stage tests](../../../internal/bookings-local/stage.test.mts) passed. Each uses a new SQLite database, closes it and removes its private folder. The [conformance model](../../../internal/bookings-local/stage.mts) is separate from the retained package. It cannot activate or sign it. No active stage, user account or real approval is involved.

The model fixes one gallery window, one stage, generation 3, clock tick 100 and one staff principal with all rows in that window. Two member handles are limited to their own summaries. A staff handle cannot substitute for a member. Session handles and approval rows come from the test host. A production host must authenticate independently, supply real time, enforce current row and field restrictions and verify signed approvals.

| Local MCP name | Effect under exact synthetic approval |
| --- | --- |
| `bookings_calendar_v1` | Read permitted slots and summaries without occupancy, member IDs or capacity. No write approval is needed. |
| `bookings_capacity_v1` | Change the reviewed slot revision only if capacity covers held and confirmed units. |
| `bookings_cancel_v1` | Cancel the reviewed held or confirmed record once. |
| `bookings_export_v1` | Export a frozen selection of one record with approved summary fields. Recheck delegated access on download. |
| `bookings_erase_v1` | Remove the member association only from an eligible terminal record. This rehearses unlinking only. |

A separate test helper preloads approval for the exact operation, input, actor, generation and plan. The tool cannot approve itself. Missing access suppresses discovery and denies calls. An input mismatch, stale record, ineligible erasure or capacity conflict leaves no event or spent approval. Reopening the file and replaying the original cancellation returns the historical receipt. Four successful writes produced four events after retries. Run the same inputs against the shared UI, API and CLI dispatch in the tests. Those are in-process calls. Only the read-only calendar below has an interactive screen. The five tools have no network or stdio mount.

## Local read-only candidate

The [isolated calendar host](../../../internal/bookings-local/calendar.mts) exercises only the proposed staff read. Its synthetic plugin dataset contains a visible reservation, a hidden slot, a restricted reservation on a visible slot and an empty visible slot. It never reads Forms or the equipment claim ledger. It is outside the application and has no installation or navigation entry. The [separate process tests](../atomic-intervals/README.md) cover the generic write primitive only.

With the sample staff grant, the [standard admin screen](../../../internal/bookings-local/Calendar.tsx) shows the Test snapshot time, s1 and s3, and only r1 in the table. Capacity requires separate approval. A missing or revoked grant replaces the view with **Calendar unavailable**. An omitted or null grant hides MCP discovery and returns denied on every call before the page resolver runs. Discard earlier results and fetch with current permissions to recover. The host supplies identity, reviewed pin and permitted rows, slots and fields. An agent also needs delegated access. Recheck on discovery and call.

The in-process API and CLI dispatch and local MCP tool `bookings_calendar_v1` share `bookings.calendar` major 1 with the UI. The sole supported synthetic window has input `{"entry":"gallery","from":"2030-01-01T00:00:00.000Z","until":"2030-01-02T00:00:00.000Z","limit":10}`. Limits 10–50 fit the whole example. Unknown versions, cursors, other windows, extra actor fields and writes fail closed. No CLI binary, HTTP route, MCP transport or installed browser session is claimed.

Run from the repository root with Node 26.11.1 and the existing admin dependencies. Point NODE_PATH at the prepared admin node_modules if using a separate worktree.

```sh
node --test internal/bookings-local/calendar.test.mts internal/atomic-intervals/race.test.mts docs/plugins/atomic-intervals/contract.test.mts docs/plugins/bookings/contract.test.mts
export NODE_PATH="${NODE_PATH:-$PWD/apps/admin/node_modules}"
"$NODE_PATH/esbuild/bin/esbuild" internal/bookings-local/render.check.tsx --bundle --platform=node --jsx=automatic --format=cjs | node --input-type=commonjs
```

All 22 tests and the static render passed. The first render assertion mistook the standard Held filter for a record. The corrected check inspects the table body and forbidden record links. Rerun for fresh data. No persistent plugin settings are changed.

Ordinary installation still needs the reviewed SDK and engine, Forms acceptance, actual website identity and stage policy, durable plugin records, live adapter parity, interactive accessibility, restore and disable drills, independent review, signing in the coordinated release sequence and separate activation approval. Do not sideload this candidate.

## Try the design

From the repository root run `node --test docs/plugins/bookings/contract.test.mts`. Seven checks passed on Node 26.11.1. The [examples](contract.test.mts) inspect proposed adapter coverage, closed inputs, scoped calendar projections and current status after replay, match a synthetic confirmation retry against scope, check receipt histories and reject two winners for one place. Restart to reset. These are assertions about supplied examples. They exercise no authentication, clock, database race, durable storage, runtime or adapter.

An editor collecting preferred dates can use Forms. Its receipt means **enquiry stored**. Even an accepted enquiry consumes no capacity. Never translate it into a hold, confirmation or member link. A visitor must separately select a current offer and explicitly book. A confirmation means the stage committed a reservation. Display message delivery separately.

## What a separate author needs

Develop and version the future plugin independently. Pin publisher, ID, version, digest, declaration and SDK versions per stage. Keep the [typed proposal](contract.mts) portable. It imports nothing. [Contract 1](../declarations.md) cannot express this workflow. Do not install these files, add a core booking route, smuggle a server function into site code or model a reservation as a Forms state change.

Require the same documented public SDK and compatibility kit as any publisher. Missing generic support blocks activation. Require scoped current claims, entry references and withdrawal, private declarative storage with atomic conditional transactions and overlap constraints, authoritative time, durable attempts and events, scheduled jobs, isolated execution, typed public operations and native views. Test from a clean independent project without private imports. Version breaking changes separately and rehearse migration of active holds, older receipts and pending jobs before accepting a new pin.

### Required atomic reservation capability

The [generic offline fixture](../atomic-intervals/README.md) exercises a subset of this proposal. The proposed public SDK dependency is `storage.atomic-intervals` major 1. Its scope is the current authorised operation and plugin namespace. Any publisher must be able to declare resource references, interval bounds, units, conditional row revisions and overlap constraints. The host supplies trusted time and serializable access over the affected ranges, including conflicting inserts. In one commit it checks constraints and persists conditional writes, the unique scoped attempt, receipt, audit reference and outbox. A conflict returns no partial mutation. An unknown commit requires same-key reconciliation. No raw SQL or cross-plugin access. Bookings supplies the domain states and policies. The capability name describes a requirement only. Reject a missing or incompatible major during preflight and keep the plugin off.

## Who can do what

The [Bridge](../../architecture/07a-bridge-runtime.md) owns the optional website account. Ask only for the active member reference within the paired site and stage. Never accept identity, rights, time or stage from input. No admin session, contact, mailbox match or shared cookie grants member rights or vice versa. Require proof on both sides for linking. No guest transfer in this exercise. Keep private responses out of shared caches.

The inventory in contract.mts is exhaustive for this proposal. Every descriptor carries proposed status and operation major 1, independent of package and SDK version. Resolve the qualified key and major together under the reviewed pin. Reject unknown majors without fallback. Each key identifies one versioned operation with the same typed input, result, right and handler on every indicated surface. Website and member API use only the member session. The management UI, API, CLI and MCP use the identical qualified IDs under [ordinary operation rules](../../architecture/13-operations.md). No CLI or MCP member impersonation. No agent access until explicitly supported and granted, then intersect delegated scope with current actor rights. Discovery, plans, execution, retries and downloads all recheck current access.

- **Find times** returns bounded published slot windows. **My bookings** returns only the caller’s rows. Hold targets an offered slot revision and positive integral units. Confirm and cancel target the caller’s own reservation revision. Check ownership independently of knowledge of a reference.
- **Calendar and list** show stage, freshness, permitted slots and minimal reservation summaries. The host supplies stage and snapshot instant (`asOf`). Return only approved slot references, revisions, entry, start, end and zone within the requested window, including permitted empty slots. Capacity is the configured ceiling, omitted without explicit field access. Never derive remaining places from partial rows. Bound slots and summaries together with a scoped continuation. Omit rows referencing hidden slots. Filter before paging, with no hidden totals or disabled hints about restricted records. Project views may narrow an approved read only. Supply a keyboard accessible list fallback. Clear results on stage, pin, access or connectivity changes.
- **Change slot capacity** targets one slot revision. **Cancel selected booking** targets one reservation revision. **Export selection** targets a frozen selection revision with allowed columns. **Erase eligible personal data** targets a reservation revision. Each needs its own grant, permitted rows and fields, a fresh host plan and required approval bound to exact effects and generation. Viewing alone grants none. Require read too when selecting visible data. Recheck disclosure rights on each short-lived download.
- Validate closed inputs, bounded pages and windows, opaque scope-bound cursors, positive revisions, keys and permitted columns before execution. Reject extra fields and stale plans. Deny inaccessible targets uniformly. Keep plans, approvals, account management, plugin lifecycle, backup and restore in generic host operations. Expiry is an internal narrowly granted job.

The offline `validInput` check takes a known operation ID and a decoded JSON object. It accepts only listed fields, URL-safe opaque tokens up to 256 characters, positive safe integer quantities and revisions, page sizes 1–50, ordered canonical UTC instants with milliseconds and distinct summary columns. These are example wire constraints only. The future host must also reject duplicate JSON keys before decoding, limit request and window sizes, enforce cursor scope and check every grant. A valid shape grants nothing.

### Read back a lost confirmation

Retry the exact command and key against its original major and pin through a host-retained compatible binding. The caller cannot select the pin. If unavailable, stop and reconcile through an authorised operator. Never submit against a replacement pin as a new attempt. A reply with `replayed: true` describes only the earlier commit. For example, receipt c1 for r1 revision 2 says confirmed even after revision 3 cancelled it.

Always request a new `bookings.mine` read with `{"ref":"r1","limit":1}` under current scope and the authorised current compatible binding. Require matching stage, reference, fresh snapshot and revision at least as recent as the receipt. Display the returned current state and timestamp separately. For revoked rights, an absent row, incompatible binding, stale or unavailable read, clear previous details and show **current status unknown**. Never expose whether an inaccessible record exists.

## What wins the last place

The stage’s Bridge alone holds plugin records. A bookable references a stable published entry. A reviewed availability revision yields slots with start and end instants, site zone, resource and capacity. A reservation binds member, slot, units, state, revision and any expiry. Preserve original terms. Withdrawal stops new sales and preserves records. Revalidate on confirmation and pause for review if terms changed.

1. Treat availability as advisory. On every write authenticate afresh, check current policy, pin and scope, then look up the attempt before testing mutable revisions. Bind keys to site, stage, plugin, principal realm and ID, operation and canonical input fingerprint including target and revision. Conflicting reuse fails. A permitted exact retry returns the original receipt marked historical alongside separately refreshed state. Never repeat an effect. Bind retries across compatible upgrades or block until reconciled.
2. Serialize competing changes across all affected resource intervals in one SDK transaction. Count unexpired holds plus confirmed units at each overlapping instant. Enforce exclusivity where declared and reject capacity reductions below commitments. Recheck revisions, authoritative time and eligibility inside that boundary. With one place left, one valid hold wins and the other sees full or stale. Failure rolls back all changes. Never use a cached count.
3. The example transitions are available capacity to **held**, held to **confirmed**, **expired** or **cancelled**, and confirmed to **cancelled** when policy allows. Confirmation consumes the hold once. Cancellation or expiry releases units once. At expiry the hold no longer qualifies even if the job is late. Competing jobs and people compare the same revision. Terminal states cannot reopen. A new key cannot confirm or release twice.
4. Commit state, attempt outcome, receipt, audit reference and minimal outbox occurrence together. Show **held until** only after persistence and **confirmed** only for the committed confirmation. On uncertain acknowledgement show **outcome unknown**, reconcile with the same key and refresh My bookings. Never silently issue a fresh request. When Live cannot answer, show **availability unavailable**.

Events carry opaque occurrence, stage, record, revision and kind only. Deduplicate at-least-once consumption. Optional reminders recheck current state, purpose, consent and grant before dispatch. Suppress cancelled or inaccessible work. Future mail needs a granted generic service and isolated capture tests. Activity and notifications resolve access again on display and open. Contacts may show a verified, permitted activity link only. Detaching it changes no ownership.

## Stop, recover and prove it

Keep stage accounts, records, attempts, grants, jobs and backups separate. Promotion moves reviewed definitions only. A page rollback never rewinds bookings. Preview uses invented records. If the Bridge is down, management shows unavailable and keeps no writable replica.

1. Before planned disable, reconcile uncertain writes and remaining commitments. Export permitted rows with a versioned schema, stage and snapshot marker, count and integrity check. Audit disclosure. Keep sensitive content out of logs. An operator export cannot restore the service.
2. Fence new work, expire grants, stop jobs and delivery, drain or reconcile in-flight operations and preserve a protected stage snapshot plus journal. Emergency disable fences first. Remove views and show unavailable. Preserve existing obligations for authorised recovery. Never silently cancel, purge or send on restart.
3. Restore the exact compatible pin and stage data into isolated, closed recovery with delivery off. Verify snapshot identity and journal continuity, member references, revisions, capacity, attempts, receipts, outstanding jobs and event deduplication. Reconcile gaps against known receipts. Quarantine discrepancies. Follow Bridge re-pairing and fresh backup requirements and obtain fresh grants and approval before reopening. Test plugin recovery without restoring management or overwriting unrelated plugin records.
4. Minimise stored claims. Apply approved purpose and retention limits separately to member links, attempts, exports, logs and backups. Honour holds on erasure. Unlink or redact eligible data while preserving required integrity and replay protection. Reapply erasures before restored records become accessible. Never infer cancellation from account deletion.

**Decisions still needed** include sign-in and guest policy, visibility, resource and overlap rules, availability sources, duration, buffers, site zone and daylight-saving ambiguities, hold deadlines, cancellation rights and cutoffs, withdrawal during a hold, retention and retry periods, recovery tolerances and notification policy. No default schedule or business policy is selected. Keep unresolved operations closed.

**Evidence still needed** includes competing transactions and crash recovery in the target stage database, live revocation and adapter parity, accessible views, stage separation, upgrade, disable, export and restore rehearsals. All three independent reviews passed the scoped offline design at `9d322c48`. Later changes require fresh review. No live use is authorised.
