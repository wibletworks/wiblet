# PostHog A1 · offline example 0.1.0

[Appendix A](../../docs/plugins/posthog.md) sets the goal. This example exercises a proposed public SDK boundary using invented facts in memory and in private SQLite fixtures. The mock registers three operations in memory. Only the installed-copy preflight writes temporary OFF packages. Nothing opens a socket, loads a browser script or sends data. There is no provider project or credential. The [current declarations](../../docs/plugins/declarations.md) support records, transactional email and OFF analytics offers. Keep this example outside the loader until generic analytics providers and page panels are supported.

## For editors

The proposed **Analytics** panel belongs to the page you are reviewing. Check its stage, page and release before making a change. Development and Test start off and have separate local captures. Production is unavailable. The host renders the authorised model with shared admin components. It has no route in the running admin.

1. With read and change access, plan **capture** and check the proposed mode and current generation. Apply it to that target. Read access alone shows no change controls.
2. Use invented public visits with analytics consent. One navigation counts once, including after a retry. Going back is a new visit. Only a server acceptance counts as a conversion. A submit click or confirmation page cannot establish acceptance.
3. Check the timestamp. Zero means the local count was measured. Unavailable has no count. Stale retains the last measurement and its time. Wait after a rate limit, check service availability after an outage and ask the owner to review revoked access. Local counts say nothing about provider delivery.
4. Withdrawal stops new collection for that visitor. To stop the entire fixture, configure **off**. Changes invalidate delayed facts. Existing counts remain in the local fixture. Discard the fixture to clear them. A site rollback must never imply remote deletion.

## For developers and agents

Run from the repository root with Node 24 or later. No install is needed.

```sh
node --test plugins/posthog/*.test.mts
```

The [contract](reference.mts) and [eleven examples](reference.test.mts) cover capture, privacy, stage isolation, authority, failures and candidate operation metadata. The [mock journeys](mock.test.mts) add registration, panel data, form actions and JSON-RPC calls. The [storage checks](store.test.mts) cover consent, recovery and replay. Use one fixture per installation, site, stage, instance and served page release. The host owns the target and actor. Only opaque synthetic IDs of 32 lowercase hex characters are accepted. Never encode a URL, query, answer or personal value into an ID.

The host resolves references independently of the visitor. Map a real navigation to one page.served v1 fact and a [committed acceptance](../../docs/architecture/18-automations.md) to forms.submission.accepted v1. Preserve its stable, unique event ID across attempts. Resolve template version, content revision, page and release from what was actually served. Exclude private, admin, preview and sensitive routes. Check consent at occurrence and processing, invalidating the old consent period permanently on withdrawal. Deny missing, disabled, stale or unapproved recipients. Never supply raw records, submission bodies, referrers or user identifiers. The fixture projects only the named fields and deduplicates within its lifetime. Its local observer runs after commit, outside page rendering and acceptance. The in-memory observer never retries automatically. The durable worker below can retry a pending local delivery after interruption. Neither host sends data over the network.

### Shared operations

Discovery requires the synchronous host method `withAuthorityLock(scope, page, run)`. Without it discovery returns an empty list. Hold the same lock used by grant changes through selection, final validation and response handoff. Inside the lock supply a revision reader that returns a positive, monotonically increasing safe integer. Advance it for every change to actor, sponsor, grants, policy or selected operation bindings, even an equivalent replacement. Keep the authority callback stable. Discovery rechecks every selected operation and finally read access. A denial on recheck, exception, changed callback or changed revision discards the entire list. The synthetic lock tests this contract in one process. A real host still needs to prove serialization and expiry checks at delivery.

The [provider interface](../../tools/analytics-fixture/provider.mts) accepts the closed analytics.events v1 declaration. The [synthetic host](../../tools/analytics-fixture/mock.mts) validates and copies it at registration. Each mock binds one provider to exactly one page release and stage instance. Only the harness can issue grants, advance its clock, signal consent and assert committed facts. Each grant replaces that actor’s previous handle. Revocation and expiry invalidate cached tool names at call time. The synchronous host holds one authority snapshot through result construction. No shared server keys or persistent grants exist.

