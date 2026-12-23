# 31 · Backups, recovery and portability

G0 discussion draft, not tested functionality. Extends 07, 11, 20–22 and 25–30. Test: the original host and registry disappear. Can the owner restore on a clean supported host from their own materials, edit a draft, serve the approved site and account for every known enquiry without sending a duplicate? Distinguish actual loss, possible loss and unknown coverage.

## Confirmed product decisions

- Support a portable `.wiblet` installation format with an open specification, established archive and encryption tools and independently available offline recovery tooling.
- Support file-based export/import and authorised direct installation-to-installation transfers. Continuous installation replication is deferred.
- Offer asynchronous independent copies and, for selected transactions, independently durable receipts and required payloads before confirmation. Neither requires a second service on a bare installation.
- Support explicitly imported, editable starter projects with site source, components, templates, schemas, design defaults, permitted dependencies and documentation. Keep fresh installations bare. Build starters from an allowlist, not a production backup: exclude customer and operational data, credentials, private history and grants. Check redistribution rights and require normal approval for executable dependencies.

## Choose the outcome first

| Need | Operation | Never implicit |
| --- | --- | --- |
| Revert design | Select an eligible retained release | Restore business records |
| Recover one item | Extract in isolation and propose a new revision | Overwrite newer values or republish |
| Survive host loss | Encrypted, independent installation recovery set | Assume original storage exists |
| Give source to a developer | Authorised Git bundle, retained refs and development instructions | Customer database, production grants or secrets |
| Supply a host | Approved files, permitted renditions, redirects, headers and runtime requirements | Editable CMS or guaranteed independent live services |
| Move a site | Verified staged restore plus final delta and authority transfer | Two active schedulers or automatic transfer of third-party accounts |

## Core protection model

Bare installation includes local recovery tooling and a destination interface. No vendor account, mandatory SaaS or plugin to restore the reference installation. Offer a mounted path (including NAS or removable disk) and S3-compatible target. Detect missing mounts, wrong volumes and insufficient space before writing. Verify the destination identity, not just a pathname. Keep media storage and backup destinations distinct. Show shared host, account and deletion risks; a second directory or prefix is not independent. Recommend separate failure domains, restricted deletion authority and an offline or immutable copy. Do not treat sync or replication as version history.

Proposed opt-in baseline after destination and key verification: nightly coordinated snapshot, retain 7 daily, 4 weekly and 6 monthly points, plus explicitly protected milestones. Count retained points, not duplicate copies. Retain the last known usable set on failures. Show upcoming prune impact and holds; separate prune authority from upload. Protect the full dependency closure and shared chunks against concurrent pruning. Apply retention to personal records, disclose expiry in protected copies, and reconcile erasures on restore. No automatic remote uploads on a fresh install.

## What makes a recovery point complete?

1. Acquire a scoped backup lease, prevent incompatible migration and garbage collection, and record installation identity, platform/build versions, time, schema and expected storage profiles. Finish immutable object writes before committing references. Coordinate a consistent PostgreSQL snapshot with the manifest enumeration using the same snapshot or a controlled writer pause. Never copy a live database directory as ordinary files.
2. Capture acknowledged content, spaces, text updates and checkpoints, operational data, receipts, workflow state, audit, plugin stores, current release and source pins. Include database extension prerequisites and a recipe to recreate scoped roles, not unrelated cluster credentials. Retain matching source history, private proposals, release refs, package closure, reviewed source/build inputs, migrations, docs and public artefacts. For external Git distinguish retained Wiblet history from the complete remote incl. independent branches, submodules and large-file objects. Enumerate omissions. No media in Git.
3. Copy exact immutable media versions, including originals and non-reproducible placements or renditions. Include approved public output even if derivatives could be regenerated. Protect application data keys and recovery metadata separately from the backup unlock material. Include or reference an independently held offline bootstrap pack: compatible images, restore tool, instructions, architecture, licences and dependency inventory. Verify without original host, registry or live bucket.
4. Record separate cut points for each Bridge, plugin-managed external store and hosted dependency. A disconnected peer is unknown. Require a versioned backup/restore contract or provider-specific verified procedure. Report per-capability coverage and gaps, never pretend a distributed snapshot was atomic. Test actual offline rights and distinguish preserved historical bytes from authority to execute them.
5. Stream encrypted data through a maintained implementation. Check every required object and record an authenticated manifest before marking a point complete. An interrupted upload remains incomplete. Release leases safely. Record capture time separately from completion time, byte counts, coverage, warnings and evidence. Derived search indexes, caches and debug traces are regenerable or excluded by default.

## Cost and evidence

Evaluate PostgreSQL pg_dump for the small-host logical baseline and restic for deduplicated encrypted storage. Repeated logical exports can still be expensive. For tighter loss targets evaluate physical base backups plus continuous WAL archiving; require continuous coverage of referenced media, packages and independent intake too. A DB timestamp alone is not a whole-site recovery point. Keep logical export for cross-host portability. No custom archive engine. Portable transfer packs must contain all required bytes or an explicit offline companion set, not just a snapshot ID.

