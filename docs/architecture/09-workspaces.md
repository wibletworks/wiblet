# 09 · Workspaces

G0 product direction and proposed mechanics · [Publishing](08-publishing.md) · [Collaboration](10-collaboration.md) · [Core](01-core.md) · [Bridge](07-bridge.md)

**Main is where everyday editing happens. It is not the public website.** A workspace is a shared line of work. A release freezes an explicit selection against a destination. A stage serves one active release. A deployment is an attempt to activate it. A merge changes a workspace, never a stage.

## First minute

Open Pages normally to edit in Main. Choose **Try in a workspace** to explore a redesign. Show the source checkpoint, whether it includes unpublished work, who can enter, and a private preview. Offer **Start from live** for a correction. Show the current workspace beside the page title and target hostname in the publish confirmation. Switching workspaces must not retarget a pending save. On return, restore the last page and distinguish pending, saved, reviewed and live.

| Action | Contract |
|---|---|
| Create | Start from an authorised workspace checkpoint (including another proposal) or historical release (historical forks deferred). Preserve its exact base even if its parent changes or is archived. No inherited grants. |
| Collaborate | People and scoped agents can work together. Presence, comments, selections and revision history belong to that workspace. Anchor comments to stable field or element IDs and a revision. Mark detached comments rather than guessing a new target. |
| Compare | Pin two revisions. Offer working previews at the same route, viewport and fixture context, plus a change list. For multiple proposals fork one checkpoint and identify later drift. |
| Update from Main | Preview incoming changes and reconcile with local edits. Never silently follow a moving parent. |
| Bring across changes | Select explicit fields, entries or reviewed build changes. Show required dependencies and changes elsewhere before accepting. |
| Merge into Main | Apply the reviewed selection as an attributed checkpoint against the expected Main head. Keep source history. |
| Create release | Prepare a target-relative candidate for eligible content without requiring a merge first. Follow the normal policy, preview and approval path. |
| Archive | Stop workspace writes, revoke workspace previews and end workspace-only jobs. Retain history, dependent bases and release artefacts. Do not unpublish or delete content. |

## What travels

Pin a consistent checkpoint of acknowledged revisions and reference unchanged immutable objects rather than copying the entire site. Track stable IDs, ancestry, tombstones, selected changes and previous integrations. Preserve references through archival. Forking does not create new page IDs. Independent duplication does. A release-derived workspace uses retained published inputs, never private drafts from that time. Missing source or incompatible dependencies must be reported; allow inspection without running unsafe historical code.

Include pages, navigation, schemas, media references, design settings, compatible plugin configuration, and reviewed source/build references. Never fork credentials, permissions, customer records, live jobs, submission inboxes or inventory. Optional Git branches mirror source changes only. Pin reviewed commits and build digests; advancing Git cannot mutate an approved release. Code changes require a compatible build, not a blind field merge. Reject incompatible migrations and route collisions before applying any changes.

## Direct publication without accidental changes

**First implementation boundary:** direct publication is for compatible content and settings only. The layout below selects an already deployed variant. New executable code, template builds, plugin upgrades and schema changes must first be integrated and checked in Main. This does not publish Main or include unrelated drafts. Block builds that cannot isolate the intended changes.

1. Live P10 has **14 May**. Main M20 includes an unrelated unfinished sponsor banner. A designer forks M20 for a new exhibition layout. Separately, production is corrected to **16 May** in P11.
2. The designer chooses **Create release → Production**. Pin a single acknowledged source checkpoint, target generation and dependency set. Show pending local changes as excluded; never imply all collaborators have synced. Derive the selected change from the fork and its recorded work, not the entire difference between the workspace and P11. Apply only that selection to P11. The banner is inherited draft content, not part of the selection. If the design needs the banner, show the dependency and block until included with permission or removed. A build containing unrelated code needs a clean rebuild or expanded review.
3. Preview the real combined result: new layout, **16 May**, no sponsor banner. Compare changed fields to their recorded origins. If both sides changed the date differently, stop for a choice. If the live generation changes, require fresh comparison and approval. The original workspace preview is not approval evidence.
4. After activation, record the exact delivered changes and offer **Bring live changes into Main**. Do not overwrite Main automatically. Preserve the banner. If the update conflicts, label the affected content and block a later stale publish until reconciled. Other independent work may continue. Mark already integrated changes so retrying does not apply them twice.