Use the API object, CLI JSON line, admin request or MCP JSON-RPC line in process. The MCP subset accepts initialize, tools/list and tools/call. Only explicitly selected operations appear. Calls return the same entire authorised result in structuredContent and JSON text, including the target, generation, mode, report, sanitised captures and ordered changes. Denied MCP tools are unavailable. Notifications cannot apply changes. Try this at the repository root.

```sh
node --input-type=module <<'JS'
import { mock } from './plugins/posthog/reference.mts';
const id = n => String(n).repeat(32);
const stage = mock({ installation: id(1), site: id(2), instance: id(3), stage: 'test' },
  { page: id(4), release: id(5), templateVersion: id(6), contentRevision: id(7) });
const f = stage.grant('operator', ['inspect', 'plan', 'configure'], 100);
const current = f.api({ operation: 'inspect' });
const plan = JSON.parse(f.cli(JSON.stringify({ operation: 'plan',
  change: { expected: current.data.generation, mode: 'capture' } })));
const apply = f.mcp(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call',
  params: { name: 'plugin_posthog_configure_v1', arguments: plan.proposed } }));
if (JSON.parse(apply).result.isError) throw Error('Capture unavailable');
const consent = stage.consent();
stage.navigation(id(8), consent.ticket)();
stage.committedAcceptance(id(9), consent.ticket)();
consent.withdraw();
console.log(f.admin({ operation: 'inspect' }).model);
JS
```

Expect one page view and one conversion. The first call records the source occurrence and returns a delivery function. The second call delivers locally. Keep the same synthetic ID on retry. The mock source holds a suppression marker for an ineligible ID to prevent later backfill. It never adds that event to the analytics report. The mock clock starts at zero milliseconds. End the process to clear all state.

| Candidate v1 | Required current rights | Result |
| --- | --- | --- |
| plugin.posthog.inspect | read for this target | Snapshot |
| plugin.posthog.plan | read and explicit handle for plan | Snapshot and proposed change without applying |
| plugin.posthog.configure | read and explicit handle for configure | Set off or capture once at expected generation and return updated snapshot |

Reject extra fields and modes as invalid. Denied and unavailable disclose no snapshot. After conflict, lost response or access loss, inspect again with current permission before planning a change. A denial at delivery may follow a committed change. The host must check actor, sponsor, expiry, exact operation selection, policy and target before discovery, commit and disclosure. A plan grants no approval.

### Handoff before runtime

- The candidate bindings take a host-reviewed revision. The catalogue at local event host commit 3732d64b3365cb599ee4a18bb92a5dcda7b2f5d6 accepted all three descriptors with a synthetic revision. MCP names matched the catalogue. Empty selection exposed none and selecting inspect exposed only inspect. The registry owner must bind real schemas, pin the reviewed package, verify exact fingerprints and require fresh grants. Never expand existing keys.
- The stage and event owners must prove committed Forms provenance, public navigation attribution, consent epochs, recipient checks, stage and instance isolation, durable deduplication across restart, concurrent retries and disable under load. The notice provider cannot authorise analytics.
- Independently review the exact commit and tree. Repeat the tests, inspect denied results and disclosure boundaries, then prove neutral SDK installation, native keyboard and screen reader behaviour, actual API, CLI and MCP parity, change audit and recovery once those hosts exist. No real traffic or provider work is authorised by this example.
- Keep A1 off until that proof and separate authorisation. Defer A2 experiments, edge variants, replay, surveys and identity until demonstrated need, privacy review and provider entitlement. Neither phase blocks the first site.

### Native panel and accessibility

The [shared admin panel](../../apps/admin/src/ui/AnalyticsPanel.tsx) uses Card, StageRow, SettingRow and Facts from the [plugin components](../../apps/admin/plugin-parts.md). The mock returns a model in place of its old HTML string. Only pass the model to the view. Keep actor and grant checks in the host, and pass the button request back through the same authorised admin operation. Refresh the model after every response and clear it on denial. Do not give the browser the host, SQLite store, grants or event rows. The browser test runs a synthetic harness only.