Show last attempt, last complete independent copy, last integrity read, last successful isolated restore, restore tool version, observed duration, outstanding data gaps and oldest unprotected receipt. Label targets vs observations. An old rehearsal is not proof for a new snapshot. Offer light checks after each run, periodic rotating readback and optional scheduled full rehearsals on a separate suitable host. Bound resource use and pause if normal saves or intake suffer. Alert independently of the failing destination.

## Recovery ceremony

Provide an offline human-readable recovery kit and host CLI independent of the admin. Owner controls decryption material outside the backed-up server; support separately held recovery access, verify an actual unlock and explain permanent loss if every key is gone. Protect key rotation across retained points. No Wiblet Works escrow by default. Separate decryption from authorisation to become owner. Sensitive exports need explicit authority and audit. Never place plaintext tokens or keys in manifests, CLI history or logs.

Restore to an isolated, egress-denied clean target. Treat archives, SQL and plugins as executable risks; verify provenance, bound extraction, inspect before activation, quarantine unknown code and never run restore hooks with host privileges. No production routes, schedulers, sends, external sync, callbacks, inherited sessions or active Bridge pairings. Restore data keys without silently restoring provider access. Establish authorised recovery access locally. Validate counts, links, media bytes, plugin data, retained and current releases, docs, sign-in, a draft edit and a synthetic form where installed. If a required package is missing, preserve inspect/export recovery but block full activation. Keep secrets and customer payloads out of reports.

Before reopening reconcile newer consent withdrawals, erasures, revocations, completed external effects and pending receipts using surviving independent evidence. Without evidence keep risky capabilities paused and disclose possible loss. Preserve original receipt/effect identities across re-pairing. Never replay an unknown send or restore a revoked grant as active merely because the copy predates revocation. Restore operational records by domain-specific reconciliation, not a generic row merge. Validate a selective editorial restore against current schema, link access and current revision; resolve conflicts in a workspace. No unattended production restore.

## Transfer and agency exit

Preflight licences, dependencies, domains, DNS, source, storage, entitlement, provider ownership and credentials separately. Prefer a purpose-built least-data transfer export, not an agency-wide backup. Rehearse with no agency credentials. Pre-copy immutable bytes, pause affected old writers, drain or record in-flight work, capture final consistent delta, compare manifests and reconcile independent intake. Withdraw old write authority before enabling a fresh destination generation. A copied database lease cannot fence another host. Verify old host isolation, externally controlled endpoint ownership and service credential rotation. Keep a disconnected old host from resuming on boot. If that cannot be established, keep effects off and escalate. Switch traffic deliberately and verify actual public release and intake. After new writes, failback needs reverse reconciliation. Retain old data only under agreed custody, retention and retirement instructions. Separate owner transfer from a same-owner move or non-producing development clone.

## Independent review amendments

Claude Sonnet flagged two owner-facing gaps. Adopt a verified kit checklist: destination identity and access recovery instructions independent of the host, offline tools and versions, separately secured repository unlock and data-key recovery material, wrapped historical application keys in the set, owner recovery procedure. Do not bundle all factors beside the archive. Mark kit stale on any relevant rotation or destination change until tested from a clean environment through actual decryption of a protected synthetic record.

Distinguish local acceptance from protection against total host loss. Offer optional protected intake per workflow: require durable commitment of receipt, necessary payload and attachment versions to an independent failure domain before confirming. If unavailable, preserve attempt identity, return explicit pending or unavailable status and support safe status checks; never silently downgrade. Replicate effect evidence separately and reconcile unknown sends. Asynchronous copies reduce exposure but cannot promise every acknowledgement survives. Test loss immediately after confirmation under each policy and show the actual gap. No standing external dependency for bare installations.

## Gated tests, not results

- Remove original host, registry and media access. Rebuild offline with owner kit. Verify a historical Git ref no longer on main, original media, a retained site and a new draft. Record recovery time and resource peak.
- Interrupt upload, remove mount, corrupt a shared chunk, supply wrong key and omit a licensed dependency. No false complete status, unintended local fallback, unsafe activation or pruning of known good copies.
- Recover one deleted image after a colleague changed its placement. No silent overwrite. Replay a Bridge reconnect twice after a lost acknowledgement and suppress duplicate external intent. Restore a pre-erasure snapshot and verify suppression before opening.
- Rehearse handover with stale DNS, rebooted old host and post-cutover writes. Verify one effective authority and prevent naive failback.

References: [PostgreSQL logical exports](https://www.postgresql.org/docs/current/app-pgdump.html), [continuous archiving](https://www.postgresql.org/docs/current/continuous-archiving.html), [restic snapshots](https://restic.readthedocs.io/en/stable/040_backup.html), [repository checks](https://restic.readthedocs.io/en/stable/045_working_with_repos.html).
