# 07 · Bridge and automatic placement

**Agent access.** Apply [Full Owner and Never expires](../specification.md#full-owner-and-never-expires) to every Bridge and stage operation. Pairing proof and secret custody protect the host for all callers. Expose the same management actions and results through MCP without an extra agent-specific approval.

G0 proposal · [Live pages](06-rendering.md) · [Publishing](08-publishing.md) · [Plugin contracts](02-plugins.md) · [Security](23-security.md) · [Recovery](31-recovery.md)

**Product requirement:** a page or template author never has to name a Bridge, construct its URL, choose a runtime or write deployment glue to use a supported feature. Moving the same site between compatible targets must not change page source. This applies equally to one-off designs, shells and components written by people or external agents.

**Future development use.** A [personal Development Bridge](21a-developer-cli.md#personal-development-bridges) would let a site or plugin developer test against the existing management server. Each personal environment would have its own binding alongside the shared Development Bridge. The current installation still has one Bridge per configured stage.

## Two shapes

**Decided by the owner, 25/12/2026** ([in their words](../decisions/direction.md#the-bridge-runs-the-published-site--25122026)). The Bridge hosts the published site and its back end. Whatever is live on the site goes through it, and it alone deals with the admin. Page code is the same in both shapes.

**One server.** The simple installation, and what [G3 builds](07d-what-g3-builds.md).

```text
  editors ──▶ Admin: drafts, approval, PostgreSQL
                │ releases            ▲ what was sent
                ▼                     │ (the admin asks for it)
 visitors ──▶ Bridge: pages, and the site’s back end
```

**With an edge.** For bigger deployments, such as with Cloudflare. A design only: nothing of it is built, and it needs no provider to be chosen now.

```text
  editors ──▶ Admin
                │ releases            ▲ what was sent
                ▼                     │
 visitors ──▶ Edge: the front end ──▶ Bridge: the site’s back end
```

A site exported as plain files, with nothing live on it, needs no Bridge where it is hosted.

## Ownership and stages

The installation owns one persistent Bridge for each enabled stage. Development, Test and Production each run and upgrade independently. A release changes only its approved stage. See the [owner decision](../decisions/direction.md#separate-bridges-per-stage--25122026).

Configure the connection once per stage. Give each stage its own verified routing, credentials, permissions, receipts, retry keys, queues and external destinations. Resolve stage from a trusted host or route binding, never a client-supplied stage field. Unknown bindings fail closed. Test uses a sandbox inbox with live side effects off by default. Promote code and configuration definitions, never test receipts, secrets or active connections. A restored clone must pair separately before external delivery.

Acceptance check: submit the same form and request key in test and production on their respective Bridges. Expect distinct receipts, no cross-stage reads and no real delivery from test. Redeploying either frontend must preserve both inboxes. Verify a second installation cannot claim the existing pairing.

## What the designer writes

Illustrative syntax, not a framework decision:

```jsx
<SiteShell>
  <Heading>{page.title}</Heading>
  <EnquiryForm form={page.enquiry} />
</SiteShell>
```

For fully custom markup, the forms package can expose a form binding instead of a visual component. It supplies a native POST action, method and any required public fields. The designer controls the markup. Neither path needs a live admin lookup, client JavaScript or an API key. A static form must never embed a secret or a shared per-submission retry key.

| Author or operator | Responsibility |
|---|---|
| Page author | Select a component or documented operation, supply typed data and design its states. No infrastructure annotations. |
| Feature author | Own schemas, allowed execution environments, required permissions, fallback and failure semantics once. Standard SDK helpers supply defaults. Custom privileged logic still needs an explicit service boundary, not a location. |
| Wiblet | Resolve dependencies, check the target, bind endpoints, generate assets, verify the deployment and report failures. |
| Site operator | Choose an authorised hosting profile and approve new costs, data destinations, secrets or permissions. No per-page routing decisions. |

## How a deployment is resolved

1. Build a dependency graph from registered component imports, SDK bindings, installed background services and validated content references. Include indirect usage such as Contact → Footer → EnquiryForm → forms.accept.v1. A site-wide analytics service need not appear in a page. Plain content has no Bridge requirement. Inspect emitted POST forms, including submit-button overrides. Flag unbound writes: require a managed binding or a verified, explicitly approved external destination. Never hijack legitimate third-party forms. Arbitrary runtime-generated requests are outside automatic discovery.
2. Resolve against the exact site, stage, build and configuration. Dynamic choices must come from a bounded registry; include every reachable option or fail with a useful diagnostic. Re-evaluate on content-only changes. Never infer safe server placement from a function name or move arbitrary JavaScript. Private imports in browser bundles are errors.
3. Reuse an approved compatible provider. Prefer the configured same-origin route; for a file-only host, generate the configured absolute HTTPS action instead. A static host does not magically proxy a relative path. Changed bindings may regenerate HTML without changing page source. Use a host routing adapter or server-rendered output if bindings cannot be emitted safely.
4. Validate destination, allowed origins, form schema, service version, grants and persistence before switching. Bind only the required public operations. No general proxy to management. Never auto-create a paid service, widen permissions or silently send data elsewhere. If required support is missing, keep the current release live.
5. Stage services before pages. Verify a synthetic non-delivering receipt through a separate test binding, then check the actual production route and configuration without submitting a real enquiry. Activate only when compatible. Retain old bindings across rollback and cached pages for a bounded drain window; current revocation always wins. An expired contract returns a clear reload message, never reinterprets data under the new schema.

## One source, different targets

| Profile | Generated behaviour | If unavailable |
|---|---|---|
| Local development or private preview | Same form, local synthetic receipt inbox, external sends disabled | Show a diagnostic. Never fall back to production. |
| Single server | Same-origin action handled by a co-located intake service with its own durable storage | Fail closed if storage is unavailable. |
| Static files + separate Bridge | Native form submits directly to the approved intake host or routed same-origin path | Existing HTML stays readable. No false success. |
| Static files only, no endpoint | Pure content remains exportable; a required form blocks a functional release | “Contact → Enquiry form needs a submission destination. Connect one in Hosting.” |
| Headless frontend | Published operation descriptors and SDK bindings available | The external integrator owns custom routing outside managed delivery. |

For native cross-origin forms use HTTPS, allow the target in the site’s form-action policy and restrict return locations to configured destinations. An enhanced fetch path needs explicit CORS; CORS is not authentication. Apply server validation, body limits, rate limits and abuse controls. Use CSRF protection for authenticated writes. No personal details in URLs, telemetry or static bundles.

## The Bridge is a receipt boundary, not a proxy

Accept against the pinned form revision and current policy. Apply [disconnected intake limits](23-security.md): no new disconnected writes by default, only explicitly eligible low-risk forms under unexpired authority. Preserve committed receipts. Persist the receipt and an outbox record atomically before confirming. Return a receipt, not “email delivered”. For retries with a unique attempt key scope it to site, stage and form, compare payloads and return the original receipt for the same request. Enhanced forms generate a key per attempt and retain it across uncertain retries. Plain cached HTML cannot guarantee exactly-once submission: use a server-issued confirmation step if necessary, otherwise flag possible duplicates instead of discarding valid repeats. For native success use a 303 to a release-bound confirmation page. Supply default branded success and error states with optional design overrides. For validation failures render a no-store response with escaped safe fields and a retry action at intake, or use progressive enhancement in place. A static redirect alone cannot restore fields. A network outage before intake responds cannot guarantee recovery without enhancement. Preview each state with and without scripts.

The private admin can pull pending records over an outbound authenticated connection, deduplicate by receipt ID, commit locally and then acknowledge. Retry lost acknowledgements. Downstream email and analytics have independent delivery records and permissions. The Bridge needs bounded retention, encryption, queue health and explicit backpressure before accepting more data. A site rollback never rewinds the receipt store.

**Claude review:** adopted output checks for unbound forms and explicit native response handling. Default response states belong to the integration, not the page author.

## Operating contract

**Status words.** *Decided* means accepted in the [G0 decisions](../decisions/direction.md), which include the owner’s [25/12/2026 decision on Bridge backups](../decisions/direction.md#bridge-loss-and-operating-contract--25122026). *Proposed* means a mechanism to test that may change, including everything earlier in this guide. *Built* means code exists in this repository. *Checked* means a repeatable check passed. [What is built and checked](#what-is-built-and-checked) is the only place that says so. When this contract was written, no Bridge implementation had been found. One part existed: [receipts](../../apps/intake/README.md), which G2 built as an experiment.

**Settled since, in the design for G3.** Where this guide leaves two ways open or names an inbox that management pulls, these are the choices, and they hold over the text below:

| Left open here | Chosen in |
|---|---|
| The Bridge’s store, and in how many databases | [A PostgreSQL server for each stage](07a-bridge-runtime.md#the-database) |
| Enquiries that are pulled, or live records that stay | [They stay on the Bridge](07a-bridge-runtime.md#who-holds-what). The admin asks for them |
| Policy, pushed or fetched | [Pushed](07a-bridge-runtime.md#the-policy) |
| Two ways to supply a secret | [Typed and sealed, or set on the server](07b-secrets.md) |
| “Test cannot name a Production reference” | The owner decided otherwise: [a person can share a key](07a-bridge-runtime.md#which-key-a-stage-uses) |
| Who hosts members | [The Bridge](07a-bridge-runtime.md#website-accounts), still proposed |

### Who runs what

| Part | Owns | Never holds |
|---|---|---|
| Custom site: the owner’s templates, components and form markup | Page source, design, and the form bindings it declares (form ID, fields, revision) | Secrets, host names, provider choices or a Bridge address |
| Management: admin, API, MCP, worker and PostgreSQL | Content, approval, release records, stage bindings, grants, secret references, the policy the Bridge obeys, and the inbox once pulled and acknowledged | A place in the visitor’s read path. A public page never waits on it. No copy of members that can authorise a request |
| The Bridge | The published pages on one server. Public intake for named forms, receipts and outbox in its own durable store, a signed copy of current policy, and its own keys | A management credential, the release store, any right to edit content or publish |
| The Bridge or an approved independent account runtime, where website members are on | Proposed: member identity, status, revocations and sessions. It is the sole live authority for members, not a decision | A management session, another plugin’s records, or a second copy of the members that anyone else can authorise from |

Visitors do not need management running. The single-server profile runs all of them together and shares one failure domain.

### Release placement

A release carries the built pages and a *binding descriptor* for each form: form ID, pinned revision, field contract and the route or absolute HTTPS action. It carries no secret and no pairing key. The *stage binding* says which Bridge, route and origins serve a stage. It lives in management beside the release pointer and is versioned separately.

Before switching, check in this order: the Bridge is paired for this stage, it holds the pinned form revision and decoder, and its policy is valid. If any check fails, keep the current release live. A binding change that alters an emitted action is a new candidate and is approved like any other. Page source stays the same.

### Stage environment secrets

- **Proposed: names, not values.** A stage declares secret *references*, such as `bridge.pairing` or `email.transactional`, and the capability that uses each. Release output, page source, exports and clones carry the reference names only.
- **Values never travel in a release.** The admin, API, MCP, logs, build output and exports never show one again, and an owner can replace a value, not read it. A server-side value, such as a stage’s webhook signing secret, is supplied in one of two ways, below. Backup of key material follows [recovery](31-recovery.md).
- **Approval is separate from publishing.** Adding a reference, pointing one at a new destination or widening which capability may use it is a stage-binding change. It needs a principal with the service-binding right, bound to that stage and reference. A publishing grant does not include it ([change control](14-services.md#change-control)). Test cannot name a Production reference. Promotion never copies a value or a pairing.
- **Required and missing blocks the switch.** If a release needs a reference and the stage’s runtime has no verified value for it (not provisioned, failed its check or expired), activation is blocked and the current release stays live. The admin names the reference. A pre-provisioned value counts only after a synthetic check shows the runtime can use it. A capability that is optional fails closed on its own, and unrelated features keep working.

**Two ways to supply a server-side secret.** Proposed, and not decided between.

| | Pre-provisioned environment | Provisioned on publish |
|---|---|---|
| How | The operator puts a stage-specific value in the runtime’s environment before the release | After the candidate receives the required approval, management makes a stage-specific value and delivers it to the runtime over the scoped API (`secrets.provision`), out of band, before the switch |
| In the release, page, HTML or build log | Never | Never. The release holds only the reference name |
| Strengths | Works on any host, needs no management channel | No manual step to forget. A fresh value per stage and per first publish |
| Risks | Manual, easy to leave missing or stale, and the admin can only check it by use | Needs a live management channel at publish. A bug could provision the wrong stage, so bind the value to stage, reference and pairing epoch |

Provisioning on publish may create a value only for a reference already approved in the stage binding. Approving a candidate never adds a reference. It is a first issue, not a rotation, and a failed or interrupted delivery leaves the switch blocked, not half done.

### Provisioning and rotation

Proposed. Neither is part of publishing.

1. **Pair.** An operator starts the Bridge on its host with no pairing. It makes its own keys locally and shows a single-use pairing code once. An owner with fresh verification enters the code under Hosting. Management records the pairing ID, stage, public key, epoch and scopes. A synthetic non-delivering receipt proves the route. A second installation cannot claim an existing pairing.
2. **Rotate.** Rotation is its own operation with its own authority and audit entry. It is independent of publishing: it never creates a release or changes a page, and a release is not needed to rotate or to replace a secret first provisioned on publish. Issue the new credential, prove the Bridge accepts it with a synthetic call, then revoke the old one after a short overlap, or at once if compromise is suspected. If the proof fails, the old credential stays valid until it expires and the admin says **Rotation incomplete**. One stage’s rotation does not touch another’s.
3. **Mark the recovery kit stale.** Rotating a backup or data key, or changing a backup destination, makes the [recovery kit](31-recovery.md#independent-review-amendments) stale until a clean-environment test passes, as [23](23-security.md#review-clarifications--23122026) requires.
4. **Revoke.** Emergency revocation stops intake for that stage. It never falls back to another credential or stage.

### Who owns durable data

Decided: PostgreSQL is the installation’s primary database ([direction](../decisions/direction.md#consolidated-decisions--23122026)), which settles management’s store. **Open:** whether the Bridge’s and an account runtime’s stores are PostgreSQL, on which host and storage, and in how many databases. Everything else in this table is proposed.

| Data | Authority | Copy or cache | If it is lost |
|---|---|---|---|
| Content, releases, grants, audit, settings, secret references | Management PostgreSQL | None | Restore from [backup](31-recovery.md) |
| Receipts and outbox, before acknowledgement | The Bridge’s own durable store. PostgreSQL with a volume per stage | None | May be lost unless a [protected-intake policy or backup](31-recovery.md#when-the-bridge-is-lost) holds them |
| Enquiry inbox, after acknowledgement | Management PostgreSQL | The Bridge keeps a copy for bounded retention. It is evidence, not authority | Pull again by receipt ID |
| Policy and revocation | Management | The Bridge holds a signed copy with an expiry. Stale means expired, and it is never renewed locally | Fetch or push again. Intake rules in [23](23-security.md) apply meanwhile |
| Live records a runtime owns: orders, bookings and other plugin records | The runtime that owns them | Management reads and acts through the scoped API and keeps no second authority. Anything it shows is labelled with its age | Restore the runtime from its backup. Until then management shows them unavailable, not last-seen as current |
| Proposed: member identity, status, suspensions, revocations and sessions | The Bridge or approved account runtime, alone | None that can authorise. A claim is a short-lived token, not a copy | Restore from backup with later revocations applied first ([31](31-recovery.md#clean-restore-no-replay)) |
| Plugin entitlements and records, such as course access or order history | The owning plugin | None. The runtime supplies only the member reference and status | Restore with that plugin’s data |
| Rendered pages, search indexes, HTTP and CDN caches | Rebuildable from a release | Cache only | Rebuild. Private output never enters a shared cache |

A cache may speed a read or shorten a lifetime. It never grants authority, confirms a receipt or hides a loss. No mandatory Redis ([22](22-installation.md)).

### How management and the Bridge talk

- **Earlier proposal: pull and acknowledge, for the enquiry inbox.** Management dials out, authenticated, and pulls pending records. It deduplicates by receipt ID, commits locally, then acknowledges. Management becomes the authority and the Bridge keeps evidence. A lost acknowledgement means a harmless second delivery. Downstream effects are keyed by receipt and effect, so a repeat creates no second send.
- **New proposal: a scoped management API on the runtime, for live records.** Orders, bookings and other plugin-owned operational records change after they arrive, so they stay with the runtime that owns them. Management reads and acts on them through the API under the caller’s own permissions, and the runtime checks again and applies each action once by operation ID. A plugin declares which of its record types are inbox (pulled, then owned by management) and which are live. Which type uses which is open. The same API runs the Bridge. Each scope is granted alone and expires: `receipts.read`, `receipts.ack`, `forms.bind`, `policy.publish`, `keys.rotate`, `secrets.provision`, `records.read` and `records.act` (per plugin and collection), `members.manage`, `health.read` and `backup.read`. It is not a general proxy, and the runtime holds no credential that reads or writes content in management. Whether policy is pushed or fetched is open.
- **Idempotency.** The Bridge stores the receipt and its outbox record in one transaction before it confirms. A repeat with the same site, stage, form and attempt key and the same payload returns the original receipt. The same key with another payload is a conflict.

### Website membership

Decided in [16](16-identity.md#website-accounts-without-admin-accounts): members are separate from management accounts, and when a membership check cannot be made, public content keeps working and private features are unavailable. The rest is proposed.

**Proposed: one live authority.** The Bridge, or an approved independent account runtime, would be the sole live authority for member identity, status, suspensions, revocations and sessions. This is a proposal, not a decision. A plugin’s entitlements and records, such as course access or order history, stay with the owning plugin, which checks its own operation from the member reference and the member’s current status ([16](16-identity.md#website-accounts-without-admin-accounts)). Management holds no copy that can authorise a request, and nothing is replicated between two authorities. Owners and plugins administer members through `members.manage`, and the runtime applies and records each change. A sign-in proves who someone is, not what they may do now, so the runtime decides each protected request from its current record.

**Disconnected sign-in.** While cut off from management, the runtime admits a sign-in or a protected request only under current independent authorisation: its own live record shows the member active, and unexpired owner policy permits member sign-in while disconnected. The default is not permitted, as for forms in [Outages](#outages). A claim, cookie or token issued earlier is never enough alone. Honour it only within its short expiry, with revocation rechecked on each request. If current authorisation cannot be shown, protected features are unavailable and public content works.

**Open.** Whether the Bridge or a separate account runtime hosts members, and how the owner sees member state when it is unreachable. A restore of a member store applies later revocations before it reopens ([31](31-recovery.md#clean-restore-no-replay)). Neither is decided.

### What is built and checked

“Checked” means a check passed on one Linux computer with synthetic data. Neither slice of G1 is accepted, and a passing check is not acceptance.

| Claim | Status | Evidence |
|---|---|---|
| PostgreSQL holds drafts, grants and edit receipts | Built, checked | [Storage contract](../../internal/persistence/README.md#storage-contract) |
| An edit receipt gives the same answer on retry, after PostgreSQL restarts and after a later undo. This is not a visitor form receipt | Built, checked | [G1A evidence](../evidence/g1a/README.md#dates-and-the-field-sheet), last row |
| A published page loads with management and PostgreSQL stopped | Built, checked | [G1B evidence](../evidence/g1b/README.md#item-5--without-the-workbench-and-back-again) |
| Secrets are made on the computer at first start, and an agent’s token is stored only as a hash | Built | [Setup](../setup.md#what-is-kept-and-who-can-read-it) and the [server guide](../../apps/server/README.md#issue-list-and-end) |
| A missing or mismatched volume stops the start and nothing is replaced | Built, checked | [Setup](../setup.md#if-a-volume-is-missing) and its [Docker check](../setup.md#what-was-tried-and-what-wasnt) |
| Backup and restore | Not built | [Setup](../setup.md#if-a-volume-is-missing): “There is no backup command yet” |
| Receipts kept as files before the answer, one for each attempt, fetched and marked by management, with a policy that runs out. Made-up submissions only, off unless started, unsigned and unpaired | Built, checked | [Receipts](../../apps/intake/README.md#what-was-tried), cases A to F |
| A live side for each stage with a database of its own, paired by itself on one server, signed calls for its status and for a policy that runs out. An emptied or older database is noticed. Nothing is open yet | Built, checked | [The Bridge’s live side](../../apps/bridge/README.md#what-was-tried) |
| Secrets for each stage, sealed in the browser, used by name and never read back, explicit re-entry at a single destination, and values from the server. Nothing needs one yet | Built and checked with made-up values in [Chromium](../../apps/server/browser/secrets.check.ts) | [Secrets](../../apps/bridge/README.md#secrets), [the admin server’s part](../../apps/server/README.md#keys-for-services) |
| Real forms, pairing again, new keys for a stage, a member store, restore and high availability | Not built. [What G3 builds](07d-what-g3-builds.md) says which come first | The search below |

Repeat the search from the repository root. No output and exit 1 means those names are not used in these paths. It does not prove nothing is built: code can use other words, sit on another branch or live outside this tree. Output means someone has started, so read it and update this table. An earlier version of this table searched before the receipts were on `main`.

```sh
git grep -n -i -E 'outbox|backup\.read' -- apps internal projects tools compose.yaml Dockerfile ':!*.md'
```

## Outages

“Disconnected” means the Bridge cannot get fresh, authenticated policy from management. A stopped management server, a stopped database and a broken link look the same from the Bridge. It does not mean the Bridge has no internet: [23](23-security.md#confirmed-product-decisions--23122026) says offline internet access alone is not a policy outage.

**Disconnected policy.** Decided in 23, with proposed mechanisms. The default is no new writes while disconnected. An owner may designate named low-risk forms as eligible, each with a short, finite, configurable window under authenticated, versioned, expiring policy. The Bridge never renews it locally. A revocation it already holds applies at once. One made while it is cut off takes effect when it arrives or at expiry, whichever is first, and the admin shows the longest possible delay. High-risk writes and external effects always need current authority. At expiry the Bridge rejects new intake clearly and keeps committed receipts and safe retries.

| What fails | Pages | New enquiries | What to know afterwards |
|---|---|---|---|
| Management stopped, or the Bridge cannot reach it | Served from the active release | Default form: refused clearly, no receipt. Eligible form: accepted until its window ends, then refused. High-risk writes and external effects: refused | Management pulls, deduplicates by receipt ID and acknowledges on return. A revocation made meanwhile applies at expiry at the latest. Member sign-in follows the [disconnected sign-in rule](#website-membership) |
| Management’s PostgreSQL stopped | Served, if delivery does not depend on it | As above. A co-hosted handler stops, so it is not independent | Admin saves fail and policy cannot be renewed. Intake follows the row above |
| The Bridge has no internet but reaches management | Served | Accepted. Sends wait in the outbox | Not a policy outage. A receipt means stored, not delivered |
| An email or analytics provider is down | Served | Accepted. The outbox holds | Never switch provider automatically. An unknown send is reconciled, not replayed |
| The Bridge is stopped or unreachable | Served | The native form shows a failure. No success message. Nothing is stored | Committed receipts remain in its store unless the store is lost or damaged. An attempt in flight is unknown, so flag possible duplicates, not silently merge |
| The Bridge’s storage is full | Served | Refused before confirming. A bounded queue pushes back | Stored records can still be read, so pull and acknowledge can continue. The admin shows headroom |
| The Bridge’s storage is unavailable or damaged | Served | Refused. No confirmation | Stored records may be unreadable, so pulls fail and what they held is unknown until the store is recovered or restored |
| Object storage is down | A self-contained release loads. One that needs the store may not | Unaffected, except attachments, which are refused rather than half stored | New releases are blocked |
| One host holds both Bridge and management, and is lost | Unavailable unless delivery is elsewhere | Unavailable | Anything accepted since the last independent copy may be lost. How much is unknown until recovery. A management-server copy on that host does not help ([31](31-recovery.md#when-the-bridge-is-lost)) |
| The Bridge host is lost and management survives | Served | Refused until a Bridge is paired again | Possible gap: receipts accepted since the last pull and backup. Its size is unknown until a restore shows what the last set held ([31](31-recovery.md#when-the-bridge-is-lost)) |

**High availability is optional and not decided.** A second Bridge for one stage needs a single intake authority, a fencing token and a store with one writer. A standby that confirms from a stale copy can duplicate or lose receipts. It is no dependency of G1 to G3, and one VPS stays one failure domain. To earn it, kill the primary during an accept and show one record, one writer and a truthful receipt.

## Scope and proof

Start with the pages and forms on one server, not a universal edge runtime. The Bridge serves pages that were drawn when they were published. It is not a replacement for the Node reference renderer. Keep the delivery contract independent of Astro and Cloudflare. The first managed profile must work self-hosted. No plugin runtime in G1.

Proposed G3 check, corrected 25/12/2026. The earlier wording stopped management and accepted an enquiry without saying which authority allowed it. That contradicted the default of no disconnected writes in [23](23-security.md#confirmed-product-decisions--23122026). It now tests the refusal and the permitted case. The [roadmap](../roadmap.md) G3 row is unchanged.

Use the exact same page source on both server and file-only hosts. Verify generated actions, native submission with scripts disabled, local preview isolation, indirect component discovery, a newly enabled form on a content-only edit, missing destination and safe rollback. Then run the outage cases below. No real customer data or external sends.

**Reproduce with synthetic data.** None has been run on a Bridge. [The receipts](../../apps/intake/README.md#what-was-tried) passed an earlier draft of these cases. Use a disposable installation with the Bridge and management on separate volumes and a network with no outbound access, as in [setup](../setup.md#what-was-tried-and-what-wasnt). Stage `test`. Form `synthetic-enquiry` is designated eligible with a 120-second window. Form `synthetic-default` is not. Attempt keys are `syn-a1`, `syn-b1` and so on, and payloads read `Synthetic 001`. Email goes to the local capture inbox. Record the exact head, date, what was observed and what was not checked.

| Case | Do | Expect |
|---|---|---|
| A · Default refuses | Stop management. Submit `synthetic-default` with `syn-a1` | A clear refusal, no receipt and no success page. Pages still load. After management restarts, the same submission gives one receipt |
| B · Eligible, inside the window | Stop management. Submit `synthetic-enquiry` with `syn-b1`. Restart the Bridge process. Start management and drop the first acknowledgement. Reconnect twice | One receipt, one management record, one outbox intent and zero real sends. The Bridge keeps its copy |
| C · Window ends | Keep management stopped past 120 seconds. Submit `syn-b2`. Retry `syn-b1` with the same payload | `syn-b2` is refused clearly. `syn-b1` returns its original receipt |
| D · Revoked while cut off | With the link cut, revoke eligibility in management. Submit inside and after the window | The admin showed the longest delay beforehand. Nothing is accepted after the revocation arrives or the window ends. Reconnect: what was accepted is kept, listed and reconciled, not discarded |
| E · Storage fails | Make the Bridge’s store read-only. Submit `synthetic-enquiry` | No success message and no receipt. A visible failure. Pages load |
| F · Wrong stage | Submit from Test while declaring Production | Rejected, with no read of Production data and no receipt in either store |