From apps/admin with the repository dependencies and WIBLET_PLAYWRIGHT set as in the [contributor guide](../../CONTRIBUTING.md), run the [render test](../../apps/admin/test/analytics-panel.test.tsx) and [keyboard check](../../apps/admin/browser/analytics-panel.check.mjs).

```sh
node --import tsx --test test/analytics-panel.test.tsx
node --test browser/analytics-panel.check.mjs
```

The labelled stage group describes its status in words. Tab to Preview change and press Enter. Check the status for the proposed mode and generation alongside the current generation. Starting from off at generation 1, the preview shows capture at generation 2. Preview leaves generation 1 unchanged. Tab to Start capture and press Space. Focus stays on the same control, now Stop capture. Press Enter to stop. A missing report omits the counts. A measured zero stays visible. Read-only viewers have no action buttons.

Two React render tests and the Chromium check passed locally with the installed dependencies and an explicitly selected cached Chromium headless shell (1243), offline at 375 pixels. The browser verified focus, keyboard actions and horizontal fit. Its accessibility tree exposed the named Analytics region, Test group, preview button and polite live status. A read-only grant retained the reported zero without buttons. Refresh after revocation removed the region and counts. The SQLite render check compared the full authorised admin result to MCP for one queued conversion and verified that the rendered panel omitted event IDs and grant details. Screen reader announcements and a mounted admin route still need independent review. Strict TypeScript passed. Adding exactOptionalPropertyTypes reports the same five existing optional property errors with just the shared parts.tsx and plugin-parts.tsx as with the panel.

### Durable synthetic stage

The [SQLite host](../../tools/analytics-fixture/store.mts) reuses the declaration validator and client above. It runs separately from the installation. Run `node --test plugins/posthog/store.test.mts` on Node 26.11.1. Eleven [storage tests](store.test.mts) passed, including a private temporary database reopened after close and two [worker processes](worker.mts) competing for the same occurrence. The tests remove their own temporary directories. No database service is needed.

The trusted harness opens a new private database for one installation, site, dev or test stage, instance and served page release. Pass the reviewed provider declaration, target, Forms pin and 64-character lowercase hex registry revision to `store`. Registration pins this tuple, including the full descriptor. Changed bindings require a different database or a separately reviewed migration. No migration or public loader is supplied. Never mount a database on the strength of a filename or a caller-supplied revision.

The harness issues an expiring grant for an opaque synthetic actor and explicitly selected inspect, plan, configure or collect operations. A session is bound to that exact grant. Collect is a separate service permission and does not give access to reports. Replacement or revocation invalidates the old grant across processes. Transactions use BEGIN IMMEDIATE before reading authority, verify current expiry again before commit and roll back failed writes. A busy delivery returns unavailable. Retry that same reference later. An unavailable read may fail closed as denied.

The Forms host owns source authentication, the trusted stage scope, the current producer pin and receipt validation. It must be able to open intake even if analytics fails to mount. If no compatible analytics registration is available, call `sourceOnly(db, scope, writer, fact)` inside the original source transaction. This records the source receipt with no analytics schema or grant. Do not substitute the pin expected by analytics for the actual producer pin. Do not retry a failed source write through a fallback path. A wrong source scope, malformed fact or identity conflict still fails intake.

Only the host calls consent, withdraw, navigation and intake. In the original source transaction, after BEGIN IMMEDIATE, call `stage.intake(writer, fact, epoch, collector)` with the trusted source writer sharing this database. Its record method must return `{ ref, fresh }` with a boolean from the source insert. A bare reference is rejected. For source host a38a92a1 use `const writer = sqliteWriter(db, sourceEvents)` from store.mts. This host-only adapter reads the scoped source key before and after record under the same SQLite writer lock. The plugin never reads the source tables. Check compatibility again if the source schema changes.

The source writer sees the validated source fact before any analytics eligibility check. A valid receipt with a different producer pin, no collection ticket, no consent epoch, a missing target binding or a source ID outside the analytics format returns off on first write. The source owner still commits it. Subsequent installation, consent or configuration cannot turn that receipt into a conversion.

