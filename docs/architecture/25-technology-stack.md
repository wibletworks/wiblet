# 25 · Wiblet technology stack

G0 technology direction. Sections 25A–C record decisions; specific libraries and budgets are proposals. No new production services or measured minimums. The approved product constraints outrank these proposals.

## Make the common path cheap

A public read of an ordinary page needs a file server, not Wiblet. A content correction needs a render, not an install of dependencies. A source change may need a compiler, but visitors never wait for it. Count resident processes, private data stores, peak working memory and transfer bytes separately. An image containing ten background processes is not a simpler installation.

## Proposed topology

| Role | Starting point | What can stop? |
| --- | --- | --- |
| Delivery | Caddy candidate. TLS, immutable release files, restricted routing to approved endpoints. Separate public and private origins, read-only public tree, no directory listing. | Management can stop and cold public reads still work. A host outage is different. |
| Management | Node LTS, TypeScript, Hono with Node adapter. Serve prebuilt React/Vite admin, operation registry, HTTP, MCP, WebSockets, local docs and lightweight scheduling together. | Restart disconnects editors; reconnect from durable checkpoints. No new editorial writes until healthy. |
| Persistence | PostgreSQL, small bounded pool, SQL migrations. Drizzle only where it adds type safety without hiding concurrency. | Without the DB do not acknowledge writes. Previously released files stay available. |
| Media | Private local filesystem by default. First-class S3-compatible adapter with verified migration in both directions. | Public renditions are independent. Block new releases missing required media. |
| Work | Durable queue in PostgreSQL, lightweight dispatcher in management, bounded processing outside the request loop. Start one heavy job at once. | Crashed jobs recover via leases, fenced completion and idempotent receipts. Never blindly repeat an uncertain external effect. |
| Bridge | [Hosts the published site and its back end](07-bridge.md#two-shapes), on every self-hosted installation. It takes nothing from visitors until a published page has something live, and then only declared public actions. A co-hosted handler depends on management. Independent intake requires a separate process, durable receipts and reconciliation. | Make the failure boundary explicit. Never promise intake through an outage without independent storage and a current policy. |

No required vendor account. One Compose command from prepared files. Include offline artefacts, documentation, installation Git and restore tooling. Report all resident helpers in measurements. Do not count an outsourced service as eliminated.

## Implementation choices and reasons to revisit

- **Language:** TypeScript for server, SDK, plugins, CLI and admin. Runtime schemas are authoritative; derive types, operation descriptions and documentation from them. A Go or Rust helper is justified by a measured bottleneck or isolation need, not a speculative rewrite. No second JS runtime in support matrix initially.
- **Admin:** ship static assets. Lazy-load rich text, code inspection, analytics and plugin views only where used. No Next server for a private editor. UI design remains owner-led. Render installation docs on change, index locally, serve static authorised outputs. Treat third-party docs as data, not arbitrary executable MDX.
- **Operations:** one permission-aware implementation behind HTTP, CLI, UI and the official MCP SDK. The SDK and CLI should not pull in the admin or compiler. Use maintained identity and protocol libraries rather than rewriting them for a smaller package count.
- **Storage:** relational ownership and references, validated JSONB field values, separate edits and immutable snapshots. Allocate DB connections for interactive work; cap workers. Use indexed full text for admin search. For a small static site, emit a separate public-only search index on demand. No querying the private database from a visitor page.
- **Concurrency:** transactionally record an operation, version and outbox together. Claim eligible work in a short transaction with SKIP LOCKED, commit, then process outside locks. Guard renewals and completion by lease generation. Observe oldest queued age, not just count. Back off when idle. Coalesce only replaceable work, never receipts or approved releases.
- **Collaboration:** ephemeral presence on WebSockets. Persist accepted rich-text updates before acknowledgement, compact to snapshots and bound replay. Yjs candidate for collaborative text; use revision checks for dates, URLs, references and typed fields. Compare Tiptap and direct ProseMirror on the same editing task. Keep a stale date visible for resolution rather than silently merging it.
- **Database:** PostgreSQL only for primary storage (25B). Test concurrent autosaves, durable jobs, intake, backup and schema changes. No dual-engine support burden for plugins or migrations.
- **Media:** IDs resolve to immutable versions. Stream uploads; never buffer the entire file in management. Validate inputs, cap decoded pixels and image concurrency. Run image processing in a bounded helper. Generate only required renditions. Keep originals out of Git, release roots and admin bundles. For filesystem mode require safe immutable writes, integrity checks, resumable migration, backup and restore parity. S3-specific plugins must request that capability explicitly.
- **Rendering:** compile trusted source on change. Pin the resulting renderer, dependencies and schema. For content-only changes render affected routes plus dependent listings, feeds, search, redirects and sitemap. If the dependency map is incomplete, render the complete site from the pinned build. Test Astro as one adapter, not a requirement. Reject an adapter as default if it needs package installs or source recompilation for routine edits. A public page with no interactions gets no platform script; opt-in islands receive only public data.
- **Build boundary:** a child process is not a sandbox. No Docker socket, management secrets or privileged mounts for site code. Use isolated builds where supported, or ingest validated externally prepared artefacts. Refuse untrusted execution without isolation. Prove offline trusted builds separately. Untrusted plugin execution and protected previews require separate isolation review.
- **Publishing:** freeze the full dependency set, materialise and check it before approval. Activate the exact reviewed result against the expected previous release with a single fenced switch. Preserve versioned assets for old HTML and rollback. Reconcile an interruption after switching without assuming the DB alone describes Live. Never restore yesterday’s enquiries alongside yesterday’s website.
- **Distribution:** pnpm workspace, pinned lockfile, separate production, build and development dependency graphs. Ship built admin and docs, not dev servers. No mandatory Redis, message broker, external search, hosted realtime, hosted Git, server-side analytics or permanent docs process. Only add an always-on dependency with an owner, measured benefit, upgrade and backup procedure, and outage behaviour.

## 25A · Website authoring decision

React with TypeScript is the primary authoring experience. Support plain HTML, CSS and JavaScript alongside it, including bespoke pages. The editor sees the same content contract regardless of source. This does not lock the compiler or require React in every visitor’s browser.

**Agreed: assisted discovery plus explicit declarations.** A developer or authorised external agent can write stable field declarations directly or select suggestions from the development tooling. Generate a reviewable source diff using the same declarations. Only accepted, compiled declarations create editable fields. Never infer editability at runtime. No embedded AI or mandatory discovery step.

Preserve explicit keys and saved overrides through label, position and filename changes. Flag ambiguous repeats, collisions, removals and type changes for explicit resolution rather than guessing. Keep unselected copy fixed. The separate authoring-adapter experiment should expose one image and heading on both a React and an HTML page, leave a caption fixed, move the fields, rerun discovery without duplicates and verify the saved values survive. No source recompilation for subsequent content edits. Proposed tests, not implementation evidence.

## 25B · Owner decisions

1. **Storage (B).** Private local filesystem by default, with first-class S3-compatible storage. No local S3 service required. Keep media out of Git. Preserve stable references and versions through migration; verify copies and reconcile writes before switching. Prove restore parity. Local storage is not a backup.
2. **Database (A).** PostgreSQL is the only supported primary database, including small installations. One transaction and migration model for collaboration, plugins and jobs. No SQLite edition.
3. **Scaling (B).** Optimise the default installation for one server. Allow workers, storage, public delivery and Bridge intake to move independently behind stable contracts. No distributed cluster required. Moving a process alone does not make its dependencies independent.

These are product decisions, not implementation evidence. Resource budgets and specific libraries remain subject to testing.

## 25C · Plugin execution decisions

1. **Trusted execution (B).** Isolated workers remain the default for executable plugins. Deferred until the [independent authority checks](../decisions/direction.md) pass. Only then may an owner explicitly approve loading a particular reviewed backend package into the management process. Local origin or publisher identity never grants this automatically. Treat it as server code, not a sandbox: it can access process secrets, bypass SDK checks or crash management. Show that warning before opt-in. Recommended controls: bind approval to the complete dependency digest, require new approval for changed code and provide a host-side safe start that skips plugin loading. No automatic downgrade to trusted mode if isolation is unavailable. This is an exception to the separate-process default in 02, not a change to site build isolation.
2. **Whole admin sections may be replaced.** Keep core operations, permissions, review and publication rules authoritative. Retain a built-in recovery route independent of the replacement. UI replacement grants no server trust. In-process trust cannot technically enforce these boundaries against malicious code.
3. **Supporting services (B).** Plugins may declare required infrastructure. A separate host-side manager can provision supported services only after explicit owner approval of the plan, including resource and storage needs, exposure, backups and removal behaviour. Allow an existing compatible service. No arbitrary install scripts or Docker socket in management or plugins. Plugin activation and infrastructure approval are separate.

Proof before shipping: recover from a startup crash without loading the faulty package; reject stale trust after a dependency change; recover the core screen after a replacement fails; decline a provisioning plan without host changes. Security review remains open.

## The small-host test

Proposed budgets for discussion, not benchmarks: test a 1 vCPU / 1 GiB host for normal operation and a 2 GiB host for local builds. Account for OS, Docker and cache. No OOM or sustained swapping. Target p95 durable save acknowledgement below 250 ms on a local network during import. Measure idle CPU, total memory and peak, image sizes, disk writes and growth, cold start, initial admin bytes, page bytes, response latency, errors, queue delay and restore time. Record versions, limits and raw results. Do not trade durability for a faster score.

1. Compare a gallery on cached and uncached WordPress with identical content, media variants, TLS, hardware and equivalent functionality. Separate origin tests from edge caching. Verify zero Wiblet JS and zero management requests for a plain page. Stop management, bypass browser caches and load an unseen route with media.
2. Run two editors, a bulk media import and receipt intake together. Interrupt the job mid-import, drop a save acknowledgement, retry the receipt and restart. No duplicate receipt, lost acknowledged edit or unrelated draft publication. Record tail latency and backlog recovery. Compare database engines only if results could reverse the decision.
3. Edit a date against Live while a redesign exists. Trace file reads and child processes: no package install or source build. Interrupt activation, verify the served revision, roll back and restore on a clean offline host. Check historical plugin artefacts and media IDs, not merely the latest home page.

## Review notes

Claude Opus independently challenged the permanent renderer, the local S3 requirement and build isolation. Adopt static delivery as the preferred interpretation of 06 and 22. See 25B for storage. Treat isolation as unproven rather than claiming Compose alone solves it. No G1 approval implied.

## Primary references

[WordPress requirements](https://wordpress.org/about/requirements/) · [SQLite WAL](https://sqlite.org/wal.html) · [PostgreSQL queue locking](https://www.postgresql.org/docs/current/sql-select.html) · [PostgreSQL full text](https://www.postgresql.org/docs/current/textsearch-intro.html) · [Astro islands](https://docs.astro.build/en/concepts/islands/)
