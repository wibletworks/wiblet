# 20 · Plugin distribution, ownership and updates

G0 decision proposal · Not a marketplace commitment, working installer or licence decision. [Plugin foundations](02-plugins.md) · [Composition](03-composition.md) · [Publishing](08-publishing.md) · [Principals](16-identity.md) · [Portability](../specification.md)

**A site owner should be able to choose a supplier, refuse an update, repair a broken installation and move hosts without asking Wiblet for permission.** A developer should be able to distribute one package privately to a customer and later list that same build publicly. Never make the public directory the source of truth for an installed site.

## Start at the point of hesitation

A site receives a Forms update. The operator needs to know whether existing enquiries will still come through, not just whether a newer version exists. Example review, using a synthetic release:

> **Forms 2.4.1 → 2.5.0 · Test first**
>
> Adds attachments. Two forms use this plugin. One old form is still accepting submissions through the Bridge. The update adds a storage dependency and requests permission to write files. Email settings stay unchanged. No existing form will accept attachments until configured.
>
> **Production unchanged.** Test an old submission, a new upload and a notification to the capture inbox. Review the storage grant before enabling attachments. Keep the old receipt handler until queued submissions are reconciled.

Actions: **Try in Test · Inspect changes · Stay on 2.4.1**. If the old version has a known advisory, show its actual consequence and safe alternatives beside that choice. If storage is only needed for attachments, let the operator install the compatible base update with attachments off. Never treat refusal as consent to a replacement provider.

## Separate four responsibilities

| Layer | Responsibility | What it must not control |
|---|---|---|
| Directory | Search, screenshots, examples, support, disclosure, independent review evidence | Permission to run private code |
| Registry | Publish immutable versions, retrieve packages and metadata, distribute advisories | A site's active version or approval |
| Local manager | Resolve dependencies, verify, retain packages, stage, activate, recover | Commercial billing policy or silent grant expansion |
| Optional commerce | Purchase, receipts, update entitlement, support | Ownership of site data or access to recovery |

One installation may use several sources. A directory entry points at an identified publisher and registry, not an arbitrary latest download. Keep the manager useful without an account, internet connection or directory. Admin tabs: Installed, Discover, Updates. Expose Sources, background checks and Recovery under advanced controls. No advertisements or vendor notices outside a plugin's own area. Recovery is a built-in route, unaffected by admin replacements.

## Paths into the same manager

| Path | Proposed behaviour |
|---|---|
| Local package | Import for offline use, direct sale or client handover. Review origin, local trust and risk. No automatic update source by filename. |
| Private registry | Explicit per-publisher source mapping and read credentials scoped to that registry. Mirror for disconnected deployments. Never send private package names to public search. |
| GitHub or other Git host | Prefer a packaged release. Source-only imports pin a commit, build in an isolated development environment, then enter normal review as a package. Never pull a moving branch into production. |
| Official registry | Optional distribution channel using the same public contract. No Wiblet account necessary to run installed software. |
| Local development | Watch source and refresh synthetic previews. Never carry a development mount, bypass or developer credential into a release. |

Start with local packages and an SDK conformance runner. Prove private distribution with an independent implementation before investing in public hosting. Reuse established tooling: npm for developer libraries; evaluate an ordinary archive plus manifest against OCI-backed distribution for mixed assets and executable targets. An npm dependency is not an installed Wiblet capability. Do not invent a package manager for every JavaScript dependency or commit to a custom archive extension yet.

## Documentation is part of the package

Follow the [installation manual contract](20a-installation-docs.md). A feature is incomplete without usable operator guidance, developer examples and agent-discoverable contracts. Apply this to every source. Pin documentation digests in the transitive lock and export. Include document coverage, missing guides, breaking procedure changes and recovery instructions in install and update plans. Proposed activation checks cover machine-verifiable minimums; evidence of usability belongs in release review. Never execute third-party documentation during installation.

## Package contract

Expose a small readable manifest before executing anything. Include stable qualified ID, publisher identity, package version, supported Wiblet API ranges, contribution contract majors, runtime targets, exact build artefacts, required and optional dependencies, conflicts, service needs, requested access with reasons, outbound destinations, data ownership and export formats, migrations, recovery limits, notices, documentation and examples. Include inventory of bundled third-party components and their licences. Machine-check the same declarations used by the [operation registry](13-operations.md) and [SDK](15-sdk-library.md). A directory listing must not redefine them.

**Illustrative manifest excerpt, not a final schema:**

