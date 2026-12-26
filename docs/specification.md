# Wiblet · Product specification

**v0.4 · 23/12/2026 · G0 design baseline.** No application or release approval. The code’s licence came later: [AGPL-3.0-only](architecture/33-licensing.md), but for [what a site is made of](architecture/33-licensing.md#what-a-sites-developer-gets), which is MIT. See the [delivery plan](roadmap.md) for scope and [evidence register](decisions/README.md) for outstanding proof.

A team can design a completely custom website, keep it up to date together and release exactly what they reviewed. An editor can do that work in the admin. An authorised external agent can do the same work through documented interfaces. Neither needs to change the CMS to add a new kind of site.

## How to use this specification

Start with the [accepted decisions](decisions/direction.md) and P1–P12 below. Confirmed decisions in the linked chapters extend those requirements. They take precedence over suggested tools, examples and earlier experiments. The [roadmap](roadmap.md) controls **when** a requirement must be demonstrated. A proposed test is not a pass. The numbered product sections below describe workflows; chapter numbers refer to the separate architecture series.

**First workflow.** From an empty installation, import a separately supplied gallery project. Two editors work in Main. Correct only the live opening date. Show the excluded cover and copy, obtain a human’s approval, then publish the exact candidate to an isolated Test destination. Check the page and listing with management stopped. A newer draft must survive rollback.

**Vocabulary.** Main is a workspace. A draft is editable. A candidate is frozen. A stage is a destination, such as Test or Production. A release is activated there. Live describes what is currently served, not another workspace. Activation and verification are separate facts.

## Architecture index

[System overview](architecture.md) · [Reference integration](plugins/posthog.md) · [Plugin scenarios](plugins/plugin-scenarios.md)

| Chapter | What it protects |
| --- | --- |
| [01 · Core, storage and runtime schemas](architecture/01-core.md) | Keep field identity stable through schema changes. |
| [01a · Collections made in the admin](architecture/01a-collections.md) | Let an owner add linked records without code. Release a shared name only on review. |
| [01b · Pages, menus and site settings](architecture/01b-site-parts.md) | Let people edit the whole site without a page builder. Keep one owner for each address. |
| [01c · Fields in the page’s code](architecture/01c-fields-in-code.md) | Write a field once, where the page has it, and let Wiblet find it. |
| [01d · Pages for any collection](architecture/01d-pages-for-any-collection.md) | Give what an owner made in the admin its own pages. Let out only what the page asks for. |
| [01e · Pages in React](architecture/01e-pages-in-react.md) | Write a site as React components, with each field where the page has it. |
| [02 · Plugins and the developer kit](architecture/02-plugins.md) | Give extensions public contracts, not ambient authority. |
| [02a · The plugin system](architecture/02a-plugin-system.md) | Let a plugin say what it brings. Run its code where it can reach nothing else. |
| [02b · Menus and pages for plugins](architecture/02b-plugin-navigation.md) | Give any plugin a menu and pages of its own that look like Wiblet’s. |
| [03 · Plugins extending plugins](architecture/03-composition.md) | Resolve contributions and conflicts explicitly. |
| [04 · Site design and shell templates](architecture/04-site-design.md) | Own layout and shared shells in site code. |
| [05 · A component library for each site](architecture/05-components.md) | Reuse components without giving up bespoke markup. |
| [06 · Frontends and live pages](architecture/06-rendering.md) | Render one reviewed projection; hydrate only where needed. |
| [07 · Bridge and automatic placement](architecture/07-bridge.md) | Host the published site and its back end. Expose narrow public actions only when required. |
| [07a · What the Bridge is made of](architecture/07a-bridge-runtime.md) | Give what visitors do a home of its own. Keep pages up whatever else fails. |
| [07b · Secrets](architecture/07b-secrets.md) | Type a key once. Let nobody read it back. |
| [07c · From a site’s code to a release](architecture/07c-compiler.md) | Let a developer build as usual. Compile it for the Bridge. |
| [07d · What G3 builds](architecture/07d-what-g3-builds.md) | Never lose or double an enquiry. |
| [08 · Publishing, version history and stages](architecture/08-publishing.md) | Freeze before approval and reconcile uncertain activation. |
| [08a · Stages](architecture/08a-stages.md) | Give each stage its own release. Keep a live correction when tested work moves on. |
| [09 · Workspaces](architecture/09-workspaces.md) | Share Main by default; isolate optional histories. |
| [10 · Collaboration and assigned comments](architecture/10-collaboration.md) | Merge text without silently overwriting structured conflicts. |
| [11 · Media and asset management](architecture/11-media.md) | Version originals and control each placement independently. |
| [12 · SEO and discoverability](architecture/12-seo.md) | Check the actual HTML, links and metadata served. |
| [13 · Operating Wiblet through the API, CLI and MCP](architecture/13-operations.md) | Apply the same checks to humans and external agents. |
| [14 · Shared services and providers](architecture/14-services.md) | Bind consumers to approved providers by stage. |
| [15 · Shared SDK library and reference](architecture/15-sdk-library.md) | Expose versioned contracts without importing core internals. |
| [16 · Identity, permissions and delegation](architecture/16-identity.md) | Recheck authority at the point an action takes effect. |
| [17 · Shared contacts](architecture/17-contacts.md) | Keep contacts optional; a shared inbox is not identity. |
| [18 · Events, automations and workflows](architecture/18-automations.md) | Record intent and reconcile uncertain external effects. |
| [19 · Notifications and activity](architecture/19-notifications.md) | Make attention actionable without requiring email. |
| [20 · Plugin distribution, ownership and updates](architecture/20-distribution.md) | Pin dependencies and prove offline transfer rights. |
| [20A · The installation manual](architecture/20a-installation-docs.md) | Ship guides matching the installed site and permissions. |
| [21. Who owns the site source?](architecture/21-source.md) | Separate source ownership from publication rights. |
| [21a · Wiblet CLI: building and operating a site](architecture/21a-developer-cli.md) | Develop against fixtures without cloning the platform. |
| [21b · Building a site: what gets in the way](architecture/21b-building-a-site.md) | What two trial sites showed, and the round that mends it. |
| [22 · Installation, hosting and recovery](architecture/22-installation.md) | Start bare on one prepared host, with no vendor account. |
| [22a · The first launch, and a site from Git](architecture/22a-first-launch.md) | From a claim code to a first page. What fetches never holds a key, and what holds keys never fetches. |
| [22b · The first look round](architecture/22b-first-time-tour.md) | A short tour for each new person, from their own places. It writes nothing but how far they are. |
| [23 · Security architecture](architecture/23-security.md) | Separate trust zones and test recovery without weakening policy. |
| [24 · Admin and preview editing](architecture/24-admin.md) | Edit pages in preview and records in fields. Show exclusions. |
| [24a · Editing on the page](architecture/24a-editing-on-the-page.md) | Type where the words are printed. Only the draft session writes. |
| [24b · Full screen preview of the draft](architecture/24b-full-screen-preview.md) | See the draft as a visitor, following each change. |
| [24c · The screens for collections and fields](architecture/24c-collections-and-fields.md) | A short list, then one screen for each. Limits are said before the choice. |
| [25 · Wiblet technology stack](architecture/25-technology-stack.md) | React/TypeScript first, HTML supported, renderer open. |
| [26 · Repository structure and packages](architecture/26-repository.md) | Keep only necessary packages and services on the default path. |
| [27 · Data architecture and migrations](architecture/27-data.md) | Roll back public output without rewinding business records. |
| [28 · Search, indexing and discovery](architecture/28-search.md) | Keep published indexes release-specific and private results scoped. |
| [29 · Observability, logging and diagnostics](architecture/29-observability.md) | Assign incidents and surface unknown delivery outcomes. |
| [30 · Updates, upgrades and compatibility](architecture/30-updates.md) | Prepare plans without silently installing or republishing. |
| [31 · Backups, recovery and portability](architecture/31-recovery.md) | Recover independently; distinguish restore, transfer and reuse. |
| [32 · Testing, quality assurance and releases](architecture/32-quality.md) | Bind quality evidence to the actual release and destination. |
| [33 · Licensing and commercial boundaries](architecture/33-licensing.md) | The code is AGPL-3.0-only, and what a site’s developer gets is MIT. Clear each distributed artefact and its dependencies separately. |

**Who this is for.** A small team where editors maintain content, designers review presentation, developers own templates and a publisher answers for what visitors see. The first measures of success are whether an editor can tell draft from live, whether a reviewed change reaches visitors intact and whether the team can recover without a developer repairing data. Capture current task times, errors and dependence on developer help before claiming an improvement.

## 1. Product boundaries

| ID | Confirmed direction | Consequence |
|---|---|---|
| P1 | General-purpose platform first | Start with a neutral site. No business-specific branding, catalogue, blog or assumed content model in core. |
| P2 | Templates in code, content in the CMS | An editor chooses a template and fills its fields. No drag-and-drop canvas. Developers control markup, layout and interaction. |
| P3 | Extend through plugins | New capabilities use public interfaces. PostHog tests how deep those interfaces go. |
| P4 | Independent front ends | The CMS and website can run separately. Dev, test and production can each serve a different front end. |
| P5 | External agents have functional parity | Anything a user can do, MCP can do under the same rules. Offer [Full Owner and Never expires](#full-owner-and-never-expires) alongside granular, optionally expiring access. No embedded AI, IDE or model dependency. |
| P6 | Live collaboration and version control | Work on the same draft together, inspect changes and recover earlier work without accidentally publishing it. |
| P7 | Modern web and SEO | Make public content fast, accessible and discoverable. Test the HTML visitors receive. |
| P8 | UI, UX, DX and documentation | Every feature includes an understandable workflow, a supported developer path and verified documentation for both audiences. |
| P9 | Open source, with optional commercial hosting later | A self-hosted installation works without a vendor account or managed control plane. Hosting is a possible service, not a prerequisite. |
| P10 | Administrators can model content without code | Authorised users create collections, fields and relationships in the admin. This does not introduce a visual page builder. |
| P11 | Full site portability | Moving hosts must preserve site behaviour, data and the dependency chain, including plugins. A content-only export does not qualify. |
| P12 | Bespoke pages, shared designs, templates and plugins can work together | Make their contributions composable through public contracts. Keep dependencies visible and testable. |

A marketplace, shared multi-tenant hosting, a particular cloud vendor and a built-in commerce system are outside the initial commitment. The platform can support a blog without making every website a blog.

## 2. The workflow that ties it together

Use a fictional gallery as the neutral fixture. Its exhibitions have their own pages. Its artists appear on several pages. The public opening date matters, so a partial release would cause real confusion.

1. **Create.** An editor chooses New page → Exhibition, adds a title, opening date and image, then links an artist. The editor sees the proposed public URL and a preview before publishing.
2. **Work together.** A colleague edits the same paragraph while the first editor changes the image. In the later visual review workflow, a reviewer pins “Can we keep the whole artwork visible on mobile?” to the image in the phone preview.
3. **Change the design.** Try a focal point on this use of the image. If the request genuinely needs different markup, the reviewer can ask their external coding agent to prepare a scoped template change. Show the shared template's other uses before touching it. Compare private previews without altering unrelated exhibitions. The agent-assisted design path is a later workflow, not a G1 dependency.

4. **Review.** The team checks the chosen treatment, checks the mobile view and approves a named candidate. A later tweak to the opening date remains a draft until someone includes it in a new review.
5. **Release.** The publisher sees which page, image, artist reference and navigation link will change. They promote the reviewed candidate from test. The site serves the complete release even while the CMS is down.
6. **Recover.** If the design regresses, restore the prior compatible presentation without losing visitor submissions or overwriting the newer draft.

**The product fails this journey** if the editor needs a terminal, a developer needs a private core API, a collaborator loses an edit without warning or a visitor sees unapproved work.

## 3. Content and template contracts

| Object | What it owns | Behaviour to preserve |
|---|---|---|
| Page | Stable ID, parent, route, template, field values and SEO overrides | A rename keeps references intact. Check route collisions and propose a redirect. |
| Collection | Schema, labels, permissions, list views and optional route rules | Entries can have pages or exist solely as reusable data. Posts are one possible collection. |
| Template | Stable key, version, compatible schema, preview and coded renderer | The same definition drives editor inputs, validation and typed data. A display change need not rewrite content. |
| Field | Type, label, help, constraints, default and conditional visibility | Support text, rich text, numbers, dates, toggles, choices, media, repeatable groups, relationships and plugin types. |
| Asset | Original, revisions, derivatives, focal point and descriptive metadata | Show where it is used before replacement or deletion. Allow contextual alt text and decorative use. |
| Globals and navigation | Reusable values, menus, ordering and links | Show all affected pages before changing shared content. Track links by ID where possible. |

**Editability belongs to the element, not the page.** A bespoke page can use [managed or source media](architecture/11-media.md) without a reusable template, CMS-authored body fields or browser hydration. A developer may expose individual text or image controls while leaving the rest in code. Referencing a managed asset never grants permission to replace it or edit its placement. The same controls, permissions and history apply through the admin, API and MCP. Adding controls later preserves the page ID, route and history.

**One owner for each value.** A standalone page or a routed collection entry is the canonical record, never both for the same route. It owns the title, slug, SEO overrides, publication history and rendering binding (bespoke design or reusable template). A route maps to its stable ID. A collection defines shared field constraints; a template declares the compatible fields it consumes. Refer to fields by stable ID, not display name. Renaming a label preserves values; incompatible type changes require migration. A linked artist is an independent record, pinned by revision at review.

**Presentation and URLs.** Store a crop on the image placement, not the shared original. A template variant is an owned, named renderer for a compatible schema; an experiment arm merely selects a variant. Record owner, usage and retirement path. A redirect is a versioned source path, destination and status with collision and loop checks. Reserve locale in route identity; defer multilingual editing.

**Schema editing.** Give a schema manager a distinct permission from editing entries. They can define a collection, add typed fields and constraints, configure one-to-one, one-to-many and many-to-many relationships, and preview the resulting editor. Expose the same operations through API and MCP. An admin-created collection can hold data immediately after activation; a public route needs a compatible coded template. Never infer public visibility from field creation.

Use one versioned schema registry. Each definition records its stable ID and owner (site admin, source package or plugin). Allow site extensions to package definitions without editing vendor files. Preview impacted templates, existing entries and migrations before applying changes. Reject conflicting ownership and unsafe type changes. Preserve old values and record rollback limits. Export the effective schema and site extensions together.

**Template change rules.** Preview mappings before switching. Carry over compatible values, retain unmapped values in history and flag missing required fields. Never silently discard content. A breaking schema change needs a migration plan, dry run and recovery path. Show every dependent page and plugin. Keep serving the previous compatible version on failure.

**Publishing rules.** Resolve references against the selected stage and revision. A draft-only artist cannot leak through a published exhibition. Explicitly include an eligible revision, use the existing published revision or block with a link to the dependency. Detect cycles and deleted references. Do not include private fields in delivery data.

## 4. The admin experience

Open pages in Preview and collection records in Fields. Follow the [admin contract](architecture/24-admin.md) for selection, recovery and narrow screens. Distinguish **Draft, Review, Live and History**. Show the target stage and public URL on consequential actions. Keep branch names and manifest details in a technical view. Designers can compare previews, annotate changes and request a revision without source access.

The editor should always be able to answer: **Where am I? Is my work saved? Who can see it? What will this action change?**

- Start on recent work, review requests and problems that require action. Offer Pages, Collections, Media and Navigation as everyday destinations. Keep release controls, integrations, users and developer settings available by role. Plugins contribute contextual actions before adding more navigation.
- Show each new person round once, in three to five steps through the places that they can use, whatever their job. Keep this apart from setting an installation up. They can leave it, carry on later and take it again. Practising never touches the site. [How it works](architecture/22b-first-time-tour.md).
- Keep the site, stage and draft/published status visible. Use text as well as colour. Distinguish work saved in the draft (“Saved”), “Waiting to sync” and “Live”. Label a release action with its actual destination. Never imply that autosave publishes.
- Give editors the generated form and an accurate preview of the real template. Remember selection, filters, scroll and unsent edits across interruptions. Make search, keyboard shortcuts and a command palette optional accelerators, never the only path.
- Use shared tokens and components for typography, spacing, contrast, focus, tables, dialogs, pickers and motion. Cover compact screens, keyboard-only use, reduced motion and screen readers. Target WCAG 2.2 AA for first-party surfaces. Support light and dark appearance without weakening state cues.
- Design loading, empty, denied, offline, conflict and failed states alongside the happy path. Error copy names the affected object, what stayed safe and how to recover. Example: “Exhibition is still a draft. Add a cover image before publishing.” Link to the field and the appropriate guide.

**Usability check:** Give a new editor the gallery brief without explaining Git or stages. Observe whether they can create, preview, correct and submit the page, then identify what a visitor can see. Record hesitation and mistaken actions. A confusing release control is a design defect, not a documentation task.

## 5. Real-time collaboration

Authorised collaborators share Main by default. Within a [workspace](architecture/09-workspaces.md) join only its authorised draft. Scope editing by installation, site, workspace, document and epoch. Previewing a stage does not create a separate writable copy. Scope review threads to the candidate and target, and check access on every subscription. Opening a historical revision is read-only unless the user creates a new draft from it.

| Situation | Expected result |
|---|---|
| People work side by side | Show names, selections and cursors where helpful. Follow a person or viewport voluntarily and leave follow mode without losing context. Agents show their real task and target, not a simulated pointer. |
| Two people type in one paragraph | Merge concurrent text edits. Personal undo reverses the author's contribution while keeping the other person's work. |
| Two writers replace the same hero image | Show both choices and their authors. Require resolution rather than silently keeping the last write. Apply the same rule to stale agent updates. |
| A reviewer comments on mobile | Anchor the thread to a stable element, revision and viewport. Support replies, mentions, assignment, notification and resolution. If the element disappears, keep a link to the original context. |
| The connection drops | Show pending work separately from acknowledged saves. Recover local changes on reconnect, recheck access and merge or offer a comparison. Never replay a publish action automatically. |
| Access changes mid-session | End unauthorised subscriptions and reject writes. Remove stale presence. Do not expose comments or drafts across stages. |

Offer the same collaboration controls to plugin editors. Treat presence as temporary, comments as review records and acknowledged content as durable history. Offline recovery does not promise offline publishing.

### Save and recovery contract

- **Pending:** instantly reflect local input but do not call it saved. Distinguish disconnection from permission loss. Warn before abandoning unsent work.
- **Saved:** acknowledge only after durable persistence with an operation ID and revision. Recover all acknowledged edits after restarting management. If a reply is lost, reconcile by operation ID instead of applying twice.
- **Conflicted:** show both versions, their origin and accessible actions to resolve. Block candidate creation while conflicts remain. A stale agent write returns the current revision and a safe retry path, never an automatic overwrite.
- **Frozen:** take a consistent cut of acknowledged revisions, surface outstanding writers and exclude unacknowledged input. A later acknowledged change appears as “Newer draft” without changing the candidate. Never infer approval from a save.

Test two divergent clients reconnecting before and after acknowledgement. Provide keyboard and screen-reader equivalents for selection, conflict resolution and comments. G1 tests safe scalar undo and two-editor recovery in Main. Before enabling merged-text undo prove it preserves other authors’ work. Field threads and assignments follow G1; visual pins, following and extended offline recovery come later. See the [collaboration contract](architecture/10-collaboration.md).

**Assignment modes:** Suggest replies only. Propose (default) records an isolated changeset for review under the same policy as an owner, without draft-write permission. Edit explicitly allows scoped, reversible draft writes. Initially both write paths exclude collaborative rich text. No assignment grants approval or publication. G1 tests an explicitly scoped scalar update, not the assignment workflow.

## 6. Version control, stages and delivery

### What a version means

| Record | Purpose | Recovery |
|---|---|---|
| Working draft | Autosaved changes, actor history and named checkpoints | Restore a field or document as a new change. Compare and merge alternatives. |
| [Source revision](architecture/21-source.md) | Git-backed templates, styles, schemas and plugin code, with owner-selected hosting | Review the diff and identify the exact built artefact. |
| Release | Immutable manifest of source build, content, media, routes, redirects, SEO, plugin versions and publishable settings | Preview, compare and reactivate a compatible release. Retain its dependencies. |
| Operational data | Submissions, orders, accounts, audit records, credentials and third-party actions | Separate backup and recovery. Never rewind these by changing the website release. |

### One authoring space, multiple delivery stages

A stage binds a domain, front-end build, immutable published snapshot, public configuration, access policy and references to its own secrets and integration destinations. Dev, test and production can show different versions simultaneously. Use one authoring history per site in G1. Support optional independent editable histories later, with explicit conflict resolution. No independent writable content databases or arbitrary cross-stage merges. A production correction starts from recorded revisions, not a direct edit to live storage. If there is newer work, compare it explicitly; never silently include it in the correction.

Private stages require authentication on every entry point and deny indexing. Use sandbox providers. The site's CI builds code and reports an immutable artefact ID. The platform binds the artefact to a preview, enforces access, records health and expires temporary bindings. No automatic branch hosting assumed.

### Freeze before approval

1. **Prepare.** Select acknowledged revisions and resolve the full public dependency graph. Pin content and relationship revisions, assets, schema, route table, redirects, SEO, template and renderer build, plugin versions and publishable configuration. Record the expected current release at the destination. Reject unresolved conflicts, private data, missing assets and incompatible builds.
2. **Review.** Compute a deterministic digest of the immutable manifest. Render that exact candidate privately. Approval records the digest, destination, base release, reviewer and policy. Edits to the working draft do not alter the candidate. A changed candidate or target base requires a new review. A different destination needs its own binding and policy check.
3. **Activate.** Recheck authority, integration bindings and compatibility. Atomically replace the destination pointer only if the base still matches. Of two concurrent promotions from one base, at most one succeeds. The other receives a comparison, not an overwrite. Never copy credentials, operational rows or external state.
4. **Verify.** Probe the reported release ID and key URLs. Show activating, verified, delayed or failed. Older cached responses must keep their own assets. If the propagation budget is missed, show affected checks and a recovery action. Do not describe sampled checks as proof of global convergence.
5. **Recover.** A full rollback reactivates a retained compatible pair. Build-only rollback pins current content; content-only rollback pins the current build. Partial rollbacks form a new candidate and must pass the same compatibility and approval checks. Show what will revert, block unsafe migrations and preserve drafts and operational records. Audit every switch. Respect retention and deletion requirements.

### Independent public delivery

Use one versioned renderer over a delivery interface. The authenticated, uncached draft preview reads a private projection. Review and public delivery read the same frozen public snapshot with the same renderer. Allow only explicit differences such as host, access headers and review controls. Compare actual rendered content, metadata and assets. A text edit creates a snapshot without a source build. A template code change requires a compatible build.

Start with server-rendered HTML at the delivery runtime. Management is absent from the public read path, including cold requests. Cache by site, stage, route dependency digest (including renderer, shared data and assets), locale and relevant variant. Never share private or personalised output. A typo must not invalidate unrelated routes. Later static generation must satisfy the same preview contract.

**Writes have a separate path.** The delivery service must durably record accepted submissions and their retry keys independently of management. Return a receipt only after persistence. Replaying the same request returns the same receipt; conflicting reuse fails. Reconcile through a retryable queue and surface failed handoffs. If durable storage is unavailable, preserve safe input and report failure. Never invent live availability or confirm a booking.

## 7. External agents and developer tools

### Full Owner and Never expires

**P5 · accepted 26 December 2026, 13:33:41 Sydney.** Anything a user can do in Wiblet, MCP can do with equivalent authority. This is the authoritative product rule for agent access. It supersedes earlier agent-only restrictions, fixed full-key lists and mandatory expiry. The private alpha tested at revision `4b0f4ad2` does not implement it.

**One creation action.** In Agents an owner names the agent, explicitly chooses **Full Owner** or a granular scope and independently chooses **Never expires** or an end time. Show the installation, effective authority and lifetime before one create action. Full Owner works immediately without ticking permissions or completing a second activation. Apply the same issuance rules when an authorised owner acts through MCP. Never infer Full Owner from a missing scope, wildcard, whole-site content grant or legacy key.

**Full Owner follows the owner role on this installation.** Evaluate current owner authority on each request and at the effect. Include every current and future owner operation across core, sites, source, schemas, media, previews, every Bridge and stage including Production, and installed plugins. Include managing people, owners, permissions, policy and agents, including issuing, rotating and revoking credentials wherever an owner can. New owner operations become available automatically without reissue. Disabled or removed functionality follows the same availability as for an owner. The agent has its own audited identity. It does not impersonate the creator. Signing out leaves the agent active. Full Owner is bound to the owner who created it. If that person loses ownership of this installation, the agent’s Full Owner access ends automatically, even with **Never expires**. Restoring ownership does not revive that access.

**Never expires** has no time limit or renewal requirement. Revocation and installation removal still end the grant. Rotation replaces a credential on a live grant. Recheck invalidation on active sessions, subscriptions, queued work and at commit. A transport reconnect cannot revive a dead key. Granular keys can also be permanent and Full Owner can be time-limited. Preserve every existing key’s scope and lifetime. An explicit owner choice is required for any widening. A scoped agent cannot make itself an owner.

**Delegation stays rooted in a person.** Derive the human creator and every immediate issuing agent from authenticated records. Every newly derived grant, including a granular child of an owner grant with no time limit, stays within the current authority, lifetime and task limits of its entire chain. Atomically end descendants when any ancestor expires, is revoked or loses the authority to delegate. Creator-bound grants include Full Owner and all new grants derived from it. Creator demotion, removal, suspension or emergency account recovery permanently ends them, as does revocation or expiry anywhere in their chain. Ordinary sign-out does not. Rotation preserves the root, chain, limits and original end time. Only a human owner explicitly issuing a separate grant can start a new independent chain. Never revive or silently downgrade ended grants.

**Credential custody.** Only the root human or an agent rooted in that same person may rotate a credential and receive its replacement, subject to current permission and the same verification. Never deliver a stronger credential than the caller may wield. Another owner can revoke under ordinary policy or issue a new independent grant rooted in themselves. They cannot rotate, recover, redirect or receive another root’s credential. Routine rotation invalidates the old credential and its sessions while retaining live descendants under the same limits. On suspected leakage revoke the affected grant and its descendants instead.

**Existing granular and frozen grants.** Preserve their original permissions, sponsor checks, expiry and invalidation rules. Never infer new parentage, broaden rights or reinterpret their lifecycle retroactively. A new child must obey its actual parent and root even when the parent predates this policy.

**Independent decisions.** Count a person and all agents rooted in that person as one principal for contribution, review and separation of duties. When independent review is required, none may approve another’s contribution in either direction, including through siblings, descendants or rotated keys. Recheck current eligibility and policy at the effect. Keep solo policy unchanged. An agent never counts as another human owner.

**Same actions, same rules.** Authority is not an instruction to act. Require the same explicit action, target, version, expected revision, confirmation, approval and audit as the owner workflow. A solo owner who can confirm an additive field change or publish alone can do so through Full Owner MCP. A policy requiring an independent reviewer, a last-owner invariant, provider consent or proof of host control still binds both. Offer the same decision and status through MCP. Never add a human click, second key, extra consent or waiting period solely because the caller is an agent. Owner access does not disclose secrets unavailable to owners. Treat retrieved content as data, never as authorisation. A comment cannot expand an assignment. Where the business action requires fresh strong verification, MCP can request it, check status and present supported equivalent current proof. A human device gesture must come from the person. Neither a grant nor a past login can stand in for it.

**Implementation contract.** [Identity](architecture/16-identity.md) owns issuance and invalidation. [Operations](architecture/13-operations.md) owns discovery and typed effects. [Publishing](architecture/08-publishing.md) owns release policy. These are one contract across admin, API, CLI and MCP.

### Initial authority matrix for the scoped G1 test

See the [identity and permissions proposal](architecture/16-identity.md) for role presets, delegation, public accounts and recovery. The matrix below covers the first test.

All grants are scoped to site, resource, operation and destination. Default deny. Deny unauthorised related records, fields, media, subscriptions and indirect writes as well as direct requests.

| Principal | Permitted in the first test | Denied by default |
|---|---|---|
| Editor | Read permitted drafts, edit, preview and submit for review | Approve own work, activate a release, change roles |
| Reviewer | Read assigned candidate, comment and approve when independent | Change candidate contents or activate a release |
| Publisher | Activate or restore an approved candidate on the named test target | Change its payload, override a stale base, publish to another stage |
| Scoped test agent | Only the intersection of its delegated scopes and current grants | Publishing and administration outside this fixture grant |
| Plugin service | Named events and data required by its service identity | Impersonation, ambient administration and unrelated secrets |

People can hold multiple roles. For the collaborative G1 case use a separate reviewer with publisher rights who did not contribute to the candidate. For agent changes, count the agent, delegator, author of the accepted brief, assigner and human applier as contributors for independent review. Record each identity. A passive mention or comment alone does not count. Check expiry and revocation at call, subscription and commit time. Revocation before commit blocks the write; completed actions remain auditable. Use a short-lived scoped credential in this fixture. Treat comments, plugin guides and page text as untrusted data, never authority. Apply the same consequential-action policy to equivalent principals.

**Operation contract.** See the [API, CLI and MCP design proposal](architecture/13-operations.md). Define each operation once with its stable name, version, input and result schemas, required permission, stage scope, side effects, retry rules and error codes. Expose through the admin, HTTP API and Model Context Protocol (MCP), with a typed SDK and scriptable CLI. Search capabilities first, load exact schemas on demand, then execute. Include plugin operations, documentation and event subscriptions. See [events and automations](architecture/18-automations.md) and [notifications and activity](architecture/19-notifications.md) for proposed workflows.

**Write contract.** Require an explicit target, expected revision for conflicting writes and a stable request key for retryable actions. Offer previews of consequential changes. Return what changed, the resulting revision, warnings and a way to verify the outcome. Long tasks report progress and a durable job ID. Audit actor, delegated identity, stage, approvals and result without logging secrets. Revocation applies to new calls and ongoing sessions.

**Example: “Redesign this page.”** The agent reads the page contract, design tokens, comments, current render and template usage. Using external source tools, it prepares a scoped change in a branch, runs mobile, accessibility, performance and SEO checks, and links the preview and diff back to the review. Source access and release authority are separate. No CMS shell or embedded model is needed.

**Network connection target (P5, not built).** Give the user the management server’s HTTPS `/mcp` address. A compatible client signs in through the browser with OAuth and connects over [Streamable HTTP](architecture/13-operations.md#network-mcp-and-oauth). At consent the signed-in creator selects an existing grant. Choose its preset and lifetime separately when creating the agent. A private network is sufficient if the browser and the client can both reach it. Nobody needs to paste a token, start Docker, run a local command or expose management publicly to connect. Keep stdio optional for development. A connection never widens an agent’s permissions. **Never expires** describes the grant, while access credentials remain short-lived. A Full Owner grant ends when its creator loses ownership.

**Developer path.** Provide a separately requested neutral starter outside the bare installation, local preview, scaffolds for templates and plugins, schema inspection, test fixtures, compatibility checks, stage comparison, deployment and recovery commands. Support structured output, stable exit codes and actionable errors. Verify that a fresh agent can complete a feature using only public documentation and scoped access.

## 8. Plugin contract

See the [distribution and updates proposal](architecture/20-distribution.md) for local packages, adoption, review, recovery and commercial handover. A public marketplace is not required.

The core owns shared rules. Plugins own specialist behaviour. A plugin can contribute a field or a complete application. First-party plugins use the same documented contracts as everyone else.

| Surface | What a plugin can contribute |
|---|---|
| Content and data | Collections, fields, validators, relationships, owned tables, migrations and export routines |
| Admin and collaboration | Navigation, native pages, editor tabs, columns, widgets, settings, presence and comments |
| Runtime | Browser components, server routes, scoped middleware, edge render decisions and publishing transformations |
| Automation | Typed events, webhooks, scheduled jobs, retries and failure diagnostics |
| Governance | Permissions, stage settings, secret references, health checks, API/MCP operations and searchable guides |

### Composing a site

Wiblet manages sites and content. It does not assemble layouts. A developer, designer or external agent can contribute a single bespoke page to an existing site without installing or replacing a theme, registering a reusable template or changing other pages. Alternatively an editor can create a page from a reusable template. Both use the same page identity, content controls, SEO, preview, history and publishing rules. The rendering binding can point to a page-specific design or a reusable template.

A theme, where used, is an optional bundle of design defaults. It does not own routes, content or plugin data. Either kind of page can use shared shells, globals, components and plugin capabilities independently. A forms plugin can supply the submission logic while a designer writes a completely bespoke enquiry page. See [managed page delivery](architecture/06-rendering.md).

Use a shared manifest format with stable names, provided capabilities, required and optional dependencies, compatible versions, target runtimes, configuration and permissions. Resolve exact versions into a release lockfile. Prefer explicit site overrides over theme defaults over provider defaults. Reject ambiguous overrides, unsatisfied requirements and hard dependency cycles before activation. Optional integrations should disappear cleanly. A theme change cannot delete plugin data or bypass permissions. A plugin may target a theme slot through a capability, without making the theme and plugin require each other to load.

**First implementation:** Reviewed build-time packages only. Prove a manifest, owned schema, native admin slot, typed event, public form handler, stage switch, permission checks, discoverable operations and safe disable. Add other hooks when a working plugin needs them. Defer the installation UI, arbitrary middleware and untrusted runtime code.

**Target lifecycle:** inspect manifest → check compatibility, dependencies and requested permissions → approve installation → migrate and test in isolation → enable per stage → monitor → upgrade, disable or remove. Identify dependent templates before disabling. Provide a safe fallback or block with a repair plan. Preserve data by default; destructive removal is separate. State when a code deployment is necessary.

**Cross-plugin example:** A forms plugin emits a versioned acceptance event with an occurrence ID and approved metadata. An analytics plugin maps it to a goal without reading the submission or importing the forms plugin. A retry uses the same ID. Slow consumers cannot block form acceptance. Detect incompatible payloads and let operators inspect sanitised failures.

Start with isolated, reviewed packages. Defer trusted backend execution until independent controls are proven. A permissions manifest is not a sandbox. Do not allow arbitrary uploaded code to execute with server privileges. Reject incompatible runtime targets and keep private provider access out of client bundles. If PostHog requires a private exception, document the missing general capability before changing core.

## 9. Search, accessibility and performance

**Authoring.** Follow the [SEO and discoverability contract](architecture/12-seo.md). Offer inherited metadata with visible overrides, canonical URLs, search and social previews, structured data, image descriptions, indexing controls and redirects. Explain why a field matters. Support localised alternates where configured. Never promise search rankings.

**Rendering.** Return meaningful semantic HTML, real links, correct language and HTTP status, useful headings, canonical metadata and valid structured data without waiting for client scripts. Generate sitemaps from public routes only. Keep crawler and visitor content consistent. Use responsive images with dimensions, efficient fonts and progressive enhancement. Load interactive code only where required.

**Release checks.** Compare candidate and live routes. Block leaked drafts, broken canonicals, redirect loops and accidental site-wide `noindex`. Flag removed URLs without a destination, orphaned pages, broken links, duplicate metadata and accessibility regressions. Link each finding to a page and suggested fix. Record authorised exceptions. A preview's private headers must not become production policy.

**Migration and accessibility checks.** Define canonical host, case, slash and query policies. Compare the old URL inventory against redirects and destination status. Return genuine 404s for unknown paths and 410 for intentional permanent removals where appropriate. Verify robots.txt, sitemap and canonical agreement, including with JavaScript disabled. Manually exercise every new workflow by keyboard and screen reader at each gate. Plugin authors own their UI checks; the platform owner verifies integrated accessibility.

**Proposed targets:** On representative public templates, aim for 75th-percentile LCP ≤ 2.5 s, INP ≤ 200 ms and CLS ≤ 0.1, reported separately for mobile and desktop where enough field data exists. Before launch use repeatable lab tests, cold and warm requests and plugin-on/off comparisons. Do not present lab results as real visitor data. Agree script and image budgets against the starter before implementation expands.

## 10. Documentation and definition of done

Provide one [living installation manual](architecture/20a-installation-docs.md) for users, developers and external agents. Ship core documentation locally and integrate package and site guides for the versions actually in use. Keep documentation beside the implementation and version it with the release. Link the admin to the right guide for the installed version. Index plugin docs for people and external agents. Generate factual reference from schemas; write workflows and explanations by hand.

| Audience | Required alongside a feature | Verification |
|---|---|---|
| Editors and administrators | Task guide, permissions, expected outcome, mistakes and recovery. Use the actual UI labels. | An unfamiliar editor follows the guide without help and identifies what changed. |
| Developers and agents | Working example, operation and event contracts, extension points, compatibility and migration notes | Run the example from a clean starter. Check the documented API, CLI and MCP results. |
| Maintainers | Decision rationale, observable failure states, diagnostics, rollback and release notes | Rehearse the most harmful plausible failure and record the recovery evidence. |

**Evidence by gate.** Follow the [atomic commit and documentation rules](../CONTRIBUTING.md). Every change includes its documentation and affected tests in the same commit from day one, including internal tooling and maintenance. Through G2, collect broad evidence once per gate and rerun affected checks on changes. After G2 apply the full checklist per feature. Documentation is never a catch-up phase.

**Applicable checks:** verify the human workflow, accessible interaction states, allowed and denied agent paths, concurrent edits, revision history, relevant stage isolation and failure recovery. Run examples and link checks. Review the UI and documentation in the same change. Record any genuinely inapplicable check with a reason. Missing relevant documentation means unfinished work.

## 11. Technical direction and decisions still open

PostgreSQL, local files by default, optional S3-compatible storage and React/TypeScript-first authoring alongside HTML are settled constraints. The remaining tools are candidates, not approved infrastructure.

| Decision | Starting recommendation | Evidence needed before commitment |
|---|---|---|
| [Management](architecture/22-installation.md) | Single site per install; TypeScript, React admin, Node API and PostgreSQL in containers | Clean install, backup/restore, permission boundaries, plugin migrations and upgrade rehearsal |
| Public delivery | Serve immutable files locally first; optional edge adapters must meet the same contract | Cold latency, cache freshness, rollback and uncached reads with management stopped. Avoid relying on eventually consistent values for an immediate cutover. |
| Renderer | Compare a lightweight HTML-first starter such as Astro against the needs of custom front ends | Same content contract works for preview, static output and a dynamic route without locking users to a framework |
| Collaboration | WebSockets for presence, a collaborative text model such as Yjs for rich text, revision checks for single-value settings | Reconnect after divergent edits, personal undo, revoked permissions, document growth and recovery |
| Plugin trust | Isolate executable plugins by default; never fall back to in-process loading | Demonstrate failure containment, scoped data access and clean removal |
| Release policy | Private previews and explicit production promotion by default | Decide who approves, retention windows, emergency rollback authority and recovery objectives before production |

Defer hosted multi-tenancy, a plugin marketplace, additional hosting adapters and additional export adapters until there is a specific user need. Keep the content delivery contract independent of those choices.

### Portability contract

Support a private, restorable site bundle independent of the original hosting account. Keep it separate from a public source distribution and from a public delivery snapshot.

- Include site source or reproducible source archives, build instructions, exact platform and dependency versions, checksums, themes, templates, plugins and their transitive dependencies. Bundle permitted packages; support owner-supplied private packages. Never rely solely on a disappearing registry. Report missing or non-redistributable artefacts before claiming a complete export.
- Preserve stable IDs, schema history, migrations, drafts, retained releases, discussions, media originals, routes, redirects, role mappings and plugin-owned data. Protect private operational records in an access-controlled, encrypted transfer. Include an inventory of exclusions and verify counts and integrity after import.
- Export secret names and provider binding requirements, not plaintext credentials or active sessions. Rebind destinations, identity providers and secrets on the new host. Inventory externally owned state separately. Keep jobs, notifications and tracking off until verified; do not send old submissions again.
- Restore into an empty compatible installation on another host with the original management service unavailable. Before enabling code, check package provenance, permissions, licences, schema versions and runtime support. Missing required dependencies block activation with a repair list. Compare rendered routes, asset integrity, editor access, plugin operations and rollback. A successful download alone is not a pass.

### Operating readiness before production

Name owners for access, incident response, provider failures and rollback. Require privileged MFA, session revocation and a tested recovery route. Agree maximum tolerable data loss and recovery time separately for authoring, delivery and accepted enquiries. Document backup frequency, retention, restored assets and schema compatibility. Restore into a clean environment and reconcile receipts, including writes after the backup. A pointer rollback is not disaster recovery. Rehearse upgrades and alert on failed activation, sync backlog, lost dependencies and delivery errors without logging personal data.

## 12. [Delivery plan](roadmap.md)

Start with [G0](decisions/README.md). G1A editing and G1B publishing share one exit decision. A successful editing demonstration alone cannot pass G1.

## Review references

- [Google Search: JavaScript SEO basics](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics) and [WCAG 2.2](https://www.w3.org/TR/WCAG22/) for rendering and accessibility checks.
- [Model Context Protocol: tools](https://modelcontextprotocol.io/specification/latest/server/tools) for capability discovery and operation schemas.
- Cloudflare: [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/), [R2 consistency](https://developers.cloudflare.com/r2/reference/consistency/) and [KV behaviour](https://developers.cloudflare.com/kv/concepts/how-kv-works/) for the proposed delivery experiment.