### Guard against inherited changes

Recorded work means local operations since this workspace’s fork, not everything in its ancestry. Keep explicit imports and their origin chains distinct. On each selected field and dependency, compare its starting revision, last common published ancestor and current target. If a change relies on inherited unpublished work, show the complete live-to-candidate difference and require explicit inclusion and authorised review, or reapply the intended edit to a clean live base. Never promote a whole field as a side effect of selecting one operation. An unknown origin or missing permission blocks inclusion. A live-only change is not itself evidence of an inherited draft.

Example: Main rewrites an intro, B forks Main and C forks B. C fixes a typo in that intro. The rewrite is not C’s work. Block the one-click correction and offer **Correct live text** or **Review full rewrite**. The latter requires rights to all affected material. A merge into Main must use the same origin checks.

Frozen releases live independently of their source. Before archiving, list scheduled releases and require an authorised keep or cancel decision. An activation past its commit point cannot be cancelled; never interrupt a switch. A retained schedule must still pass current policy at execution. Archiving does not confer read access or revoke a live public release.

## Collaboration and privacy

Key collaboration rooms and pending writes by installation, site, workspace, document and epoch. Check membership on entry, reconnect and commit. Merge only against acknowledged checkpoints; on a stale target recompare. Default to session memory for author-only recovery. If persisted, encrypt per user and session with short expiry; never put recovery text in a different workspace. On sign-out, account switch or access loss clear protected buffers, persisted copies and session keys. Warn before voluntary discard when safe. Recheck access before displaying or restoring protected material; discard it on expiry. Never apply a delayed operation to the currently open workspace by default.

Private previews require authenticated, expiring access, isolated origins, no shared caching and no production writes. Recheck access to the underlying material. Do not expose restricted records through comparisons or previews. Enforce current object and originating access restrictions on every read, including inherited revisions in descendants, previews, comparisons and assets. Invalidate outstanding preview access on revocation. A child invitation alone cannot grant access to a revision restricted to the parent’s members. Site-wide readable material remains available without parent membership. Agents face the same permission checks, quotas and audit as equivalent users. Apply [Full Owner and Never expires](../specification.md#full-owner-and-never-expires) to approval and publication. Workspace creation never grants production authority. Automated proposals use isolated changesets, test services and explicit review. Only source work needs a separate working copy. No embedded assistant.

Applying a [changeset](10-collaboration.md) uses the same origin, dependency, current-access and conflict checks as bringing across selected work. Keep source discussions there; offer explicit links for authorised unresolved issues on the receiving checkpoint. Archived threads remain read-only under current permissions. Cancel outstanding assignments and invalidate unaccepted proposals on archive; preserve applied attribution.

## Review disposition

Claude supported the direction, not immediate activation. Adopted inherited-field checks, descendant access checks, independent release lifecycle, pinned source checkpoints, private recovery and a Main-first restriction on structural changes. Defer multi-proposal comparison UI, Git mirroring, historical forks and advanced reconciliation controls. This does not defer ordinary shared editing in Main.

## Evidence before enabling

G1 still proves one shared Main workspace. Reserve workspace identity in the model now; defer independent histories until the following scenarios pass. These are planned acceptance checks, not runtime results.

- Fork three alternatives from the same checkpoint. Edit the same heading independently while two collaborators edit one proposal. Check histories, presence and previews for cross-talk.
- Disconnect during an edit, switch workspace, revoke membership and reconnect. Reject the old write without losing recoverable input or revealing fresh restricted data.
- Exercise the P10 → P11 case above, including a changed date, a hidden dependency, an advanced target and a duplicate integration retry.
- Reproduce the nested typo case. Revoke parent access and invite a child-only user. Neither may obtain restricted data through a comparison, preview or asset URL.
- Archive with a scheduled release and during activation. Verify keep, cancel and reconciliation after a lost reply.
- Archive a parent with an active child, then recover a retained release. Verify previous credentials and running jobs do not return.
- Ask an unfamiliar editor to identify the active workspace, what visitors see and what publishing will exclude.