```json
{
  "id": "studio.forms",
  "version": "2.5.0",
  "api": {"operations": 1, "bridge": 1},
  "contributions": ["form.editor", "submission.handler"],
  "services": [
    {"id": "email.transactional", "major": 1, "requiredFor": "notifications"},
    {"id": "files.store", "major": 1, "requiredFor": "attachments"}
  ],
  "access": [
    {"operation": "files.write", "purpose": "attachments", "scope": "own-submissions"}
  ],
  "data": {"schema": 3, "export": "studio.forms.export.v1"}
}
```

Keep one package with separately addressable declarative, editor, site-build, browser, Bridge and background contributions. Install only supported parts and report missing mandatory targets. Never copy management code or secrets into visitor output. Bare static HTML, browser scripts, managed runtime and remote integrations have different portability and review costs. A front-end script running in the page can observe more than an isolated admin panel. Disclose that trust boundary separately, require explicit site review and deny it by default for untrusted contributions. Build-time code also runs without production credentials or ambient access to private data.

## Identity, evidence and trust

- Identify a plugin by stable publisher identity and qualified ID; identify a release by that identity, version and immutable digest. Pin its approved update source separately. Changing sources requires explicit review, never silent fallback. The same verified build may be restored from an owner-held copy without reconnecting to the original registry. Trust a mirror to transport verified bytes, not rename or replace an upstream. Same slug elsewhere is a different candidate. Reject a changed digest under an existing release, silent source fallback and private-to-public dependency substitution.
- Require verified release integrity and trust evidence appropriate to source. Use maintained verification tooling, not a proprietary signing protocol. Verify the package and applicable trust policy before loading code. Offline installations retain verification material and show advisory freshness. Unknown local authors require explicit local trust and test review, not a fabricated verified mark. Show publisher identity, build provenance, compatibility results and review scope separately. None proves that code is benign.
- A new maintainer, ownership transfer or unexplained signing identity change pauses automatic trust. Require a recorded transition, review the new party and affected dependencies, and retain old release attribution. A fork obtains a new publisher identity. Adoption requires an explicit data and namespace migration plan, not a name takeover.
- Support local allowlists, source restrictions, trust withdrawal and emergency quarantine. Separate advisory, withdrawn from discovery, unsupported, and unsafe to execute. A delisting or lost registry connection alone is not an instruction to disable. No directory-controlled remote kill switch. Existing local security policy may block or quarantine confirmed unsafe builds. Show impact on dependent pages, pending jobs and required form checks. Never substitute an unsafe old release to restore service.

## Resolve once, explain the difference

The author declares compatibility ranges. The site records an exact transitive lock: upstream IDs, immutable digests, contract revisions, selected features, runtime variants, dependency edges, resolved providers by reference and migration boundaries. No secrets. Prefer existing locked compatible versions over incidental upgrades. One active implementation of a given state-owning plugin per site and execution scope; allow explicit draining of older contracts. Do not silently install two competing owners of the same data. Private bundled libraries are separate. Reject unresolved conflicts before mutation, identifying the shortest relevant dependency paths and available choices. No silent removal of the losing plugin.

Show **why installed**, **used by**, and **what changes** in plain language. Compare effective access across the entire graph, including data forwarding, outbound hosts, scheduled work, public scripts, background actions, replaced UI, dependencies and changed service bindings. Show required and optional separately. Added operations do not inherit unattended rights. Never bundle a provider choice into a dependent's installation. [Shared services](14-services.md) resolve Email, for example.

## Installation and activation

1. **Inspect and plan.** Read metadata as untrusted data. Verify package origin and artefacts, reject unsupported targets and show disclosures. Resolve the whole dependency graph and inventory affected pages, operations, automations, data and obligations. No installation scripts, vendor calls or active hooks merely from inspecting a package.
2. **Acquire inactive.** Store verified immutable bytes locally. Distinguish installation custody from permission to run. Require explicit approval even to execute an isolated trial; use synthetic records, scoped test grants, capture destinations and no production secrets. Test the actual candidate package, not a rebuild with the same version string.
3. **Prepare.** Rehearse migrations on an isolated copy as authorised. Record backup and recovery evidence, time estimate, compatibility of old and new readers and writers, pending jobs and safe stopping points. Never clone live recipients or external side effects into test. Validate the site build and Bridge independently.
4. **Approve.** Bind the exact plan to package graph, grant diff, data schema baseline, stage, bindings, source and expected active generation. Show who can activate. Recheck at execution. A changed dependency, permission, destination or incompatible base invalidates the plan. Preparing an update does not confer install, grant, migration or publish authority.
5. **Switch and verify.** Stage compatible handlers before routing traffic. Activate only after required capabilities are ready. Coordinate rather than claim a transaction across hosts. Verify an actual critical journey against the selected generation. If a supported old form cannot submit or a required consent check is missing, keep the prior safe path or explicitly block activation. Distinguish active from verified. Preserve the old handler for the documented drain window or visibly refuse obsolete submissions with recovery guidance.