Only a fresh insert can bind consent. A replay uses the original immutable decision, even if the caller supplies a different epoch. A pre-existing receipt with no analytics decision returns its reference but stays off without adding an analytics row. The new first-write-v1 binding rejects databases from the earlier fixture. Use a clean synthetic database with its own source history and never import earlier decisions.

The adapter calls record in the same transaction without a notice recipient. It binds the accepted event, source reference, record and revision digest, service grant, capture generation and consent epoch. Commit the source transaction before reporting success. The source receipt is the first-write marker. The optional analytics row doubles as the queue entry. An ordinary queue failure rolls back to a savepoint and returns unavailable alongside the receipt reference. Commit the receipt and leave that event uncounted. Never retry queue creation. A source conflict or database-wide failure still requires rollback and reconciliation by the source owner. The separate `stage.acceptance` conformance probe owns its transaction and can roll back a synthetic receipt. Do not use that probe for intake.

After commit the worker calls `stage.next(collector)` once per turn. It atomically selects and counts at most one currently eligible event. On idle or off stop. On unavailable leave it pending and retry later with bounded backoff. A known reference may also be checked with `stage.deliver(ref, collector)`. Reopen the same private database with the same reviewed binding after interruption. A crash before commit leaves the event pending. After commit the worker skips it even if the reply was lost. No remote effects or background service exist.

Keep each occurrence ID unique across both event kinds. A withdrawn epoch, disabled generation or replaced service grant cannot be rebound on retry. Only counts, projected events and setting changes reach clients. Keep this synthetic database private and discard it after the exercise.

A separate local check against source host a38a92a1149c54be8027548553a134c77c97a69c recorded one synthetic Forms acceptance and one conversion, deduplicated a retry, refused a changed revision and reserved no notice. Replaying a receipt first written with the hook omitted, before capture and consent, remained off after both were granted. That writer lives on a separate branch. It trusts the caller to authenticate the original event. The mock owner must supply the original consent epoch and run this hook on the first source write. Never backfill earlier receipts. The same writer preserved synthetic receipts with a stale analytics pin, no analytics registration and a forced queue error. Replays produced no backfill. Subprocesses exited inside the capture update and immediately after commit. Reopening recovered one count. Read-only admin and MCP inspection returned the same authorised snapshot and both stopped disclosing it after replacement. The installed Forms hook, verified visitor consent, real source authority and independent recovery review remain open. This exercise must stay outside real intake.


### Registry handoff

Use `stage.registeredSession(ticket, approved, resolve)` for a runtime-owner exercise. Keep the plain session, grant issuer and collection service private to the test harness. The application owner constructs `bindings(revision)` and submits only the reviewed operations to the ordinary resourceInventory. The retention description now covers durable local replay, so review new fingerprints explicitly. Never add these to an older key.

The host supplies a frozen selection with a unique 32-hex grantId and the exact visible descriptors for this provider. Read access is mandatory. Under the transaction, resolve receives installation, site, stage, instance, actor, served page and release attribution, and the current time. Rebuild the registry scope from trusted workspace, agent, sponsor, destination, resource, restrictions, package digest and binding. Use the saved owner selection and the registry’s visible method. Intersect it with current actor, sponsor and effect permissions. Return null on denial. Return the original grant ID only for that exact grant, never for a replacement. Do not accept these fields from tool arguments.

The store checks descriptor owner, ID, major, revision and fingerprint, intersects local rights and rechecks before returning data or committing. A temporary mismatch also aborts the transaction. With the registry from 792f54776c72aa9d046f58db1f9d918aa7991869, a local exercise checked all eight operation subsets and expiry. This is an adapter contract. Installed routing and a shared live authority transaction still need the runtime owner.

### Isolated ordinary host preflight

Run this separately from the unit suite with Node 24 or later, Git, TypeScript 5.7 or later on PATH and the three local commits named below.

```sh
node --test plugins/posthog/preflight.check.mjs
```

