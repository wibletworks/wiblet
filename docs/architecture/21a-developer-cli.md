# 21a · Wiblet CLI: building and operating a site

G0 product and interface proposal · not an installed executable. Since 25/12/2026 there is [a small package for a site’s developer](../../tools/site-package/README.md), with `preview`, `check` and `name` and nothing else of this. Companion to [operations](13-operations.md), [SDK](15-sdk-library.md) and [source ownership](21-source.md). Names are proposed; no framework, package manager, hosting provider or service is required by this decision.

## Product promise

A developer can clone a site, understand how it works, change it, reproduce a fault and submit a review without opening the admin. A plugin author can prove an extension works on a clean installation. An external agent can do the same permitted work using explicit inputs. An editor never needs a terminal. No embedded AI, second permission system, alternate release path or terminal-only site features.

Borrow the short feedback loop of the [Convex CLI](https://docs.convex.dev/cli) and its [local development option](https://docs.convex.dev/cli/local-deployments). Deliberately separate watching local files from writing to a shared installation. Saving a component should update the browser, not everyone else’s workspace.

## The first ten minutes

New project: `wiblet init gallery` creates a neutral local starter, locked tool requirements, editor and developer guides, a shell, a template, a bespoke page, synthetic content and tests. No account or network with a preinstalled starter. Show proposed files first on an existing directory; never overwrite unrelated work. An existing checkout skips init. Use the project-pinned CLI in scripts and CI; a global launcher reports incompatible versions instead of silently downloading executable code.

```sh
cd gallery
wiblet dev
```

In a second terminal, while the preview stays open:

```sh
wiblet inspect page /visit
wiblet create component opening-hours
wiblet create page late-night --shell default
wiblet docs search "opening hours"
wiblet check --changed
```

The developer edits the generated page to use the component. The preview reloads and diagnostics name the file, line, affected route, cause and fix. A route declared locally is a proposal, not a remote page. Example output, not a benchmark:

```text
Gallery · local fixtures · no remote writes
Preview   http://127.0.0.1:4321/late-night
Changed   components/opening-hours
Affected  /visit, /late-night
Warning   /late-night has no search description. See: wiblet docs show seo.page
```

To work with an existing installation:

```sh
wiblet login --profile studio --url https://cms.example.org
wiblet link --profile studio --site gallery --workspace shared
wiblet status
wiblet dev --linked
```

Assign a free loopback port per worktree and print the URL. If an explicitly requested port is busy, name the conflict and stop. Login uses the owner's installation, not a Wiblet account. Support browser sign-in with a device or headless alternative when allowed. Link validates identity and saves a per-worktree binding outside tracked source. Never create a site, change a remote, download a database or start a deployment as a side effect. Logout revokes the session where possible and clears corresponding local credentials and private caches; report incomplete revocation.

## Target and trust model

- `status` shows principal, installation fingerprint, site, workspace, source base and local modifications, fixture or authorised data mode, last sync and whether any remote writes are armed. Distinguish the branch, workspace, stage and release. Stage is not inferred from a branch name.
- `--profile`, `--site`, `--workspace` select an explicit target. Otherwise use the verified worktree link for interactive work. On disagreement stop and offer relink, never merge partial targets or select the last site used. No repository file can select a credential or redirect authenticated traffic. `workspace switch` affects this worktree only; existing watches pause rather than retarget. Production has no implicit default.
- Scripts supply the complete applicable target, or an immutable verified target reference via `--target`, plus explicit `--stage` for stage operations. Bind automation identities to allowed targets. Missing choices fail before a write. Local-only checks require neither login nor a target. Credentials live in an OS credential store or an ephemeral CI secret channel, not argv, tracked files, URLs or logs.
- A linked local preview reads only authorised, explicitly selected draft projections through a broker. Fixtures remain the default. A new checkout cannot run code just because it was linked: inspect declarative manifests first, require trust for executable code, separate renderer from connector, credentials and privileged operations. Untrusted previews get isolated fixtures, no secrets, no outbound network and no admin origin. Refuse if isolation cannot be provided. Restrict remote data to approved code and purge private caches on loss of access. Never automatically download all customer data.
- `--offline` denies network and uses bundled fixtures or a reviewed public snapshot. No offline remote write queue. On connection loss stop private reads, indicate stale state, offer fixture mode, and preserve local edits. Never substitute Live. Reconnect validates identity, permissions, target and revision before continuing.

## Command map

Prefix every command with `wiblet`. A slash-separated list below denotes alternative verbs, not literal syntax. Local tools own files and developer processes. Reads and writes on an installation are adapters over registered operations. A command can contain several steps but must disclose each effect. “Later” is sequencing, not a commitment to ship every shortcut.

| Group | Proposed verbs or invocation | Behaviour and boundary |
|---|---|---|
| Setup | `init`, `login`, `logout`, `link`, `unlink`, `status`, `doctor`, `version` | Check tooling, permissions, source, storage and connectivity. Diagnosis is read-only; no implicit repair. |
| Develop | `dev`, `inspect`, `check`, `test`, `build` | Local preview, dependency graph, validation, tests and local artefacts. No deployment. |
| Create | `create page/template/shell/component/island/plugin` | Generate editable site-owned source, relevant contracts, examples, tests and guides. `--dry-run` lists files. |
| Library | `component list/add/diff`, `globals list/explain`, `types generate/check` | Copy reviewed components into site source, preserve local edits. Explain defaults and overrides. Never auto-upgrade copied source. |
| Data | `schema diff/plan`, `fixtures create/load/reset/capture`, `content list/get/diff/propose` | Show breaking changes and affected uses. Reset only disposable local fixtures. Proposals are revision-checked. No direct DB access. |
| Media | `media search/upload/status/resume`, later `media sync/watch` | Library references, not Git binaries. No implicit replacement or deletion. |
| Extensions | `plugin inspect/test/pack/plan/submit`, `service list/test` | Contract testing, local packages, review requests and simulated providers. No install by running dev. |
| Help | `docs search/show/check`, `operations list/describe/call` | Version-matched guides, schema discovery, examples and public actions from installed plugins. |
| Collaboration | `workspace list/switch/create`, `task show/claim`, `comment reply`, `changes diff/propose/status` | Separate local context switches from remote work. Assignment does not extend access. |
| Delivery | `preview create/status/revoke`, `release plan/compare/approve/publish/rollback`, `export deployment/source` | Private shared review, immutable releases and separately authorised exports. No deployment from a mutable branch. |
| Debugging | `logs`, `trace`, `events tail`, `workflow simulate`, `bridge status`, `jobs status/wait/cancel`, `receipts get` | Filtered diagnostics, safe simulation, resumable long jobs and recovery of uncertain outcomes. |

## The daily loop

`dev` binds to loopback. Watch relevant source, contracts, docs and fixtures, not the entire home directory. Debounce writes, cancel superseded builds and never let an older result replace a newer one. Refresh styles and affected pages; reload the shell when necessary. Keep the last good preview explicitly marked stale on error. Never present stale output as a passing check. Ctrl-C closes listeners and reports outstanding remote jobs, not a fictitious rollback.

- **Follow a page:** `inspect page /visit` traces route → page/template → shell → components → global values → media → plugin contracts → live capabilities. Report file locations and where to change a value. `globals explain brand.primary` shows declaration, fallback, effective override and affected consumers. `inspect component opening-hours` runs the reverse lookup. Hide restricted dependencies; no inferred names or counts.
- **See the impact:** `check --changed` computes transitive consumers against a named or shown base, including untracked intended source. Unknown dependencies require a full check. Validate types, routes, aliases, links, SEO, accessible names, island fallbacks, package contracts and guides. Label warnings, errors and checks not run separately. Never promise a ranking or complete accessibility audit. `check --strict` fails on required checks skipped. Run a complete check for a release.
- **Test real behaviour safely:** preview narrow viewports, empty/long text, missing optional providers, JS disabled and Bridge unavailable using repeatable fixtures. A local form writes to a disposable inbox; email goes to a capture sink, analytics to a local event log. No production calls or customer messages. Distinguish simulated results from provider verification. No Bridge placement annotations in page code.
- **Types:** generate editor autocomplete for page fields, components, globals, media, events and service contracts. Refresh generated files atomically when contracts change. Separate browser-safe types from private tooling types. `types check` compares deterministic output against the selected schema and lock without writing. Report incompatible CLI, SDK, plugin and server versions with a migration guide; no silent upgrades.
- **Local build:** `build` produces an isolated output directory and coverage report for routes, HTML, assets, islands, runtime needs and missing inputs. No private source, credentials or preview data in release output. Fixture builds are visibly non-publishable. `export deployment` takes an authorised frozen release and includes required public files and hosting instructions, not the whole media library. `export source` follows repository access and retention rules.

## Editor, preview and component tools

Approved long-term product scope: Language Server, DevTools and Playground. Delivery order, command names and implementation are proposals. None blocks the first CLI loop or changes the G0 gate.

Build one permission-filtered project index for CLI inspection, editor navigation, rendered-element tracing and fixture discovery. Reuse the SDK contracts. Bind results to the worktree, target, access scope and source/content revisions. Discard stale mappings on context changes. No extra project configuration for ordinary components.

- **Wiblet Language Server:** use the Language Server Protocol for completion, hover guides, diagnostics, definitions and references across templates, components, globals, media and plugins. Extend existing language tooling rather than replacing it. Work offline on local declarations and public snapshots. Never execute project code just to open a file. Verify that renaming a global highlights affected references and links to its declaration without exposing private names.
- **Wiblet DevTools:** opt-in local preview inspector, not a page builder. Select an element by pointer or keyboard to trace its component, template, content binding, media and inherited styles. Distinguish changing one placement from changing a shared component. Offer an explicit jump to authorised source or the relevant admin field, not inline mutation. Map opaque render IDs through the local broker; allow only verified in-worktree editor destinations. On missing or stale provenance show unavailable rather than guessing. Test shared components with distinct bindings. Inspect public output for leaked inspector code, internal paths and private mappings; fail release checks on leakage.
- **Wiblet Playground:** run components, shells, templates and plugin UI in isolation using the same renderer, global values and deterministic fixtures as the website. Switch viewport, empty or long content, missing media, denied access and service failures. Start with local fixtures; use the lab for service-dependent cases. Never send real effects. Save reusable scenarios as reviewed test source, not production content. Verify that the same scenario reproduces in CLI tests and that the real page still works in context.

Claude review adopted: isolate the inspector from site and plugin scripts. Only the trusted inspector may request a lookup or editor jump, with a session credential unavailable to page scripts and a deliberate user action. Test forged page messages and expired sessions; neither may disclose a mapping or open a file.

Acceptance walkthrough: select a card in DevTools, jump to its definition, find other uses in the editor, reproduce a long-title overflow in Playground, then run the saved regression through `wiblet test`. No edits to shared content, no production access and no separate set of component definitions.

## Local lab and reproducible faults

Start lightweight. Plain `dev` runs the renderer with fixtures and stub services, not a full server stack. `wiblet dev --lab --plugin ./plugins/enquiries` starts an isolated disposable installation with a local admin, operation registry, test identities, storage, Bridge simulator, inbox and capture sinks. Use pinned local dependencies. Report missing prerequisites and explicit setup steps rather than provisioning infrastructure silently. `plugin test` uses a fresh lab per suite. No hosted account, real credentials, external effects or dependency on the linked site. Lab data persists only for the session unless explicitly saved as synthetic fixtures. Reset requires a confirmed lab identity and cannot resolve a remote target.

Later, `fixtures capture /visit` proposes a minimal reproducible dataset. Require separate export permission. Show a field inventory, substitute synthetic values server-side by default and omit secrets, submissions, contact data and unrelated routes. Block unsupported redaction. Keep approved snapshots encrypted outside Git with expiry and revalidation; restricted snapshots require online authorisation, not offline fallback. Report what could not be reproduced. Test that a private field does not reach the fixture, logs, bundle or browser types.

`create component` makes new source; `component add` copies an existing library item. `receipts get` verifies one operation; `trace` follows related steps. These are distinct jobs, not aliases.

## Personal Development Bridges

**Future requirement.** The [owner’s decision](../decisions/direction.md#personal-development-bridges--25122026) lets developers test a real local Bridge with their existing Wiblet admin. The `wiblet dev` commands under “Try a change” are proposals and do not run today. Plain `wiblet dev` keeps its lightweight preview. The disposable lab above remains available in the design for work without a management server.

### Check a synthetic plan offline

From this checkout with Node 24, compare a developer’s request with a simulated owner decision. Use only invented identifiers and fingerprints. The [example](../../tools/personal-bridge-example.json) contains both sides so you can rehearse a refusal without an installation.

```sh
node tools/personal-bridge-plan.mts - < tools/personal-bridge-example.json
```

Expect one JSON object with `format: 1`, `ok: true`, `status: "review_matches"` and **`canPair: false`**. Change only the first epoch to 2 in a copy and run it again. Expect `changed_request` and exit 4. Discard the copy to reset. The [checker](../../internal/bridge/personal-plan.ts) takes parsed JSON and returns the same typed `PersonalStatus`. Run `node --test apps/bridge/test/personal-plan.test.ts` for cross-stage refusals and the stdin exercise.

- Format 1 accepts exactly the example fields. Use plain ASCII strings and decimal integers as shown. Duplicate keys, escape spellings and exponent notation fail closed. Use lowercase slugs for installation, site and people, a personal ID of `dev-` plus 4–32 lowercase hex digits, a positive integer pairing epoch and two lowercase SHA-256 digests. The build digest stands for a proposed manifest. No files or signatures are verified. Only synthetic preview is in scope.
- Model the owner inspecting the entire request and recording an independent copy, a different owner ID, decision and expiry in Unix milliseconds. Use `review: null` while awaiting review. Exit 3 means `owner_required` or `revoked`. Stop and ask the owner. Exit 4 means `expired` or `changed_request`. Compare again and seek a fresh decision. Exit 2 means `invalid_plan`. Check the schema, Dev scope and input size (16,384 UTF-16 units maximum). Exit 0 means the records match.
- The proposed destination for management is a literal private RFC 1918 IPv4 HTTPS origin on default port 443, without a path. The output calls for mutual TLS and loopback preview. This checks syntax only. It cannot establish reachability, identity or who controls that address. Stay on local fixtures when a private path is unavailable.
- Runtime, data volume and credential names derive from installation, site, developer, personal Dev ID and device. A new epoch changes the key namespace while preserving the data name. Names use a 128-bit digest prefix and fit within 63 ASCII bytes including the epoch suffix. Discard earlier offline names and regenerate the plan. These are proposed names only. The checker creates nothing, contacts no host and accepts no storage, route or credential overrides.

Both records are untrusted. A match never proves approval, revocation freshness or permission. This local comparison has no management operation, API or MCP grant. Editors see no shared change. The existing `wiblet bridge` reports shared stages and `wiblet preview` renders a project. Neither pairs a personal device. Real pairing still needs owner authentication, a device registry, isolated services and keys, authenticated transport, expiry and revocation checks on both sides, plus equivalent scoped API and MCP access before use.

### Review and confirm a synthetic request

Use Node 24 from the repository root. These exercises use one process with disposable signing keys and an in-memory registry. They never contact the proposed private origin. Every successful result keeps `canPair` false.

1. Run `node tools/personal-review.mts --confirm`. Compare the request, receipt, expiry, Dev environment, device and both proposed TLS public key fingerprints. The host supplies the binding and fingerprints independently of the proposed address.
2. As the synthetic owner, enter `approve` to sign this exact request and private preview manifest. Enter `revoke` instead to withdraw it. The owner signature by itself cannot stage the plan.
3. As the synthetic developer, compare the decision digest and enter `confirm` followed by a space and its first twelve characters. The tool signs the same manifest separately as developer and device and checks fresh signed status. Alternatively enter `revoke` to withdraw before confirmation. Expect `staged` with `active` false or `revoked`. The tool creates no persistent admission, keys, storage or listener. Starting again always creates a fresh binding.
4. Exit 0 means the selected exercise completed. Exit 1 means verification failed. Exit 2 means cancellation, timeout after five minutes, incorrect input or unsupported arguments. Do not supply real keys or installation data.

For request review alone run `node tools/personal-review.mts` and enter `approve` or `revoke`. For a separate storage check use `--exercise`. Approval there runs a fixed offline worker with temporary synthetic storage and a throwaway key. Expect `removed` and the same receipt after cleanup. Withdrawal skips the worker. Forced termination can leave a private `personal-dev-` temporary directory. Verify its origin before cleanup.

The [host contract](../../internal/bridge/personal-host.ts) accepts canonical signed inputs and keeps one admission for one epoch. It checks role-specific proofs, rejects changed pins, and refuses later confirmation after withdrawal, disablement or observed expiry. Real admission history, authority after restart, separate devices, authenticated transport and provisioning remain unproven. The [review verifier](../../internal/bridge/personal-review.ts) accepts an explicit, exact-scope grant for request or status only. No installed key, management route or MCP inventory changes here. Installed owner approval needs the same business authorization for the owner and their current creator-bound Full Owner key. Developer and device confirmation still require independent evidence.

Run `node --test apps/bridge/test/personal-plan.test.ts apps/bridge/test/personal-review.test.ts` for the offline checks. A normal installed join needs independent review of a separate sealed profile. The earlier `reserved17-personal` profile at `eb2f027f` requires its exact signed parent, a fresh private export, pinned dependencies, separate management, Test and Production databases, synthetic MFA identities and a new single-use allocation. Its witness must cover the enrolled identity, request, approval, loopback mutual TLS, confirmation, withdrawal and unchanged stage state. A new integrated tree requires fresh pins and review. This checkout cannot authorize that run.

### Personal lifecycle adapter

The [typed CLI adapter](../../internal/bridge/personal-lifecycle.ts) takes arguments after `wiblet dev`. The commands below show the intended syntax. The installed executable still needs a dispatcher and a private runtime driver. The focused tests call `personalLifecycle(...).cli(argv)` with a synthetic driver. No installed pairing or live preview is claimed.

- Review the installation, device, build, environment, expiry and pins before confirming. Supply the exact approved decision digest from the trusted host. The controller checks the digest against the manifest and signed request receipt. A digest alone gives no authority. The installed driver must verify fresh management admission and mutual device proof, protocol and runtime compatibility, package hashes and isolated storage before effects, and enforce expiry and revocation while running.
- Choose `--stage dev` and the exact personal ID every time. The adapter rejects missing or duplicate options, other stages and credential overrides. It derives private names from the plan and allows only synthetic fixtures, local capture and loopback preview. It sends no input keys or private addresses to the runtime. A session returns a preview only after its identity, stable port, health and current admission pass.
- Stop retains the database identity. Reconnect opens that identity only. If a pairing outcome is uncertain, reconcile with the host before retrying. If cleanup fails, retry stop. The host must close any partial resources when opening fails and call `disconnect()` when authority or connectivity is lost. This controller holds state in memory. Durable recovery, independent process supervision and installed API and MCP parity remain integration work.
- For **shared external services only**, separate credentials are the default. The [owner decision](../decisions/direction.md) permits explicit reuse for one named connection and destination. The adapter supplies a warning and a confirmation plan. Reuse can affect real Production orders or consume quota. A verified owner must supply the value again and the service must seal it separately for the destination. The plan grants no access. There is no Production lookup, automatic propagation, or reuse of pairing, signing, database or sealing keys.

### Accept a fresh private connection

The [control adapter](../../internal/bridge/personal-control.ts) connects the local lifecycle to an existing authenticated TLS stream. This is a host integration contract. The packaged CLI still checks files offline. Do not point it at a production installation.

1. Run `wiblet-dev bridge plan --json` in the clean fixture project. The host passes the successful envelope’s `result` to `controlledPersonal(...).cli(argv, { socket, plan })` for start and reconnect. Use arguments after `dev` as shown below. Missing prerequisites, a changed build or a different stage fail closed. The plan alone cannot grant access or establish source freshness.
2. After independent owner approval and developer and device confirmation, the host supplies the exact manifest, decision digest and enrolled public keys. On each end, the trusted authority callback must return the **current authorized decision digest** or null. A stale cached approval is insufficient. Scope the callback to the current installation, user, device, epoch, runtime and approved build. Preserve all existing driver checks.
3. The transport owner supplies a dedicated new mutual TLS 1.3 stream at each end. Verify the configured private route, certificate chain and endpoint identity before handing it over. Never dial the proposal address automatically. The caller owns unused streams on preflight rejection. Management calls `acceptPersonalControl` with role `management` and closes its handle on withdrawal. The device adapter takes the other side. Each verifies both certificate pins and a fresh Ed25519 role proof bound to this connection’s TLS exporter and the decision. Resumption and socket reuse are refused.
4. After the five-second handshake window the stream carries no application commands. Extra bytes, disconnection or failed admission checks end the session. While connected each end rechecks admission once a second. The runtime still enforces expiry independently. Reconnect with a fresh stream, current proof and the retained database. Nothing is queued for a shared stage.

Run the focused tests above with Node 24. They exercise the actual CLI plan against an isolated temporary project, signed decisions, duplex streams, idle withdrawal, lost connections and retained database checks. Certificate, TLS exporter and runtime behavior are simulated. Independent acceptance still requires a sealed installation, actual mutual TLS, fresh MFA sessions, separate private storage, worker shutdown evidence and unchanged shared stages. The adapter adds no management route or agent permission.

### Review the loopback transport fixture

The [transport host](../../internal/bridge/personal-transport.ts) exposes `mountPersonalControl(endpoint)` and `personalDispatch(endpoint, proposal, driver, route)`. The mount creates one dedicated loopback TLS listener for one enrollment. The device host supplies a separately enrolled literal management IP and port. Only IPv4 loopback on an unprivileged port or a private RFC 1918 address on 443 qualifies. No URL, DNS, discovery or route fallback is accepted. A private network ingress is separate work. The fixture uses loopback exclusively.

For the CLI integrator, pass the successful plan’s `result` and an argument array such as `['--target', decision, 'start', '--bridge', '--stage', 'dev', '--environment', 'dev-7f32']` to the returned dispatcher. The target is the complete approved decision digest from management. For reconnect replace `start --bridge` with `reconnect` and supply a fresh plan. Status and stop use the same explicit target, stage and environment without a plan. The dispatcher checks the enrolled endpoint, signed decision, TLS 1.3 authorization, pins, dedicated ALPN and fresh connection proofs. The host owns cleanup of its mount. This interface is separate from the packaged commands.

The [manual fixture](../../apps/bridge/test/personal-mtls.check.ts) runs outside test discovery. From the reviewed worktree root on the pinned arm64 Mac, run the offline check first. It compares tracked source with the supplied tree and checks the Node and OpenSSL binaries. It never starts the transport.

```sh
env -i HOME="$HOME" PATH=/usr/bin:/bin /opt/homebrew/opt/node@24/bin/node apps/bridge/test/personal-mtls.check.ts --check "$TREE"
```

Only the coordinator can allocate a run after independent review. Require a clean signed source commit and a signed allocation commit with the source as its sole parent, identical tree and message `personal-mtls-v1 HEAD TREE START END`. Use full object IDs and Unix seconds, at most ten minutes apart, with at least 90 seconds remaining. Replace `--check "$TREE"` above with `--allocated-personal-mtls "$TREE" "$ALLOCATION"`. Never reuse a grant. The empty private marker at `/private/tmp/wiblet-personal-used-ALLOCATION` records consumption. The 40-second watchdog fails closed. On interruption inspect only that run’s private directory and confirm process and listener cleanup before releasing the slot.

During the run, independently observe the dedicated loopback control listener, one synthetic preview worker at a time, two clean worker exits, listener closure and removal of the private scratch directory. Expect one retained private identity, two different TLS sessions, an HTTP fixture read after each launch, and denial after withdrawal. The fixture generates disposable one-day server and client certificates, performs real mutual TLS and checks actual preview worker shutdown. The CLI plan is generated by the checkout executable. Authority is an in-memory signed registry, storage is a private identity file and the page is fixed synthetic text. This exercise excludes installed login, PostgreSQL, Keeper, shared stage comparisons, packaged dispatch and cross-machine access. It cannot establish those acceptance criteria.

### Verified transport scope

An independent allocated run of signed source `59260cd707fe28ffbdf2368ff513cefcfef687e5`, tree `88e4de6ade6577567ec615a9ce1a0dfc95ecbf73`, passed loopback mutual TLS, preview worker startup and shutdown, reconnect, withdrawal and cleanup. Independent inventory verification found all 610 entries unchanged. The run used a synthetic in-memory authority and a retained file identity. Installed authentication, PostgreSQL, packaged CLI dispatch and a cross-machine connection remain unverified by that run.

### Try a change

After linking the worktree, a developer could request a personal environment called “Gallery enquiries”. The owner would see the developer, site, device fingerprint, requested capabilities and expiry before granting access. The admin would assign a unique environment ID such as `dev-7f32`. A second developer could use the same display name and would receive a different ID. The shared Development stage would keep its own address, pairing and release.

```sh
wiblet dev start --bridge --stage dev --environment dev-7f32
wiblet dev status --stage dev --environment dev-7f32
wiblet dev test --stage dev --environment dev-7f32 --plugin ./plugins/enquiries
wiblet dev stop --stage dev --environment dev-7f32
wiblet dev reconnect --stage dev --environment dev-7f32
```

- **Start** would verify the linked installation and owner grant, pair the device once, then show the environment ID, build, fixture set, expiry and loopback preview URL. Change a local page or form setting and preview the resulting build here. Saving a file cannot change the shared workspace or deploy a release.
- **Test** remains a proposal outside the lifecycle adapter. It would run the enquiries plugin against synthetic visitors and a local mail capture service. Submit a form twice with the same attempt key and expect one receipt and one captured message. Disable the form in the local configuration and check that a new attempt is refused. Keep visitor records, messages and diagnostics local.
- **Stop** would end this environment’s processes, listener and session while retaining its local state. **Reconnect** would reopen that same environment only after the admin verifies the binding, grant, versions and build again. A missing database, changed device or expired grant must stop the operation. Never silently create a replacement or fall back to shared Development.

### Scope and connection

Bind each signed request and response to the installation, site, Development stage, personal environment ID, device and pairing epoch. Give the developer only the owner-approved operations for that environment. Check scope, expiry, freshness and revocation at the admin and Bridge. Show the owner active devices and expiry and let them revoke any one pairing. On disconnect pause managed work, discard expired access and offer standalone fixtures. Queue no remote writes. Reconnection cannot revive revoked authority. The grant confers no permission to publish elsewhere, approve changes, modify shared policy or read another environment’s data.

Run a separate local PostgreSQL server and volume, Keeper, Live, page server and isolated plugin runtime with private storage, network, generated keys and test credentials. Use synthetic fixtures and captured effects by default. Never import Test or Production records or keys into this workflow. Plugins cannot see the management credentials. Pin site and configuration builds, plugin packages and dependencies by digest. Pin the runtime and check protocol, API versions and requested capabilities before activating a build. A local edit produces a new digest. Refuse incompatible versions, changed artifacts and unapproved capabilities before running code. Use the ordinary approval process to propose changes for another stage.

Where privately reachable, the management server would contact the Bridge over mutually authenticated private HTTPS with an explicitly configured endpoint. Keep the preview on loopback. Never quietly open a public port or forward a router port. Behind NAT, a Bridge-initiated authenticated session to management is an option to evaluate. Until a private path is available, explain the limitation and offer local fixtures. No relay or cloud service is assumed.

### Could Tailcat help behind a router?

Possibly, for the private management link to a personal or separately hosted Bridge. This is a research candidate only. No provider has been selected and no adapter has been built or tested. [Tailscale’s introduction](https://tailscale.com/blog/tailcat) and the [Tailcat project](https://github.com/tailscale/tailcat) describe an accountless userspace WireGuard connection. It uses a DERP server for initial rendezvous, tries a direct path through NAT and can relay encrypted traffic through DERP if the direct path fails. Hosted relays have bandwidth limits. Running a private relay adds hosting cost and maintenance. Keep direct private HTTPS available independently so Wiblet installations can operate without a relay.

An optional adapter would map only the designated management socket or loopback port. Require an explicit peer key allowlist and Wiblet’s own signed pairing, stage and environment checks, permissions, expiry and revocation. A Tailcat address alone grants no access. Never expose an admin port publicly, open router ports or route public Production visitors through this management connection.

Before considering adoption, run a time-limited trial with synthetic fixtures on two machines behind NAT. Verify the permitted admin can reach only its paired environment. Refuse unknown and revoked clients, including after disconnect and reconnect. Check that switching stage or personal environment IDs fails. Simulate a DERP outage during initial connection and after a direct path forms. Record which sessions survive and require failures to leave no public listener, unexpected relay, data leak or fallback to another stage.

### Cost and acceptance checks

Each active environment costs local CPU, memory and disk for a database, runtimes, builds and fixtures. Show prerequisites, expected storage and resource limits before startup. Stop releases compute while retained volumes still use disk. A host outage, exhausted disk or privileged local account can affect every environment on that computer.

Before shipping, run two personal environments against one synthetic admin. Verify distinct IDs, keys, receipts and storage. Stop, corrupt and rebuild one while the other and all shared stages keep serving unchanged releases. Try the wrong environment ID, expired and revoked grants, a stale session after reconnect, a changed package digest and incompatible capabilities. Require refusal before access or activation. Verify that no listener is public, no message leaves the capture service, no Test or Production key is available and every attempt to publish to another stage is denied.

## Plugin author journey

```sh
wiblet create plugin enquiries
wiblet operations list --search email
wiblet docs search "email service"
wiblet plugin test enquiries
wiblet docs check
wiblet plugin pack enquiries
wiblet plugin plan ./enquiries.wiblet
```

Illustrative filename only. The starter contains a manifest, typed operation, fixture, permission declarations, tests and separate user, developer and agent examples. The developer declares an [email service](14-services.md) dependency, not a private Resend integration. Test with a fake provider, no provider, denied access and a duplicate event. Verify only one simulated message is captured. Repeat with a different compatible provider without changing the plugin.

Contract tests compare the declared action against UI, API, CLI and MCP results and denial behaviour. Check clean install, upgrade, disable, migration failure, offline docs, undeclared permissions and missing required guides. `pack` rejects missing mandatory docs and excludes credentials, caches and fixtures containing private data. `plan` reports direct/transitive changes, trust, new grants, migrations, egress, service choice, conflicts and recovery options. `submit` requests review of exact bytes. Neither packing nor submitting installs or activates anything. Follow [package management](20-distribution.md).

No arbitrary plugin scripts on the operator's machine for discovery. An older compatible CLI can call a newly registered operation through `operations describe` and `operations call` without an upgrade. Optional friendly aliases must use the same schema and checks, be namespaced, and never shadow built-ins. Treat provider descriptions as untrusted text. [Installation docs](20a-installation-docs.md) provide searchable, access-filtered help matching the selected version, with offline core help and a clear label for cached guides.

## Debug a form without sending another email

A tester reports “the enquiry went through but I got no email”. Start with the receipt, not another submission.

```sh
wiblet trace receipt_42
wiblet bridge status --stage test
wiblet workflow simulate enquiry-confirmation --fixture enquiry
```

Distinguish [Bridge](07-bridge.md) acceptance, delivery to the installation, saved submission, event delivery, workflow run, email service acceptance and actual delivery where known. Show pending, failed, unknown or unavailable rather than inferring success from the preceding step. Provide permitted IDs and the next diagnostic action. Hide recipient details, form bodies, credentials and inaccessible steps. A simulation uses synthetic inputs, fake time and fake destinations. No automatic replay. Any real retry is a separate authorised operation under [automation rules](18-automations.md), with duplicate-effect checks.

## Team and agent journey

1. A comment requests a new hero. `task show` discloses only the permitted scope, changeset, base, assignment mode and expiry. `task claim` acquires a lease where required. A scoped client has no broader fallback credential. Suggest does not edit; Propose creates a reviewable alternative; Edit follows existing draft policy. See [collaboration](10-collaboration.md).
2. Run `changes diff` before `changes propose`. List exactly which files, dependencies, migrations and draft bindings would travel. Exclude secrets, ignored files, arbitrary untracked files and unrelated changes. Review explicit additions. A read-only repository returns a patch rather than pretending to open a PR. A source proposal is not workspace adoption.
3. If a colleague also changed the hero, show the expected and current revisions and offer comparison. Preserve both versions. Never automatically take the last writer. On a revoked lease stop, retain permitted local work and report interrupted or partial state. Recheck assignment generation at commit.
4. `preview create` explicitly requests an expiring, access-controlled shared preview for a specified proposal. Report source, content and package revisions, simulated capabilities and expiry. A local dev URL is never exposed automatically. Revoke access independently. A private preview link is not a release approval.
5. `release plan` evaluates the proposed inputs against a named stage and its current release. `release compare` shows what a visitor will see, including intervening changes, new dependencies and checks not run. Planning cannot deploy. A reviewable frozen candidate is prepared via the normal publishing operation, not by trusting a local build.
6. `release approve` and `release publish` are distinct, authorised operations bound to candidate digest, stage and expected destination release. Use [Full Owner and Never expires](../specification.md#full-owner-and-never-expires) for agent authority and the same review policy as the admin. No `--force`, CI identity or branch name can bypass this. If Live changed, stop and compare. `release rollback` proposes reactivation of a compatible retained release under the same controls; it never rewinds customer data. See [publishing](08-publishing.md).

## Media as one part of the loop

`wiblet media upload ../photos/door.jpg --as gallery/entrance` shows destination and file size, then returns a stable asset ID, revision, processing state and typed reference such as `media.gallery.entrance`. A page with no editable fields can use it. A new upload is neither a public URL nor a published change. Required renditions must be ready before activation. Follow [media semantics](11-media.md).

Reserve an upload ID with the installation. Transfer to private quarantine using a short-lived scoped grant or approved proxy, never bucket credentials. [S3 signed URLs can be reused and overwrite a key](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html). Validate the exact immutable bytes promoted from quarantine, not a mutable key checked earlier. Recheck permissions at finalisation. Resume only for the same target, identity and file fingerprint. A lost final response triggers receipt lookup, not another asset. Reject an occupied alias; creating a revision requires an explicit action and expected base. Do not retarget pinned uses.

Later: `media sync --dry-run` lists additions, skips, conflicts and bytes without reserving or uploading. `media watch` is explicit, scoped to a confirmed directory and target, never implied by `dev`. Reject escaping links, hidden files and unstable partial files. Never mirror local deletions. Pause on target switch, permission loss or exceeded limits. No generic bidirectional sync command.

## Scripting contract

Interactive help includes purpose, target, authority, side effects, examples and how to recover. Support completion without fetching private names by default, plain output, no colour, keyboard-only use and actionable diagnostics without a spinner. `--json` implies non-interactive output. Non-TTY input never prompts. In CI use a pinned binary and scoped identity; untrusted PR jobs receive no credentials.

```sh
wiblet types check --offline
wiblet check --strict --offline
wiblet test --offline
wiblet build --offline
```

These commands prove only local fixture behaviour. Run separate authorised server checks before release. `--dry-run` for supported mutations performs a read-only plan; no uploads, leases, jobs, messages or remote changes. Reject unsupported flags rather than ignoring them. `--yes` can acknowledge a local convenience prompt only. Never execute shell text from a response.

```sh
wiblet operations describe core.entry.set_field --major 1 --target gallery-dev --json
wiblet operations call core.entry.set_field --major 1 --target gallery-dev --input @change.json --json
```

Use the [operation input and receipt](13-operations.md) unchanged. A target reference is local trusted configuration, not a secret or a permission. Reject a mismatch with the input. Accept `--input -` for stdin. Redact private values in diagnostics and trace files. Finite commands emit one versioned JSON object to stdout, progress to stderr. For operation calls, return `format: 1`, `ok`, `operation`, `major`, permitted `target` and exactly one of `result` (unchanged service response) or `error` (including message and code). Do not echo inaccessible target details. `--workspace` maps to `space`; `--retry-key` maps to `retryKey`. An explicitly requested `--jsonl` stream emits individually versioned records with cursors; reject `--json` for unbounded streams. Include pagination and truncation markers. Tooling must never parse English prose for control flow.

Illustrative conflict envelope (authorised reader):

```json
{
  "format": 1,
  "ok": false,
  "operation": "core.entry.set_field",
  "major": 1,
  "target": {"site": "gallery", "space": "shared"},
  "error": {"code": "field_changed", "message": "Credit changed while you were editing. Compare both versions.", "retryable": false, "path": "/changes/0/set", "next": "core.entry.compare", "trace": "example_82"}
}
```

| Exit | Meaning | Caller action |
|---|---|---|
| 0 | Requested command completed | Inspect result status. A job accepted is not a job completed; use `jobs wait` for terminal outcome. |
| 1 | Known failure, including failed checks or terminal job failure | Inspect diagnostics and partial effects. |
| 2 | Invalid input, incompatible contract or missing choice | Correct input or client. |
| 3 | Authentication or permission required | Obtain legitimate access; preserve hidden-resource semantics. |
| 4 | Conflict, stale base or expired assignment | Refresh, compare and request a new decision. |
| 5 | Service confirms transient failure before any effect | Respect retry guidance and reuse the key. |
| 6 | Outcome unknown | Stop. Query receipt before any retry. |
| 7 | Missing or hidden resource | Same message and status for both. Do not infer existence. |
| 130 | Interrupted locally | Inspect outstanding receipts and jobs; never assume cancellation. |

Journal the idempotency key before a remote mutation, outside the repository. Unattended writers supply a stable key in the operation input or via `--retry-key`; reject disagreements. Scope and retention follow the operation, including delegation and task generation. `receipts get --retry-key …` is an authorised lookup. Changed intent under an old key conflicts. If a receipt expired and the effect is uncertain, require reconciliation, never retry blindly. `jobs cancel` requests cancellation, not reversal. Surface each committed step, job status and independent collaboration status. A failed remote job is not permission to repeat successful external effects.

## Review disposition

Claude review adopted consistent wire fields and response wrapping, a distinct local lab, worktree-safe ports, hidden-resource handling and a gated reproduction workflow. Keep the heavy lab opt-in to preserve quick page edits. Keep one failure exit for terminal checks and jobs; distinguish them by structured code. Defer capture until redaction and export boundaries are proven.

## Sequence and acceptance contract

First prove the loop, not the full command count. No CLI work changes the G0 gate. All rows below are unrun product tests.

| Slice | Given / action | Required observation |
|---|---|---|
| A · first run | Unfamiliar developer, clean machine with pinned tools and starter, no account or network. Init, dev, create, inspect, check, test, build. | A bespoke page and template share a component. One edit refreshes both. A broken import names the file, preserves the marked last good view and recovers without restart. No remote writes. |
| A · linked | Link a synthetic site, select allowed content, change a global, regenerate types, disconnect. | Correct affected routes, no private symbols in public output, offline fixture fallback only by choice. Wrong site fails before mutation. |
| A · agent | Discover and propose one registered edit via CLI and compare with HTTP and MCP. Drop the response after commit, then look up its receipt. | Equivalent validation and denial, one change and one receipt, no automatic publication. Stale edits return exit 4. |
| B · plugin | Add a new operation to a compatible installation. Use an older CLI, then disable the plugin between plan and call. | Discoverable with current docs and no CLI update. Disabled operation has no effect. Missing user or developer/agent guide fails packaging. |
| B · diagnosis | Simulate a failing email provider and inspect trace with restricted credentials. | Locate the failed step without resending, exposing recipients or implying delivery. |
| B · media | Interrupt an upload, resume, race an alias claim, replace quarantine bytes, then retry completion. | No duplicates or silent overwrites. Only verified bytes become available. No media binaries in source. |
| C · review | Agent restricted to one page attempts a shared shell edit. Another editor corrects Live during review. | Reject scope escape, stale candidate and unauthorised publish. A newly reviewed candidate preserves the correction. |
| C · CI | Change profiles mid-watch, cancel a partially completed job, parse every documented exit and stream shape. | No cross-site effect, truthful partial state, stable machine output and no tokens in logs. |

Measure time to first useful preview, edit-to-visible delay, failed onboarding steps and whether a new developer can recover from a conflict using only CLI guidance. Set budgets after a representative baseline. Defer background watches, shell completion enhancements and optional provider shortcuts until the basic loop is proven. No production shell, arbitrary SQL console, implicit cloud dependency or general-purpose package manager.