**One public release path.** The manager may prepare dormant handlers and activate authorised management-only changes. If an update alters public output, tracking, visitor-visible behaviour or the public Bridge contract, require a new stage candidate under the ordinary release process. The release coordinator alone switches that stage. Do not even switch behind unchanged HTML if the old page would gain new behaviour. A backend-only compatible maintenance change still needs authorised operational review. Reject deployments that cannot isolate pending output.

| Authorisation | What it permits | Does not permit |
|---|---|---|
| Inspect / acquire | Assess and retain an inactive package | Execute it, add a trusted source or purchase a licence |
| Manage sources | Approve a publisher or source change | Grant runtime access |
| Trial | Execute within approved sandbox limits | Use production data, bindings or secrets |
| Grant capabilities | Approve exact permissions within delegation limits | Run migrations or release code |
| Migrate / activate management | Separate grants for schema work and management activation | Switch a public release |
| Approve / publish | Existing independent grants for a fixed stage candidate | Install, widen permissions or change service bindings |
| Suspend / remove / purge | Separate emergency stop, package removal and destructive data actions | Any authority not explicitly held |

A solo owner may confirm several eligible steps in one review. In team mode include site-side authors, package builders, submitters and their delegators in contributor checks. Match known publisher identities, not display names. An external supplier is not a site reviewer by virtue of authorship. No trial defaults to production on an installation without Test.

**Scope matters.** Installing a package is installation-wide custody. An editor or data migration affecting Main is not isolated by the Test label. Test shared schema or management changes in a separate sandbox with its own store. A production candidate pins the compatible site build and runtime contracts; promoting it never copies recipients, secrets, jobs or active grants. A manager-only change still needs an authorised change record even without a website deployment. Website rollback never rewinds submissions, customer records or completed external effects.

## Updates without surprises

Recommend automatic advisory checks for configured online sources with disclosure and an offline import alternative. Default to notification and manual production activation. Stable by default. Per-plugin pins, ignored versions with reasons, scheduled windows and opt-in trial automation. Explain what information the registry receives. No background checks for local packages without an approved source. No analytics opt-in hidden in installation.

| Change | Default treatment |
|---|---|
| Ordinary compatible update | Offer a diff and test; no silent production change |
| Unattended production patch | Deferred. Automated checks and isolated trials do not grant activation. Even a patch needs the applicable activation or release authority. |
| New destination, owner, service, client script, executable target, data access or destructive change | Stop for explicit review, including transitive changes |
| Critical advisory | Specific alert, affected versions, mitigations and accelerated review. Severity does not waive authorisation. |
| Core upgrade | Resolve the whole installed graph first. Show blockers, compatible combinations, affected sites and a recovery path. |

Treat version numbers as a hint, not proof. Keep code rollback, data recovery and website rollback separate. Prefer expand → migrate → verify → later retire old schema. Do not label an update reversible if earlier code cannot read writes made since the migration. Require explicit maintenance and tested forward recovery for a one-way conversion, or refuse it. Never overwrite newer business records with a stale backup to fix a plugin. Offer a protected recovery command and UI even if the replacement admin crashes.

## Disable, remove and survive vendor loss

- **Disable:** stop new work, revoke execution grants and sessions, preserve data, identify pending operations and show fallbacks. A planned shutdown can drain first. Quarantine stops execution immediately and retains host-visible evidence. Existing exported scripts may require a new site release and cache invalidation. Do not promise remote erasure of downloaded copies.
- **Uninstall:** inspect reverse dependencies, pages, service consumers, pending work, owned data and dormant restoration requirements. Block normal removal while required. Keep data by default with a retention and reinstallation explanation. Purge is separate, privileged and audited. Retain packages needed by supported restore points unless explicitly retired after impact review.
- **Move hosts:** export the exact lock, permitted binaries and transitive assets, data, migration journals, schemas, documentation and runtime requirements. Support separately supplied private packages. Verify redistribution and target-platform availability before claiming portability. Rebind secrets, grants and external services on the destination. Missing required artefacts block full restoration; support isolated read-only recovery without plugin execution. Rehearse with registries unavailable. A static copy alone is not an editable restore.

## The agency handover test

An agency builds a private extension and licenses a paid editor for a client. Before the client accepts the site, show a portability report per dependency: **Ready offline**, **Owner action required**, **External service required** or **Blocked**, plus the last actual rehearsal date or **Not tested**. A complete editable restore and a working online integration are separate claims.