The [preflight](preflight.check.mjs) verifies five local Git blobs from source host `a38a92a1149c54be8027548553a134c77c97a69c` and registry `792f54776c72aa9d046f58db1f9d918aa7991869`. Missing objects fail the check with lazy fetching disabled. It loads each catalogue in its own temporary directory, uses a private SQLite file and removes the directory after the test. It exercises the Fetch handler in process and passes JSON through separate CLI and MCP standard I/O children to the same host session. It opens no listener. The parent process owns the synthetic grants and event consent map.

For the runtime owner, the [mount](../../tools/analytics-fixture/mount.mts) defines the following integration steps.

1. Supply the authenticated Forms writer, database and source scope independently of analytics. Provision a fresh synthetic target explicitly with the reviewed workspace and package digest. Mount only an existing exact binding. Missing or incompatible installation leaves intake available and analytics off.
2. Call intake under the source write lock. Resolve current registration and event consent only after a valid fresh receipt. A change during enqueue discards the optional write. Commit the receipt before acknowledging it. A replay never runs consent lookup. After commit run the mounted worker, which checks the original epoch again before and after counting.
3. Bind an authenticated principal to the saved registry selection. Resolve current rights inside the host transaction. Check all eight operation subsets, expiry, revocation during a write and the same authorised report through admin, API, CLI and MCP. A replacement package or workspace needs a separately reviewed target.

Before any installed use, the runtime owner must supply the ordinary SDK registration, trusted visitor and source provenance, current actor and sponsor permissions and a coherent authority snapshot through response handoff. Repeat the checks through installed routes and independently audit receipt recovery and isolation. The local preflight does not exercise live authentication, installed routing, a provider or production storage.

### Signed Test decisions and output

The second case in `preflight.check.mjs` uses the working tree’s [registry](../../internal/operations/registration.mts) with the historical Forms writer above and the SDK validator at `6ffd91d0319b934b8a3239f741bdb04ec55b7e47`. That historical version rejects the analytics service at `provides`. This rejection is a required check. The current kit accepts OFF offers. The runtime owner needs to review generic analytics service metadata, package history and the exact installed catalogue before adding an ordinary route. Do not substitute an email declaration or grant tools from an SDK preview.

The separate [signed fixture](../../tools/analytics-fixture/owner.mts) uses an invented Test registration whose digest covers the reference declaration. Four ephemeral Ed25519 key pairs stand in for independent host authorities. Keep the private keys outside the package. The registration binds the collector and target. Consent binds the registration serial, event kind, occurrence and original epoch. Actor and sponsor each approve the same principal, ticket, restrictions, selection and data scope. The host must read current decisions under the stage lock, retire superseded serials permanently and revoke withdrawn epochs. No caller chooses verification keys, credentials or output destinations.

The signed host requires explicit `all` data scope from both the actor and sponsor for this shared report. A valid `own` decision, a missing scope or a modified signature suppresses discovery, output and changes. This restriction also covers totals and settings. A full data decision still requires the exact operation selection and a current local grant. Earlier decisions without these signed fields fail closed. Issue new decisions only after fresh review.

For a synthetic public response, the trusted host calls `host.served(fact)` with the bound scope, actual release and page attribution, a unique opaque occurrence ID, `kind` set to `page.served`, `major` set to 1 and `surface` set to `public`. Extra fields, preview surfaces and mismatched targets are rejected. The host owns this hook. Never expose it as a visitor, CLI or MCP operation.

A queued visit counts only after `host.next()` verifies the same consent epoch and event kind again. A replay cannot attach later consent. A valid visit while off or without stable consent leaves an opaque suppression marker in the private synthetic database without a report entry. Withdrawal invalidates a queued epoch across restart. If the mount is absent or the write is unavailable, discard the visit. Never replay lost history after installation or database recovery. No real visitor traffic is authorised.

All four surfaces prepare their response privately. The host rechecks local grants, current registration, both approvals and registry visibility under the SQLite lock before handing final bytes to a trusted synchronous sink. A second connection confirms that sponsor loss after commit suppresses the API response even when the mode change persisted. On missing output, obtain fresh authority and inspect the generation before considering another change. Never blindly repeat a write.

