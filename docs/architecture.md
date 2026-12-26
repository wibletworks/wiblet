# Wiblet technical architecture · G0 overview

[Full specification and chapter index](specification.md) · For review, not a stack lock or implementation claim. Read alongside the [accepted decisions](decisions/direction.md), [evidence](decisions/G0.md) and [gate tests](roadmap.md).

**Run one management application and a separate website. Pass an immutable release between them.** An editor can fix a date today without sending tomorrow’s redesign live. Neither a public visitor nor a cold page load needs access to the editor database.

## 1. Boundaries before dependencies

See [technology decisions](architecture/25-technology-stack.md) and the [package map](architecture/26-repository.md). Named tools below are candidates unless confirmed there.

| Part | Starting proposal | Why and what could change it |
|---|---|---|
| Admin | React, TypeScript, Vite. Static UI served by management. | Accessible forms, preview, review, keyboard conflict handling. No server rendering requirement for the private editor. Keep UI replaceable. |
| Management | One modular Node application. Hono for HTTP, a WebSocket adapter and the official MCP SDK. Background jobs in the same deployment initially. | One transaction for edits, authority and audit. No microservices, separate message broker or mandatory Redis. Split a process only for isolation or measured load. |
| Persistence | PostgreSQL, explicit migrations, Drizzle for stable tables and SQL for constraints and dynamic queries. Local file storage behind a blob interface. | Avoid a second database engine in production. Measure small-host memory and restore time; SQLite in the earlier comparison was an experiment. |
| Collaboration | Yjs for rich text only. Test Tiptap’s open-source editor against direct ProseMirror integration. Plain forms for dates, references and media. | Text merges are useful; two different opening dates need a person. Avoid requiring hosted collaboration. |
| Delivery | Generate static files from the pinned template and snapshot on demand. Serve through the gateway without a permanent renderer. | Compare adapters later. No required Astro, Next.js or cloud provider. |
| Packaging | Proposed pnpm workspace with two app entry points, a kernel, contracts, extension SDK and delivery SDK. Site code lives outside the core. | One release train for now. Split packages only where a consumer needs a stable interface. |

These are candidates. Check maintenance, licences, supported runtimes, upgrade and clean restore before pinning. A hosting service can manage updates, backups and support; it cannot be required to boot.

## 2. One operation model for people, agents and extensions

Each operation declares its stable name, version, input/output schema, required permission, retry semantics, visibility and documentation. One handler enforces the rules. Admin HTTP, external HTTP and MCP map to it; realtime input also passes the same policies. Generate discovery from the registry instead of maintaining a second set of agent behaviours. Channels may transport data differently, not confer extra authority.

Example: `entry.patch` carries site, space, entry, schema version, expected field revisions, patch and operation ID. The server derives identity, grants and delegation from the session, never the request body. Check site, action, field, relationships, destination and revocation in the same commit path. Persist result reference, audit and outbox event with the edit. A retry with the same principal, operation ID and payload sees the original result subject to current access. Different payload, same key: reject. Stale field: return a permitted comparison, not a blind overwrite.