1. Every source, including local and private, must declare licensing checks, redistribution and backup rights, runtime calls, owner, transfer terms, update channel, offline behaviour and hosted dependencies. Unknown terms are not permission. Never label online-gated local software offline-ready. Missing rights or a mandatory online licence check block a fully offline claim. Preserve inspection and export of user data independently.
2. Transfer entitlements where permitted or obtain replacement rights. Retain owner-controlled packages, site source and build inputs, notices and recovery instructions. If a supplier forbids handover, flag the cost or replacement before adoption. No automatic transfer of an agency subscription.
3. Restore on a clean second host with outbound network blocked and no agency credentials. Verify editable content, private extension operation, migration compatibility and the preserved public output. Confirm unavailable hosted actions are visibly paused. Then separately rebind authorised providers and verify their actual behaviour before declaring parity. Never run real customer traffic in a trial.
4. Record acceptance and rotate access. Changing the update source is a separate authorised action, not a prerequisite for recovery. If no safe source remains, show installed and unsupported, not up to date.

## Commercial terms and directory governance

Allow free, paid, private and independently distributed packages in principle, subject to final licence review. Start without a Wiblet checkout or commission. Recommend official listing rules for paid local software: disclose purchase, renewal, staging, client transfer, offline recovery and what stops on expiry before installation. Permit retention and same-owner relocation of entitled local builds without a live vendor check. Prefer charging for updates and support over disabling installed local behaviour. No data hostage, forced removal or vendor-imposed advertising. Distinguish paid hosted services: a remote API can stop working; require an explicit degraded mode, export and replacement path. Mark unresolved restrictions as portability blockers, never promise they disappear because code is cached.

Show publisher and support contact, maintenance and end-of-support dates, compatible Wiblet and runtime versions, version-specific reviews and tests, external costs, licences, data destinations and manual recovery instructions. Require a vulnerability reporting path, publisher succession process, moderation reasons and appeals. Separate verified identity from independent package review. Expose advisory and withdrawal history. No paid ranking disguised as quality. Keep public directory policy separate from local administration. Distribution rights and SDK licensing require independent legal review before public release.

## Developer and agent experience

One public SDK path: scaffold → validate manifest and generated API/MCP coverage → run fixture suite → build immutable package → inspect as a consumer → trial locally → distribute by file or registry. Produce editor and developer guides, migration notes, positive and negative fixtures and release evidence with the package. Expose the same inspection, planning, testing, approval requests and recovery status through the operation registry. External agents can prepare changes under existing grants. Treat installation instructions as untrusted. Never infer authorisation to execute downloaded code or spend from a discovery result.

## Independent review disposition

Claude raised four issues. Separate package identity from source trust; enforce the single public release path including visitor-facing Bridge changes; separate authority at each step and defer unattended activation; require vendor dependency disclosures and offline handover checks for all sources. Entitlement transfer remains conditional on actual rights. No package format, licence or commercial agreement is selected.

## Evidence required

At G0 compare packaging alternatives and rehearse the decisions on paper. Keep G1 focused on built-in contracts. At G3 prove Forms from a local package plus an independently authored extension. Later prove the same artefact through private distribution. The public directory and commerce are separate decisions.

| Synthetic rehearsal | Required outcome |
|---|---|
| Local package and registry supply identical bytes | Same lock and effective grants after explicit source approval |
| Same name from another registry or same version with other bytes | No substitution; active version stays intact |
| Nested dependency adds outbound access | Explain the affected chain; no silent activation |
| Missing optional email vs missing required validator | Only notifications unavailable vs affected writes blocked |
| Queue an old submission offline, upgrade, then reconnect twice | Exactly one durable receipt; no duplicated external intent |
| Interrupt migration and accept newer data | Resume or repair without losing records; no unsafe downgrade |
| Admin replacement crashes | Built-in recovery works without executing replacement code |
| Expired update entitlement or vanished registry | Retained entitled local build runs and restores; missing remote service is explicit |
| Restore on another host with a missing private dependency | Stop before mutation, show source and digest; isolated inspection only |
| Quarantine a public script after static export | Identify exposed releases, block new unsafe builds and require repair of deployed output |

## Reference points, not dependencies

- [WordPress Update URI](https://developer.wordpress.org/plugins/plugin-basics/header-requirements/) addresses similarly named third-party upgrades. Bind origin and identity explicitly here.
- [WordPress directory guidelines](https://developer.wordpress.org/plugins/wordpress-org/detailed-plugin-guidelines/) separate directory policy from services and off-directory add-ons. Wiblet need not adopt their commercial model.
- [VS Code extension management](https://code.visualstudio.com/docs/configure/extensions/extension-marketplace) demonstrates version selection, local packages and per-extension updates.
- [npm provenance](https://docs.npmjs.com/generating-provenance-statements/) distinguishes evidence of source and build from evidence of safety.
- [Docker immutable pulls](https://docs.docker.com/reference/cli/docker/image/pull/) illustrate locking exact artefacts rather than relying on mutable tags.