This checks a local handoff with synthetic decisions. Independent review must still verify authenticated issuance, durable withdrawal across restart, the installed transport's last disclosure boundary and ordinary registration. Keep services off until those checks pass.

### Rehearse a retained package

The third case in [preflight.check.mjs](preflight.check.mjs) uses the [package](package/plugin.json), [use guide](package/use.md) and [setup guide](package/setup.md). Run just this case from the repository root with the tools above.

```sh
node --test --test-name-pattern='installed OFF offer' plugins/posthog/preflight.check.mjs
```

The [installer exercise](install-off.mjs) uses the ordinary validator and builds the private 0.5.0 SDK in a temporary directory. It compares the complete host and SDK pins, checks for zero tools and candidates, verifies a signed synthetic project approval and calls the ordinary management store and Bridge OFF receiver. Expired approval, epoch drift, wrong stage and activation must fail. The test removes the temporary files. Never distribute this kit or use its contents as a stage export.

The [host adapter](../../tools/analytics-fixture/installed.mts) reopens the two independently retained copies under a host inventory lease. It checks distinct stores, identical bytes, exact pin, signed plan revision, Test scope and service offer. Missing custody keeps the source writer available. Losing the lease closes that handle permanently. The supervisor must hold inventory stable and check the current authenticated receipt for the entire callback. The preflight models that supervisor locally.

Both copies remain off. A separate signed decision and current event consent allow the local simulator to count one public response and one confirmed conversion. API, CLI, MCP and admin must agree. The exercise verifies the shipped Forms 1.1.1 bytes against the Test eligibility pin and uses the historical SQLite writer. It does not run the installed PostgreSQL intake, paired Bridge authentication, public HTTP endpoint or provider transport.

For the Forms runtime owner, keep the existing notification decision independent. A future integration needs a fresh committed receipt with its original consent decision, release and occurrence under the same source transaction. Never infer a conversion from the notice hook or expose submission fields. Independently review receipt preservation, no backfill, real lease withdrawal and authenticated output before allocating a service test.

### Historical SDK compatibility check

The [historical patch](../../tools/analytics-fixture/analytics-provider.patch) targets the declaration validator and SDK types at `6ffd91d0319b934b8a3239f741bdb04ec55b7e47`. It has no effect in this checkout. To compare it with that exact validator, use Node 24 or later, Git and TypeScript 5.7 or later on PATH.

```sh
node --test plugins/posthog/sdk-proposal.check.mjs
```

The [check](sdk-proposal.check.mjs) copies five pinned Git blobs to a private temporary directory. It verifies the original refusal, applies the proposal only there and compiles the planner's validator using the kit's emit settings. It separately type-checks the changed declaration logic and public service types in strict mode. It removes the directory on completion. The historical preflight must still reject this declaration before the compatibility patch. The current SDK and installed-copy test use no patch.

For contract 1 the proposed provider adds this one field to the ordinary package envelope with two guides and empty `needs`.

```json
{"provides":[{"service":"analytics.events","major":1}]}
```

Only that single offer is permitted. It has no consumer, site entry point, operations, rights, settings, secrets or addresses. The package cannot select a stage, define consent, supply identity or request an endpoint. Two packages may offer the service. Neither wins by ordering. A matching catalogue still reports `registered: false`. Existing pins, grants and email declarations retain their meaning.

Keep the kit private pending independent owner review and compatibility checks. The runtime owner must separately review an explicit stage selection, trusted source, package digest and registration revision. Keep collection off until the exact current consent and collector grant are verified. No backfill on replay or re-consent.

For any future installed integration, the authenticated full Owner retains access to all permitted data and changes within the selected scope. A principal limited to their own data must never receive a shared report, count or change history unless the host can prove every included record belongs to that principal. The synthetic report has no such ownership evidence. Withhold it entirely for that permission level. Apply current actor, sponsor and resource checks through final output on every surface. This metadata proposal grants neither access level and adds no tools to existing keys.
