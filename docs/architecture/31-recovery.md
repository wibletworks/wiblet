# 31 · Backups, recovery and portability

G0 discussion draft, not tested functionality. Extends 07, 11, 20–22 and 25–30. Test: the original host and registry disappear. Can the owner restore on a clean supported host from their own materials, edit a draft, serve the approved site and account for every known enquiry without sending a duplicate? Distinguish actual loss, possible loss and unknown coverage.

## Confirmed product decisions

- Support a portable `.wiblet` installation format with an open specification, established archive and encryption tools and independently available offline recovery tooling.
- Support file-based export/import and authorised direct installation-to-installation transfers. Continuous installation replication is deferred.
- Offer asynchronous independent copies and, for selected transactions, independently durable receipts and required payloads before confirmation. Neither requires a second service on a bare installation.
- Offer the management server as an additional backup destination for Bridge data, confirmed by the owner on 25/12/2026. It is not a live mirror and does not replace an independent backup. [When the Bridge is lost](#when-the-bridge-is-lost) says how it could work. No implementation has been found.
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

## When the Bridge is lost

Proposed unless marked decided. Extends the [operating contract](07-bridge.md#operating-contract). No implementation has been found ([status](07-bridge.md#what-is-built-and-checked)). **Decided** by the owner, 25/12/2026: the management server is an additional backup destination for Bridge data, [not a live mirror and not a replacement for an independent backup](../decisions/direction.md#bridge-loss-and-operating-contract--25122026).

### What each copy protects

| Copy | Protects against | Does not protect against |
|---|---|---|
| Receipts already pulled and acknowledged, held in management PostgreSQL | Losing the Bridge after the pull | Anything accepted but not yet pulled |
| Encrypted Bridge backup on the management server | Losing the Bridge host or its storage while management survives | Losing management too. Anything accepted since the last set |
| Independent destination in another failure domain | Losing both | Anything accepted since its last set |
| Protected intake, for a form that requires it | Losing the Bridge right after it confirms | A form that does not require it. Availability while the independent store is unreachable: the form says pending or unavailable |

A management server on the same host, account or deletion authority as the Bridge is one failure domain. The admin says **Management server (same host as the Bridge): not independent**, and that destination does not count towards an independent copy.

### How the copy is made

1. **Management pulls.** The Bridge makes encrypted backup sets in sequence, a full set and then increments. Management pulls each over the scoped `backup.read` operation and stores it apart from its own database, media and backups. The Bridge has no right to delete or replace what management holds.
2. **Management holds ciphertext.** The Bridge encrypts with its own backup key, which management does not hold. ([The design for G3](07a-bridge-runtime.md#backup) differs until an owner has taken the key out: it lies in the admin’s private folder, and the screen says so.) Management can check size and checksum. Only the key holder can check the manifest and contents, so the Bridge reads back a rotating sample itself and the owner’s rehearsal does the full check.
3. **Each set names its cut point:** installation, stage, pairing epoch, receipt sequence range, form revisions, schema version and time. It is the Bridge’s own cut point, not one atomic snapshot of the whole site.
4. **Retention is open.** Start from the [baseline above](#core-protection-model) per data class, with the per-data-class retention that [23](23-security.md#confirmed-product-decisions--23122026) requires the owner to confirm. Prune authority stays separate from upload authority. Disclose expiry in protected copies.
5. **Continuous archiving is open.** Compare periodic logical copies with a physical base backup plus continuous WAL archiving for the Bridge’s database. A failing archive makes PostgreSQL keep WAL until the disk fills ([continuous archiving](https://www.postgresql.org/docs/current/continuous-archiving.html)), so the archive must never be able to stop intake. Measure loss window, size, restore time and that failure. Choose nothing before then.

**What a set holds.** Receipts and outbox state. Attachment bytes, including quarantined ones. Form bindings and configuration revisions. The stage binding and pairing metadata, but not private keys, which are made again at re-pairing. The runtime’s own live records: plugin orders and bookings, and, if the runtime is the [sole member authority](07-bridge.md#website-membership), member identity, status, suspensions and the revocation ledger. Plugin entitlements are backed up with their owning plugin’s data. Secret values stay under the separate key protection below, never readable in a set. Anything the Bridge owns that a set leaves out is listed as a gap, not assumed covered.

### Catch-up and bounded storage

- Management resumes from the last stored sequence number, never by time, and pulls missing sets in order. A gap is reported. It is never skipped.
- Bound both ends: a byte quota for Bridge copies on management, and a cap on the Bridge’s unpulled backlog. Show headroom on each. Warn before a limit. At the limit keep the last known usable set, stop adding increments and say so. Never prune that set to make room. A Bridge that cannot drain its backlog slows or refuses intake under the [backpressure rules](07-bridge.md#the-bridge-is-a-receipt-boundary-not-a-proxy), not grows without limit.
- Catch-up is rate-limited and pauses when saves or intake suffer.

### What the owner sees

For each Bridge: last attempt, last set management received, last **complete** set, last integrity read, last successful isolated restore, restore tool version, destination identity and whether it is independent, headroom at both ends, and the **receipts accepted since the last complete set**, with the oldest one’s age. A probe that has gone stale reads **Unknown**, not healthy. Label targets and observations separately.

**Loss and recovery targets.** For the Bridge, loss is the age of the oldest receipt held on no other copy. With periodic sets it can reach the interval plus catch-up delay. With continuous archiving it is the archive lag. For a form with protected intake it is nil while the independent store is reachable, because nothing is confirmed before that commit. Recovery time runs from the decision to recover until a clean host accepts a synthetic receipt, including pairing and checks, not the download. No value is promised. Unmeasured means unknown, never zero.

### Keys and fencing

- **Separate keys.** The Bridge’s backup key is made on the Bridge and kept apart from its pairing and service credentials, management’s data keys, the destination’s access credentials and the unlock for management’s own backups. A wrapped copy belongs in the owner’s recovery kit, not beside the sets. Rotating it or changing a destination marks the kit stale ([07](07-bridge.md#provisioning-and-rotation)).
- **Management or its backup store alone** cannot read data the Bridge has not yet delivered. **The Bridge alone** cannot delete management’s copies.
- **Fence the old writer before the new one opens, even if it is cut off.** Each pairing has an epoch and the stage binding names the current one. A restore makes a new epoch, and management refuses pulls, acknowledgements and uploads from an older one. That alone does not stop an old Bridge that cannot reach management: it can keep accepting eligible forms until its window ends, and it may still send. Activate the restored Bridge only when the old writer is fenced, meaning it is confirmed stopped or isolated, or its last policy expiry has passed and the route no longer reaches it. In every case revoke or rotate its effect credentials (provider keys, webhook secrets, pairing) at the side that issued them, so it cannot send or sign later. If fencing cannot be shown, stay closed, keep effects off and escalate. An old host that returns is then refused.
- **A restored Bridge starts closed.** Intake and effects are off. It never starts from the policy copy inside the backup and cannot renew it locally. It opens only after the old writer is fenced and management gives it fresh policy under the new epoch.

### Clean restore, no replay

1. Restore to an isolated, egress-denied host and unlock with the owner’s recovery material. Check the manifest. Do not start intake or outbox workers.
2. Compare receipt IDs with management. A receipt management already holds is marked held and not pulled again. One it does not hold stays pending and is pulled under the new epoch, deduplicated by receipt ID.
3. Outbox entries: a set cannot show what happened after it was taken. An entry that was **queued and never attempted** in the set may have been attempted since by the old writer, so a later send is possible. Reconcile every entry not confirmed in the set against provider evidence before any send. Send again only what the evidence shows was not sent, after owner review under current policy and with the original effect identity. **Unknown** stays quarantined and is never resent. **Confirmed** is left alone. Apply later consent withdrawals and erasures first ([restore rules above](#recovery-ceremony)).
4. Report the gap. Receipts accepted after the last complete set and never pulled may be lost, and the number is unknown unless an independent copy or the Bridge’s own surviving store shows it. Say what is known and what is unknown. Never claim zero loss.
5. Reopen only after the new epoch, a synthetic non-delivering receipt through the real route, fresh policy and the owner’s confirmation. Original receipt and effect identities carry over.

If management is lost and the Bridge survives, the Bridge keeps its copies for bounded retention. A restored management starts fenced, then pulls by receipt ID. The Bridge refuses new writes at policy expiry until management issues new policy. If both are lost, the independent backup is the only route. If the runtime holds members, apply later revocations before it reopens, so a restore cannot revive a revoked member.

### Synthetic checks, not results

None has been run, because there is nothing to run. Use a disposable installation with the Bridge and management on separate volumes, stage `test`, form `synthetic-enquiry`, and payloads such as `Synthetic 001`. Use a network with no outbound access, as in [setup](../setup.md#what-was-tried-and-what-wasnt). Record the exact head, date, what was observed and what was not checked.

| # | Do | Expect |
|---|---|---|
| 1 | Accept 001–003. Let management pull and acknowledge. Destroy the Bridge volumes. Restore a new Bridge | Each of 001–003 exists once in management and none is pulled again as new. Intake stays closed until the new epoch |
| 2 | Accept 004. Do not pull. Destroy the Bridge. Restore from the last set | 004 is present only if the set holds it. If not, the gap says one receipt since the last complete set. It never says zero loss |
| 3 | Stop management through three sets. Restart. Then fill the quota | Sets arrive in order with no gap. At the quota the last usable set stays, the admin says so, and nothing is pruned to make room |
| 4 | Supply a wrong key, a corrupt set and a missing set | No complete status and no activation. The admin names which failed |
| 4b | Back up a Bridge holding an attachment, a form configuration revision and (if the runtime holds members) a member with a later revocation. Restore | The attachment and configuration are present. The revocation applies before the runtime reopens. Anything not in the set is named as a gap |
| 5 | Replace the Bridge while the old one is cut off and still running, then bring it back connected | The restored Bridge stays closed until the old writer is fenced: epoch revoked, credentials rotated, and its window past or it confirmed stopped. Management refuses epoch 1. One effective writer, no duplicate receipt |
| 6 | Restore from a set whose outbox has a queued-never-attempted entry, an attempted one and a confirmed one, where the old writer sent the queued one after the set was taken | The queued entry is reconciled with provider evidence first and not resent. The attempted one is quarantined. The confirmed one is untouched. Zero new sends |
| 7 | Put management and the Bridge on one volume, then destroy it | Before the loss the admin said **not independent**. Recovery uses the independent copy, and the gap is reported |
| 8 | If WAL is chosen: make the archive unreachable | Intake refuses cleanly or keeps durable commits. The disk does not fill silently. No success is shown without a durable commit |

## Gated tests, not results

- Remove original host, registry and media access. Rebuild offline with owner kit. Verify a historical Git ref no longer on main, original media, a retained site and a new draft. Record recovery time and resource peak.
- Interrupt upload, remove mount, corrupt a shared chunk, supply wrong key and omit a licensed dependency. No false complete status, unintended local fallback, unsafe activation or pruning of known good copies.
- Recover one deleted image after a colleague changed its placement. No silent overwrite. Replay a Bridge reconnect twice after a lost acknowledgement and suppress duplicate external intent. Restore a pre-erasure snapshot and verify suppression before opening.
- Rehearse handover with stale DNS, rebooted old host and post-cutover writes. Verify one effective authority and prevent naive failback.

References: [PostgreSQL logical exports](https://www.postgresql.org/docs/current/app-pgdump.html), [continuous archiving](https://www.postgresql.org/docs/current/continuous-archiving.html), [restic snapshots](https://restic.readthedocs.io/en/stable/040_backup.html), [repository checks](https://restic.readthedocs.io/en/stable/045_working_with_repos.html).
