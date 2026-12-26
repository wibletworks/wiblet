# 21. Who owns the site source?

G0 design proposal. Direction: Git with owner choice of host. The defaults and delivery sequence below are recommendations, not shipped features. This covers a site's own source, not the Wiblet core repository.

## Owner experience

When the owner explicitly creates or imports a project, offer **Keep source on this installation**. Create a private Git repository on persistent storage with backup checks, not a public Git server. Owners see changes, previews and history. A developer with full source rights can take a normal Git checkout via a bundle and return a proposed change through the CLI. No hosted account or always-on connection. No attempt to replicate an entire forge.

**Connect a repository** instead, now or later. Pick the host, repository, site directory and integration branch; show the exact revision, detected site definition, requested access, backup coverage and any known external deploy hooks before confirming. Default to an owner-controlled dedicated private repo. Inspect without running code. An empty remote needs explicit seeding permission or owner import. Never initialise over existing files. An unrelated app needs an adapter or an explicit conversion plan, not an automatic theme import.

**Change source location** without changing where visitors go. One authoritative source per site. An installation can offer a default connection, but a site never inherits blanket access to other projects. No two writable masters or automatic failover.

| Connection | Baseline | Optional capability |
|---|---|---|
| Installation Git | Local history, proposals, acceptance, export | Later attach a remote through handover |
| Git over SSH or HTTPS | Fetch an exact revision, manual refresh, scheduled reconciliation, export patch | Push a dedicated proposal branch if explicitly granted; owner opens review manually |
| Native provider | Same Git contract | Repository picker, PR/MR, checks, authenticated events and review links as available |

