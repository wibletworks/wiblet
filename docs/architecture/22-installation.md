# 22 · Installation, hosting and recovery

G0 exploration, not a deployment guide. [Confirmed constraint](../decisions/direction.md): the complete reference installation starts with one Docker Compose command on a single VPS. No external account, provider or vendor runtime dependency. This is a start-up promise, not a claim of high availability. Roles, packaging and operator workflows below are proposals. No minimum machine size or recovery time is proven.

## What the owner chooses

Start with one site and a complete local installation. In Hosting, ask **Where should visitors get the website?** separately from **Where does Wiblet run?** Show the selected stage, actual destinations, last successful check, data locations and dependencies. Start with simple defaults and let an owner move one responsibility at a time. No provider selection in page code.

The owner named [two shapes](07-bridge.md#two-shapes) to build around, 25/12/2026: **everything on one server**, which is the first row, and **the front end at an edge that talks to the Bridge**, which is the third. The others are what an owner can still arrange.

| Arrangement | Good fit | What survives a management host failure? |
|---|---|---|
| Everything on one server (default) | Small self-hosted site, fewest moving parts | Nothing on that host. Stopping only the admin process is a different failure. |
| Static release elsewhere, intake on original host | High read traffic with non-critical forms | Copied HTML, CSS, scripts and public assets; no new submissions. |
| Static release elsewhere, independent Bridge and receipt storage | Enquiries must continue during maintenance | Published pages and bounded intake while policy is valid and capacity remains. Follow-up can be delayed. |
| External frontend or custom runtime | Owner-managed delivery | Only what its verified dependency map supports. Report rather than assume independence. |

A managed service could run these same profiles for an owner. Charge for operation, updates, monitoring and restore assistance, not unlocking self-hosted capabilities. No shared tenant design required. Every self-hosted installation has a [Bridge](07-bridge.md#two-shapes), which on one server is the web server too. For each destination show whether it is Wiblet-managed or an owner hand-off. Do not call an exported ZIP deployed.

## From clean host to a working site

1. Operator provides a supported host, Docker Engine and Compose, persistent disk, a verified versioned distribution with pinned images and a private setup path. Support an offline bundle with images, local guides and licences, without starter projects or plugins. State disk, architecture and version requirements for each tested release. Domain routing, TLS and off-host backup are separate from boot.
2. Proposed start from the prepared directory: `docker compose up -d`. Refuse unsupported versions or mismatched existing installation identity. Initialise storage only once. If expected volumes are missing, stop rather than presenting a fresh setup wizard. Gate services on readiness; a single migration owner records progress. Interrupted start must resume or report a specific failed step without reseeding data.
3. Bind initial management to loopback or a trusted private path. Claim ownership using a short-lived single-use challenge obtained locally by the operator, not a public first-visitor race, default password or emailed link. Generate unique installation secrets locally on first start. Store recovery material separately. Never log reusable tokens. No unattended reopening of setup on restart.
4. Keep the installation bare. Offer connect [source](21-source.md), import an owner-supplied [site project](31-recovery.md), [developer setup](21a-developer-cli.md) or a distinct isolated restore. No samples or preinstalled plugins. When creating a site, set name, locale and timezone. Default to installation Git, private local files and built-in delivery. Configure hostname, private admin, TLS and stage bindings before exposure. No provider changes without permission.
5. Test a private draft, collaborative edit, media upload, build and preview after explicit import. Test a synthetic intake receipt only when configured. Verify readiness separately for admin, published routes, public media, intake and backup. Explain missing optional providers such as email; do not require email to run the admin. Record solo or team approval policy. Bind approval to exact candidate, stage, base and policy version. Under [Full Owner and Never expires](../specification.md#full-owner-and-never-expires) a Full Owner agent can give the same solo approval directly through MCP. Explicitly approve and publish the first release. Surface “No off-host backup” until a verified destination exists.

## What runs together

Logical roles, not a requirement for a container per feature. Prefer one management application and a worker role from the same release, with durable state outside replaceable processes.

| Role | Default | Boundary when scaling |
|---|---|---|
| Public delivery | Serve immutable release directories through a gateway, independent of admin requests | Point an approved delivery adapter at a static host or CDN. Do not expose management, source or originals. |
| Management | Admin, API, MCP, docs, collaboration and authorisation | Private by default. Separate public, admin and authenticated [preview](24-admin.md) origins behind the same gateway. Do not rely on process memory for acknowledged edits. |
| Worker and build | Durable jobs, processing and publication coordination. Run expensive builds serially initially. | Isolated execution for site and plugin code; no management credentials, Docker socket or deployment credentials. Refuse untrusted builds where isolation is unavailable. |
| PostgreSQL | Drafts, durable collaboration state, settings, operations, audit and job records | Start with database-backed jobs and outbox; separate a queue only when measured. No mandatory Redis. |
| Object storage | Private local filesystem for [managed media](11-media.md); independent public renditions | Support S3-compatible storage after copying and verifying object versions. Never use bucket paths as page identity. |
| Source and releases | Persistent private Git, package bytes, toolchain pins, manifests and ready-to-serve artefacts | External Git optional. Retain authorised source and release inputs independently of upstream. |
| [Bridge](07-bridge.md) | Always there. On one server it hosts the published site and its back end, in processes of its own, so pages load with management stopped. For independent intake use a separate process, credentials and durable receipt/outbox store with [policy expiry](23-security.md). | Separate compute **and storage** for outage independence. Admin pulls and acknowledges after local commit. Never proxy the entire management API. |

Restrict exposed ports to intended ingress. Support an existing reverse proxy without requiring a particular dashboard. Stages have separate routes, secrets, queues and service destinations; preview cannot fall through to Live. Discovery reports required capabilities, cost and new destinations before enabling them. A shared provider, disk, DNS service or credential can remain a common failure point.

## Deploy and operate

Build from a frozen candidate, upload to an inactive version, verify route and asset manifests, verify required Bridge contracts, then switch the selected stage and check the public result. Keep old assets and compatible form revisions for cached pages. If switching is not atomic, expose that limitation and require a tested transition plan. On provider timeout inspect the active release before retrying. Never silently rebuild from Git or withdraw a healthy release because admin is unhealthy. See [publishing](08-publishing.md).

Operator view: last verified Live version per stage, public probe, last acknowledged draft, queue age, receipt backlog, storage headroom, certificate expiry, last backup and last successful restore rehearsal. Include an independent host-side status and recovery path when admin is unavailable. Local diagnostics first; redact payloads and secrets. A single green container status is insufficient.

| Failure drill | Expected behaviour |
|---|---|
| Stop admin during a submission | Static routes remain readable. An eligible form inside its policy window persists before confirming. Any other form is refused clearly, with no receipt ([cases](07-bridge.md#outages)). Restart drains once by receipt; notification status is separate. |
| Lose object store or fill build disk | Existing self-contained release still loads. Block new affected releases, avoid pruning live inputs and reserve capacity for intake. Fail closed before acknowledging unpersisted writes. |
| Lose database | No successful draft saves. Co-located dependent intake stops. An independently stored Bridge can continue within tested bounds. |
| Lose the entire VPS | Only genuinely independent services survive. Restore to a clean host, not an empty replacement masquerading as the old site. |

## Upgrades are not website publishes

Offer update notices and manual application first. No unattended major migrations. Preflight core, plugin and Bridge compatibility, old cached forms, disk headroom, permissions, downtime and recoverability. Require a usable recovery point before migration. Stage pinned replacements; drain workers, checkpoint editing, pause affected writers, migrate under a lock, verify data and routes, then resume. Existing public files should remain served when possible. Declare intake downtime if the shared database must go offline.

If migration fails, keep writers fenced. Revert binaries only with a compatible schema. Otherwise fix forward or restore in isolation and reconcile newer writes first. Never discard accepted submissions by restoring yesterday’s database over today’s. Distinguish presentation rollback, software rollback and disaster recovery in both UI and CLI. [Plugin package rules](20-distribution.md) apply separately.

## Backup, restore and exit

A Git checkout is not a backup. Neither is an S3 bucket on the same VPS. Offer encrypted off-host snapshots to an owner-selected destination, including operator-managed offline copies. Show retention, last verified recovery point, actual restore duration and unprotected intervals by data class. Keep recovery keys separately accessible to the owner. Verify recovery without a vendor login or the original host.

- Capture a coordinated database recovery point, exact referenced object versions, Git pins, packages, site docs, release artefacts, settings, stage bindings and required encryption material under separate protection. Include operational records, pending tasks, receipt ledgers and external delivery IDs. Inventory external stores and note what requires independent recovery. Prevent garbage collection during capture. Use a brief write freeze where a consistent snapshot cannot otherwise be established.
- Restore first to a fenced installation with outbound effects, timers, public routes and external sync disabled. Verify integrity, owner access, private media, a historical release, draft editing and synthetic form processing. Rebind secrets deliberately. Require fresh Bridge pairing before pulling or acknowledging real receipts, fencing the previous pairing on transfer of authority. A restored copy cannot assume the old lease. Reconcile pending and already acknowledged receipts with the surviving Bridge and provider records. Quarantine uncertain sends; do not replay blindly.
- For migration, stop old writers, take a final delta and verify the destination before transferring write authority. Never have two active schedulers. After new writes, failback needs reverse reconciliation. Keep original data intact until the owner authorises retirement. A destroyed host with no surviving journal can lose writes since backup; disclose this, never claim zero loss.
- Provide separate source, deployment and protected installation exports. Document runtime dependencies and restore limitations. Managed-to-self-hosted transfer must pass the same restore test.

## Review and recovery controls

Claude review adopted fresh Bridge pairing, local secret generation, explicit first-publish policy and host-side safe mode. Require authenticated operator recovery that disables replacement plugins and restores built-in admin routes without bypassing access checks or changing Live. Rehearse a failing replacement after upgrade and a second restored installation attempting to claim receipts. Neither recovery route is proven yet.

## Evidence before committing to defaults

Run on a clean reference host with a synthetic site. Record idle and peak memory, build pressure, disk growth, latency under concurrent editing and intake, backup size, restore time and lost-write window. Compare a single host with offloaded static delivery, then independently stored intake. Test restart with missing volumes, interrupted upgrades, lost acknowledgements, stale form revisions and no vendor connectivity. Scale observed bottlenecks first; adding application replicas requires verified collaboration coordination, job leases and single activation authority. No high-availability, minimum VPS or zero-downtime claims yet.