Start with local accounts and server-managed sessions using a maintained authentication component. Assess session revocation, account recovery, secure cookies, CSRF protection and MFA before choosing it. Keep a separate identity per service. Distinguish short-lived access credentials from the grant lifetime under [Full Owner and Never expires](specification.md#full-owner-and-never-expires). A coding agent changes a site template through the site’s normal code review and build path. Wiblet accepts a build reference, not shell commands. No embedded assistant or editor for executable code.

## 3. Runtime schemas without arbitrary JSON

| Record | Invariant |
|---|---|
| Site, space, stage | A space owns editable history. A stage owns a delivery destination. Several stages can use one space. Never use a stage name as a content ID. |
| Collection, schema revision, field definition | Stable IDs independent of labels. Record owner, type, constraints, field permissions and migration version. A rename is not delete-and-create. |
| Entry, entry revision, head | Append immutable revisions; update the head conditionally per space. Record schema, operation, contributor and provenance. Store scalar values keyed by field ID in validated JSONB. |
| Relation, placement and asset | Typed edges owned by a source revision with target type and site checks. Crop belongs to a placement. Media bytes and generated sizes have immutable identities. |
| Text update, checkpoint and review thread | Scoped to space, entry and field. Persist author and operation separately from merged text. Anchor comments to revision, element and viewport. |
| Candidate, approval, activation, stage head | Separate records for what was reviewed, who allowed it, what the target accepted and what was observed. Never use a mutable published flag on the draft. |

**Example:** an admin adds Artist and links two Exhibitions. The registry validates definitions and compiles editor forms, runtime validators, query descriptors, API schemas and permission-aware MCP discovery. Adding an ordinary field does not run DDL or rebuild source. A build-time typed client is optional; older clients must report incompatible versions. Use allowlisted query operators and measured indexes on frequently filtered fields, not a generic scan of every JSON value.

The Exhibition form stores its date, a typed Artist edge and a contextual crop. An inaccessible artist must not leak via an ID, count, search, history, export or error message. A plugin field must register a compatible validator and a migration path. Before changing type or deleting a field, report affected entries, templates and retained releases. Migrate into new revisions, validate, then switch the active schema. Reject incomplete migration. Quiesce affected edits, checkpoint and close affected text rooms, and verify the source heads before switching. Every scalar patch and text-update envelope carries the schema revision and document epoch. Check both inside the write transaction. Reject stale messages and show a comparison, not a blind replay. Old releases keep their original schemas and bytes.

## 4. Editing together

Presence and selections are ephemeral. Each authorised text update is validated against its field and persisted with its operation ID before a saved acknowledgement. For the first single-process implementation, serialise updates per document. Reconstruct from a checkpoint plus later updates; keep checkpoints until replay is verified. Never send an uncommitted edit to peers, including through presence. Broadcast and acknowledge only after durable commit. Keep local pending operations separate from acknowledged state. After rejection reconstruct from authorised committed state, not a reverse edit in the shared document. If read access is lost, close the view instead. See [collaboration acceptance](architecture/10-collaboration.md). Deduplicate reconnects. A client resubmits pending edits only after authorisation; show a recovery path for rejected local work. Never automatically replay approval or activation.

The freezing transaction uses one consistent database snapshot to select acknowledged heads and text watermarks. Materialise text through exactly those watermarks. Resolve all dependencies from the same cut, pin them before retention can remove them, then perform expensive work outside the transaction. Never freeze from a browser buffer. Expose pending collaborators and distinguish saved, in review and live.

## 5. The release boundary

**Preview mapping.** Use the [shared anchor contract](architecture/10-collaboration.md). Supply authorised private previews with a separate field, placement and item map from the pinned build. Never ship review metadata in public HTML, assets or shared caches. A missing mapping disables precise pinning, not publication.

**Template contract (proposed).** A build declares a template ID, immutable build ID, supported schema revisions, required field IDs and types, permitted relationships, media variants and runtime version. A matching version number alone is not enough. Reject missing or retyped fields before review and recheck before switching. Render only the projection, with declared locale and public configuration; no mutable reads, hidden network fetches or unpinned clock input. Return status, HTML, head metadata and referenced asset IDs. Keep live widgets outside the frozen editorial output. A coded template is a trusted site artefact, but the delivery runtime has no management credentials.

1. **Prepare.** Resolve every public field, relationship, media derivative, route, redirect, canonical, metadata, plugin output and public setting. Pin the exact template build, runtime contract, plugin lock and schema. No implicit latest references. Block unresolved drafts. Store a canonical manifest and dependency digests. Keep private history and secrets out.
2. **Review.** Serve the frozen bundle on a separate authenticated, uncached preview origin using the same compiled template and projection as public output. Keep [private mapping](architecture/24-admin.md) out of public files. Show target, base, affected pages and differences. The mutable draft preview is explicitly separate. An edit after freeze produces a newer draft, not a changed candidate.
3. **Authorise.** Bind the approval to the manifest digest, target, expected activation generation, policy version and reviewer. Apply solo owner policy equally through MCP. Team policy checks contributors including delegators by root person, code and schema changes. Policy or base changes require fresh review. Require the same explicit confirmation on each surface. Approval and publication remain distinct effects.
4. **Activate.** Stage and verify the whole bundle privately. For the local adapter a single delivery-side writer holds the per-target lock. The only authority for live state is the durable delivery pointer, never a database mirror. Compare its generation against the approval under that lock. Recheck grants, policy and revocation at the final authorisation fence; serialise policy changes with the switch. Fail closed on unavailable authority. Persist an immutable activation record (operation ID, generation, digest, previous record and approval reference), flush it, atomically replace the pointer on the same filesystem, then flush the parent directory before reporting success. The switch is the commit point. Unreferenced records are not live. Reconcile the management audit from the reachable chain on restart, never by replaying an uncertain publish. Use the chain to recognise completed retries, even after another activation. Cross-process fencing under partitions is unproven; do not introduce concurrent writers until tested. Refuse stale writers even if a rollback has restored the same content. Report requested, active and verified separately.
5. **Serve.** The public runtime reads one generation per request. G1 serves uncached HTML; the following cache design is a later optimisation. Use immutable asset URLs and cache by site, target, route dependency digest, locale and variant. Reuse unchanged pages. Compute semantic HTML, metadata and redirects without browser JavaScript. Never share private or personalised responses. A content correction creates a snapshot, not a source build.
6. **Recover.** Restore a retained compatible pair as a new activation. A content-only or build-only restore makes a new candidate with fresh validation and approval. A correction starts from live, not draft. Three-way compare each affected field against the working draft. A divergent draft date blocks its later promotion until resolved. Never roll back enquiry receipts with page content.

Example: live carries `Tides`, 14 May and Artist A1. A draft has a new title and Artist A2. Approving a correction to 16 May includes only the date change on the live base. A later edit to A2 does not affect that release. The next draft retains its private title and carries 16 May unless there was a conflicting date. An older outstanding approval cannot undo the fix.

Default shared editing comes first. Optional independent spaces use explicit source revisions, common ancestors and conflict reports. No silent merge, no syncing secrets between stages and no editing visitor storage. A promotion reuses compatible artefacts but gets a new target-specific approval; differing public configuration must be reviewed.

The [management writer generation](architecture/30-updates.md) controls who can write, not what visitors see. If delivery state cannot be established, display unknown. Reconcile before retry or rollback; never overwrite a newer release from a stale failure screen.

## 6. Plugin power and limits

The kernel owns identity, permission enforcement, schema integrity, durable revisions, approvals, audit and a recovery UI. Everything else must justify privileged access. Let plugins replace a collection screen or review workflow, register fields, commands, editor surfaces, template slots, routes, events and integrations through documented interfaces. Use the first-party forms plugin to prove the same SDK. No special PostHog branch in core.

A manifest declares ID, version, compatible host range, exact dependencies, contributions by runtime, requested grants, data ownership, migrations, export and disable behaviour. Detect cycles and competing replacement slots. Require an explicit winner. A theme can restyle a form without gaining submission access. Grant changes need review. Preserve owned data on disable. Protect a safe-start path that bypasses all replacement UI. Keep compatible old packages for rollback; a security revocation blocks unsafe reactivation.

G1 uses no external plugin code. Prove an ordinary core field against the contribution interface. At G3, start with reviewed pinned packages. Authorise extensions as distinct service principals through the operation registry, never an ambient database connection. Deny approval and activation to plugin identities. Prepare transforms receive only the permitted public projection. Run third-party server code out of process without database, pointer or secret access; host replacement UI on an isolated origin with a scoped message bridge. Do not load arbitrary code on the management origin. Enforce import boundaries for maintained modules, but do not treat them as isolation. In-process code is fully trusted core code, not a sandbox. Keep the approval and recovery screens on a protected origin. Do not assume a package boundary alone preserves licensing independence. Confirm network reciprocity and proprietary extension terms before granting an [extension permission](architecture/33-licensing.md#still-open).

## 7. Single VPS first, optional edge later

Target one Compose command after installing Docker and supplying a hostname. Local reverse proxy, management with bundled admin and background jobs, PostgreSQL and independent static delivery through the gateway. Local media, private review and delivery volumes have distinct permissions. A public route must never expose staged or private storage. Each independent frontend gets its own origin and stage policy. Protect non-public stages on every request, not just with noindex. No vendor login or hosted datastore required.

If management or PostgreSQL stops, an uncached visitor read must still work from the currently active release. One VPS is a shared failure domain: losing the host still loses availability. Back up database, collaboration logs, original media, artefacts, stage journals and retained packages together. Keep recovery secrets separate. Restore on a clean host, verify dependencies and permissions before opening traffic. A public snapshot is not a portable site backup.

Forms requiring acceptance during management outages need a separate durable intake path with its own receipt store and idempotency keys. Do not claim receipt on failure. Retry external delivery from a durable queue; distinguish accepted from forwarded. The optional edge adapter must prove conditional switching, cache isolation, cold reads, rollback and independent receipts before parity. No edge service is on the G1 critical path.

## 8. What to prove next

**Start with the schema boundary, not the dashboard.** The earlier JSON experiment accepted a missing artist and a numeric credit where a string was declared. Next use a synthetic exhibition and an admin-defined artist collection. Add and rename a field without source changes, reject invalid writes, then prove that a restricted artist is absent from read results, counts and discovery. Run the same operation cases via an editor, HTTP and MCP. Compare against the earlier JSON control. No UI-only validation. If this requires special-casing a gallery, revise the design.

| Gate | Failure to inject | Required observation |
|---|---|---|
| G1 | Kill management after switching release 7 to 8 but before recording the result. Retry a different request approved against 7. | Cold load shows 8, audit reconciles once and stale activation fails. Repeat before switching; 7 must survive. |
| G1 | Pair a template expecting a text field with an incompatible projection. | Freeze fails with the template and field identified. Nothing blank silently ships. |
| G1 | Queue an old scalar patch and text update across a schema change. | Neither mutates the new head; the editor can recover the pending edits. Test full type migration later. |
| G3 | A replacement screen or plugin attempts approval or private field access. | Denied at the server. Disabling restores the built-in route and retained data. |

**Review record:** Claude challenged the original design on split live state, in-process extension authority, undeclared template dependencies and migration races. All four objections changed this draft. Full extension loading, destructive schema changes, cache reuse, branching, Workers and commercial hosting stay out of G1. A single test target does not prove distributed activation. The publication fence, identity component, rich text editor and plugin isolation still need experimental evidence. No provider or production launch is approved. The [licence](decisions/direction.md#licence--25122026) was decided later.