Prioritise local and generic Git, then a [GitHub App](https://docs.github.com/en/apps/creating-github-apps/about-creating-github-apps/about-creating-github-apps) scoped to the selected repo. Test GitLab, Forgejo/Gitea and Bitbucket against the generic contract before claiming compatibility. Expose actual capabilities, not a provider-name assumption. Keep provider-specific review, identity and status APIs optional. Owner-hosted installations must be able to poll outbound only. [GitHub does not automatically redeliver failed webhooks](https://docs.github.com/en/webhooks/using-webhooks/handling-failed-webhook-deliveries); verify and deduplicate events, then fetch current state, never release from event payloads. Display last verified revision/time and distinguish stale, revoked and diverged.

## Give each value one home

| Authority | Examples |
|---|---|
| Site Git | Shells, bespoke pages, templates, components, styles, islands, small code-owned resources (e.g. an interface icon), custom plugin code, source dependencies and lockfile, code-defined field contracts/defaults, tests and site guides |
| Wiblet | Page instances, routes, navigation, content revisions, editable globals, SEO overrides, managed media references, workspace changes, installed package resolutions and configuration, grants and approvals |
| Private local files by default, optional S3-compatible storage | [Media library](11-media.md) originals, revisions and renditions. Git stores references only, never library files, LFS copies, bucket credentials or expiring URLs. |
| Other protected stores | retained packages, build inputs and outputs, separate operational data and secret storage. Never export credentials into source or public files. |

Example: Git defines `brand.primary` and a fallback. Changing its value in Wiblet creates a versioned change, not a commit. Explicit values survive a new fallback. Show inherited changes across affected pages before release. Bind by stable IDs, not paths. Removing a field, template or managed asset reference requires an impact report and mapping or migration before accepting an incompatible change into Main. Never silently discard values. A source-defined schema edited via admin becomes a source proposal; an admin-owned schema can generate read-only SDK types, never a second writable definition.

A site can require a plugin contract and version range; the [installation package plan](20-distribution.md) resolves actual installed versions and grants. A Git change cannot install privileged code or authorise a migration. A separately developed plugin can live elsewhere and ship as a pinned package. Merge matching [installation guides](20a-installation-docs.md) by version. Import page photography through the library and bind stable IDs, including on bespoke pages. Changing Git hosts leaves media in place. A full backup must independently preserve referenced objects and their revision mapping, not just bucket paths. A checkout alone is neither the finished site nor its backup.

## One change, multiple entry points

- **Developer:** clone, run a local preview with fixtures and the pinned SDK, change a component, test affected templates, submit a branch. Show the result in Wiblet with affected routes and contract changes. No production database required.
- **Designer:** import a bespoke page as a proposed change. Inspect contents, dependencies, missing media and route conflicts. Preview with a proposed page binding. Local acceptance records a commit; writable remote opens a proposal; read-only remote returns a patch and waits for the integrated revision. Never strand source in an admin-only overlay.
- **Agent:** a comment asking for a new hero links to a task, not a credential. Check [identity](16-identity.md) and task scope. Provide allowed files, component contracts and fixtures; accept a base-pinned patch. Validate the resulting tree, including changes to shared files. A page-only agent must request broader scope to edit a shared header. Attribute proposer and connector separately. Never treat commit email as proof of identity.
- **Editor:** update an opening date from Live. No checkout, branch, PR or provider availability needed if approved inputs are retained and compatible.

Define inspect, propose, compare, preview, accept and export once for UI, CLI, API and MCP. Separate source read, proposal, acceptance, connection management, full-history export and release grants. Read-only means Wiblet cannot push; it says nothing about a developer's independent access. Recheck grants before queued effects. Reject stale bases with a diff and retry path. Make retries locate the existing proposal rather than duplicate it.

## From merge to Live

A branch tracks code. A [workspace](09-workspaces.md) groups proposed site changes. A stage serves a release. None has to share a name or move with another. Start in Main without branch-per-workspace. A repo merge makes a revision available; it does not silently advance the source used by existing drafts. Gate **Use this revision** on a distinct Wiblet acceptance grant and compatibility check. Compare the entire delta from the current Main pin, listing intervening commits, authors and files, not just the last PR. Block adoption until shared changes are reviewed by someone authorised for the full comparison. If an unrelated change slipped in, prepare a clean revision rather than silently including it. Structural adoption starts in Main. Follow [publishing](08-publishing.md) for review and activation.

1. Preview an isolated proposal. Compare the precise base, commit, tree, selected directory, dependencies and affected pages. A competing edit, squash or rebase requires checking the actual integrated result; never transfer a preview approval to changed inputs.
2. Pin accepted source plus content, globals, media, package lock, renderer/toolchain, stage bindings and artefact digests. Show changes relative to target Live. Recheck the expected target release and permissions at activation. Apply [release policy](08-publishing.md) identically through MCP. Full Owner can approve and publish wherever an owner can, without another grant. Independent review still applies where required. Repo approval alone never counts.
3. Activate the reviewed output, not a fresh build from a moving branch. Keep deployment credentials with the release process. Check for independent host auto-deploys on push; require those to be disconnected from managed Live or label it externally controlled and do not promise Wiblet approval guarantees.

**Rehearsal:** Live is A / 14 May. Test shows B / 14 May. An editor publishes only 16 May against A. Live becomes A / 16 May. The old Test candidate cannot replace it silently. Compare B with current Live, carry the correction forward, resolve conflicts and review B / 16 May. Reverting B in Git does not rewind customer records, content or email delivery.

## Trust boundary

Use an installation-owned service identity per connection, with a named sponsor, narrow grants and revocable credentials. Surface these connections on suspension for handover; pause unsponsored access pending reassignment. Never depend on a contractor’s personal token.

Treat incoming code, docs, archives and CI metadata as untrusted. Restrict connection destinations to operator-approved hosts, verify host identity and isolate credentials from builds. A directory selector is not a security boundary: a raw clone or history bundle can expose the entire repository. Require repo-wide authorisation for that access; otherwise offer only an explicitly filtered snapshot and scoped patches. Prefer dedicated repos. Reject escaping paths and unsupported links, submodules or LFS dependencies rather than silently shipping placeholders.

Filter impact reports, routes, logs and previews by viewer permission. Suppress restricted details, including counts where sensitive; route full review to an authorised reviewer. Preview with synthetic data by default, isolated execution and origin, bounded resources, no ambient network, admin cookies, production services or secrets. Require distinct trust review before using real authorised inputs. Never run repository hooks with connector credentials. Check [branch rules](https://docs.gitlab.com/user/project/repository/branches/protected/) and provider CI before enabling proposal writes: even a branch push may trigger external jobs. If unable to establish safe behaviour, stay read-only.

## Recovery and handover

Keep an owner-controlled, access-restricted recovery copy of each retained release's source before activation, independent of upstream branch lifetime. Retain the built artefact separately. Protect live and rollback references from pruning. Back up off the installation. Show exactly what is covered: complete history for authorised dedicated repos, or selected source snapshot with provenance and explicit history limitations. A restricted monorepo export is not a full-fidelity Git migration.

- **Provider unavailable:** continue serving retained releases. Permit content-only releases against verified retained inputs when policy allows. Hold external writes, flag last sync, never promote a stale mirror automatically. On reconnect compare ancestry, stop on rewritten history or changed repository identity, and reconcile pending patches explicitly.
- **Planned move:** freeze source changes, capture expected heads and open proposals, verify destination ownership, permissions, CI, protected branch and history. Transfer to an empty destination with explicit authority or verify pre-existing matching history. Restore independently and compare release pins. Recheck heads before switching the connection atomically. Reject late events/jobs from the old connection generation. Revoke old access, keep a recovery copy. Never erase the original. Provider discussions, checks and approvals do not travel with Git; relink or reopen outstanding work. If verification fails, leave the original active.
- **Lost host:** explicit owner recovery from the last verified copy to local Git or a replacement. Show missing changes, re-review outstanding work and record the discontinuity. Returning upstream is not automatically trusted. A new source location never changes Live by itself.
- **Hand-off options:** source bundle for development; public output plus runtime/Bridge requirements for hosting; protected installation backup for actual recovery, with data, media, package bytes, documentation and separate secret re-binding. Verify restore before claiming portability.

## Evidence and next checks

Independent Claude review: adopted whole-delta acceptance, access-filtered previews and connector sponsorship. These are design requirements, not implementation evidence.

Synthetic offline [Git bundle](https://git-scm.com/docs/git-bundle) check: replace main with unrelated history. A main-only bundle omitted the old live commit. A bundle including a separate retention ref restored both exact commits and the original page bytes; full Git integrity check passed. This proves Git object retention only. Still test real provider revocation, migration races, missed events, scoped patches, isolated builds, dependency restore and a content-only release during an outage before claiming support.
