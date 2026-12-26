# Wiblet · G0 product decisions

## G1 and G2 owner acceptance

On 26 December 2026 (AEDT), the owner accepted G1 and G2 to advance to the integrated G3 trial. This decision supersedes the earlier gate status in the evidence reports. Their observations and the [delivery criteria](../roadmap.md) stand. G0 evidence remains open.

- **G1 observations still due** include a [new developer diagnosing a broken import](../evidence/g1a/session-developer.md), an [unfamiliar editor creating and previewing an exhibition](../evidence/g1a/session-editor.md), a [screen-reader user resolving a conflict](../evidence/g1a/session-screen-reader.md), a [fresh participant repeating publication and recovery](../evidence/g1b/session.md) and [people trying collection creation](../evidence/g1/README.md).
- **G2 observations still due** include [a newcomer identifying the live stage, moving a change and resolving a conflict](../evidence/g2/session.md), plus checking that the selected date survives rotating a physical phone and turning it back. A resized browser covers only the simulated viewport.

The full integrated G3 trial remains pending. Use an isolated local installation and synthetic data. The owner’s decision covers neither G3 acceptance nor approval to release or deploy to production.

## Product direction

**26 December 2026 · Agent authority.** [Full Owner and Never expires](../specification.md#full-owner-and-never-expires) governs current requirements. Full Owner access ends automatically when its creator loses ownership, even when the key has no time limit. Earlier human-only, renewal and delegated-release limits below and in G0 describe earlier decisions or restricted fixtures. Keep genuine separation of duties for both interfaces.

Accepted product direction, 22–23/12/2026. This record supersedes conflicting v0.3 proposals and the initial G0 assessment. It does not certify a working implementation or close G0.

1. **Core.** Build Wiblet’s own core with maintained libraries, not on top of a host CMS. Own schemas, permissions and release snapshots. The Payload experiment is comparison evidence, not a dependency. Reuse proven text editing, storage and other components where they fit.
2. **Licensing intent.** Anyone offering a modified core as a hosted service should share their core modifications under open-source terms. Independently authored plugins must be able to remain proprietary. A permissive licence alone would not deliver this. Target AGPL-3.0-only with a reviewed extension permission and Apache-2.0 for independent public libraries. Competing hosts are permitted in the design. [Legal review and artefact checks](../architecture/33-licensing.md) remain outstanding. The first part was [applied later](#licence--25122026).
3. **Publishing.** Make policy configurable. A solo owner can edit, approve and publish their own work. A team can require an independent approver. Both paths bind approval to the exact candidate, target, base and policy. Test both. Never let a plugin bypass policy or an agent grant itself authority.
4. **Stages.** Shared drafts and separate release destinations are the default. Also support optional independent editable stage histories. Start G1 with the default. Define promotion, conflicts, hotfix reconciliation and divergent schema handling before enabling independent editing. Editing production content still creates a draft, not a public change.
5. **Plugins.** Administrators may grant an extension permission to replace whole admin screens and core workflows. The core must still enforce access, audit, validation, release integrity and recovery. Test that disabling a replacement restores a usable built-in route.
6. **Self-hosting.** A complete single-VPS installation must start with one Docker Compose command. No mandatory cloud provider, external service or vendor account. Test from a clean host, including local assets, collaboration, preview, publishing, restart and restore. State prerequisites and measured minimum resources before promising a VPS size.

## Consolidated decisions · 23/12/2026

The [specification index](../specification.md) links the decisions in each chapter. The following resolve cross-chapter conflicts identified during the G0 architecture review of 48d8d75 and subsequent design notes.

- **Install and operate:** PostgreSQL only as primary, private local files by default, optional S3-compatible storage. Keep static delivery independent without a mandatory intake listener. After claim, connect, import, open developer setup or restore. No preloaded site, content or plugins.
- **Extension trust:** defer owner-approved in-process server code. First prove that publication control and approval evidence are independent of the process hosting that code. An unauthorised switch must fail even if requested by management. Shared credentials defeat separation. Safe start must exclude the package.
- **Editorial workflow:** preview-first pages, field-first records. Prove stable mapping on a grouped date, not a general canvas. Correct from live without releasing or losing other work. The delivery pointer, not management’s write generation, records active state.
- **Scope:** G1A editing and G1B publishing form one acceptance gate. Both require real evidence. No change here starts implementation or approves release.

## Admin design · 25/12/2026

The owner approved one design direction for the whole admin and asked for the existing screens to be rebuilt to it. Leading apps were studied for patterns only; no artwork, wording or brand of theirs is used.

- **Kept:** Day and Ink with one action colour each, status in words, visible keyboard focus, the site’s own theme, and no font, script or service from outside.
- **Changed:** one work sheet beside the sidebar in place of boxes, one row for title, state and actions, plain rows for lists, quieter controls, and a small sign with a tip beside the field it is about.
- **Always:** nothing in the admin shifts. The owner asked for this as a general rule. It covers saving, loading, errors, counts and pictures, and a browser check can hold it.
- **Still open:** whether someone new finds their way. That stays with the G1 sessions in the [roadmap](../roadmap.md). Revisit the direction if they get lost in the same place.

[How the admin looks and behaves](../../apps/admin/ui-guide.md) holds the rules.

## Bridge loss and operating contract · 25/12/2026

The owner confirmed one decision. The rest of the Bridge’s operating contract stays a proposal until it has evidence. No implementation has been found, and no gate changes.

**Decided.** The management server is an additional backup destination for the Bridge’s data, so losing the Bridge need not mean losing enquiries. It is not a live mirror and it does not replace an independent backup. A management server on the same host as the Bridge is not an independent copy, and the admin must say so.

**Still proposals.** Each needs the evidence in [decision 008](README.md) before it is accepted.

| Topic | Where it is written | What is open |
| --- | --- | --- |
| How the Bridge is placed: one server, a separate server, separate storage | “Operating contract” in [07](../architecture/07-bridge.md) and [22](../architecture/22-installation.md) | Which profile ships first |
| Archiving the Bridge’s database continuously (WAL) or taking periodic copies | “When the Bridge is lost” in [31](../architecture/31-recovery.md) | Loss window, size and restore time, measured |
| How long Bridge copies are kept, and how much the management server holds | [31](../architecture/31-recovery.md) | Defaults per data class, and the owner’s confirmation |
| High availability for the Bridge | “Outages” in [07](../architecture/07-bridge.md) | Whether it is needed, and one writer per stage |
| Proposed, not decided: members with the Bridge or an approved independent account runtime as the sole live authority for identity and status (plugin entitlements stay with the owning plugin), with no second copy that can authorise, and sign-in while disconnected only under current independent authorisation, never a stale claim | “Website membership” in [07](../architecture/07-bridge.md) | Which runtime hosts members, and the disconnected policy |
| Live operational records, such as orders and bookings, read and acted on through the scoped API while the runtime stays their authority, against pulling an inbox | “How management and the Bridge talk” in [07](../architecture/07-bridge.md) | Which record types are inbox and which are live |
| Server-side secrets: provisioned automatically on publish after approval, out of band and never in the release, or pre-provisioned in the environment. A required secret that is missing blocks the switch. Rotation is independent of publishing | “Stage environment secrets” in [07](../architecture/07-bridge.md) | Which way, and pairing and the scoped API behind it |
| Restore: fence the old writer before the new one opens, even if cut off, and reconcile provider evidence for every unconfirmed send | “When the Bridge is lost” in [31](../architecture/31-recovery.md) | The fencing mechanisms, tested |

## The Bridge runs the published site · 25/12/2026

The owner said what the Bridge is, in several messages on the day the operating contract was written. **Decided,** in their words:

> when the website is published, any IO stuff goes through the bridge, and the bridge is like the runtime for the site, then communicates with the admin interface

> Even single node self hosted installs need to to have the bridge. In simple mode, the bridge also acts as the web server serving the front end etc

> on a simple install there is the admin interface and server, then the bridge, which hosts the actual published website and the websites back end. Then for bigger deplyments there can be an edge e.g. cloudflare where the front end is hosted, which then talks to the bridge etc

> We need to build the full arcitecture of the database running on the bridge etc, i want to fully flesh out the bridge and plugin system as much as we can

> and we need to do secret handling too for the bridge

> The developer builds the site as normal, without any knowledge of the bridge, then when the site is built/published it needs to be complied to run on the bridge

> We also still need to have the testing ground of the site beore its published

> I want the ability to fully run stuff in developement too, so the preview deployment/live editor section should have the option to either use the same plugin API keys as prod, or seperate etc

What follows:

- **Every self-hosted installation has a Bridge,** also one whose site has no form. This replaces “Static-only sites need not run one” in [07](../architecture/07-bridge.md), and “None on static sites” in [22](../architecture/22-installation.md).
- **There are [two shapes](../architecture/07-bridge.md#two-shapes).** On one server the Bridge is the web server as well. In a bigger one an edge has the front end and talks to the Bridge. No edge, provider or account is needed for the first.
- **Still true:** pages load with the admin stopped, no listener takes submissions until a published page has a form, and the Bridge passes on only the few calls it is made for. A site exported as plain files, with nothing live on it, needs no Bridge where it is hosted. That last one is our reading, not the owner’s words.

- **The Bridge has a database of its own,** apart from the admin’s.
- **A developer knows nothing of the Bridge.** Building or publishing compiles a site for it.
- **The testing ground stays, and Development can really run everything,** the draft preview included, with Production’s keys or with others. That is a person’s choice for each stage.

How all of this works is proposed: [the Bridge](../architecture/07a-bridge-runtime.md), [secrets](../architecture/07b-secrets.md), [the compiler](../architecture/07c-compiler.md) and [the plugin system](../architecture/02a-plugin-system.md). [What G3 builds](../architecture/07d-what-g3-builds.md) is the first shape, and lists what only the owner can answer.

## Licence · 25/12/2026

**Decided.** The code is under plain **AGPL-3.0-only**. The owner chose to apply it now, before the extension permission is written and before the legal review that [the licensing chapter](../architecture/33-licensing.md) asked for first.

- **Why now:** the repository is public and calls Wiblet open source, and without a licence nobody had permission to use, change or share it.
- **Not included:** the extension permission for closed plugins, and Apache-2.0 for independent public libraries. Both stay the target. Neither is granted by this.
- **Separate:** the name, logos and artwork. [Who owns what](../../NOTICE.md).
- **What it costs:** whoever received a version under this licence keeps it for that version. Until the permission exists, a closed plugin has nothing to rely on. Adding the permission later needs the agreement of everyone who holds rights in the code by then.
- **Sites are free of it.** The empty site project, and the few files of Wiblet’s that are built into every site, are under the MIT licence, with the three files of types that go with them. The owner chose that on 25/12/2026 and 26/12/2026, so that whoever makes a site owes nobody their code. [Which files, and how that is kept true](../architecture/33-licensing.md#what-a-sites-developer-gets).
- **Revisit** when the legal review is done, before the first outside contribution is merged, and before the plugin kit is offered to anyone.

## Four choices for G3 · 25/12/2026

The owner was asked four things with a suggestion for each, and answered: “Yes to all four”.

- **Sites are written in React with TypeScript,** and the plain way of today goes on working. They were told what it costs: Next.js or Astro sites don’t run unchanged, and most ready-made UI kits don’t fit. [What differs](../architecture/07c-compiler.md#what-isnt-like-other-react-projects).
- **One package may be added for plugins’ own code,** `quickjs-emscripten`, which runs each plugin sealed off. It is pinned to one version and its licence is recorded. Nothing else is covered by this.
- **Bookings with website accounts is the second plugin,** after forms.
- **What people send with a form** is read by owners and by people they pick. It is kept for a year after it was handled, or two if nobody does. A form needs a line about privacy. No files at first.

**Not asked, so still proposed:** spam kept for a month, and an enquiry form that goes on for an hour while the admin is away. Both can be changed by an owner.

## Separate Bridges per stage · 25/12/2026

**Decided by the owner at 22:31 Sydney time.** “Seperate bridges per stage”. A bug or upgrade in Development must leave Production running on its own data and software. This supersedes the single Bridge, shared PostgreSQL server and shared Keeper in the earlier G3 plan.

Keep one authoring space, separate approvals and release bindings, and the owner's choices for secrets and approved site changes. Provision in the background. Publishing a site or plugin uses the running stage without building an image. [The runtime design](../architecture/07a-bridge-runtime.md#the-database) gives the cost, shared risks and transition checks. Remote hosting is future work.

**External service keys, decided at 22:37 Sydney time.** “Allow an explicit override”. Each stage uses separate credentials by default. Only an owner may explicitly supply the same external service key for a named connection in another stage. Warn before confirmation that Development can then change real Production orders or use up the service’s quota. Seal each value separately for its destination. No fallback, copying from Production, automatic fan-out on rotation or change to the Production Bridge. This supersedes broader sharing proposals in the secrets design. Database passwords, signing, pairing and sealing keys remain independent.

## Personal Development Bridges · 25/12/2026

**Owner requirement recorded at 23:18 Sydney time for future work.** A developer or plugin author should be able to run a Bridge on their computer to test a site, configuration or plugin with the existing Wiblet management server. Keep the shared Development Bridge. Give each personal environment its own identity under Development, local storage, runtime and credentials. Pair only with the owner’s permission. A personal Bridge has no access to Test or Production data, keys or publication authority.

The [proposed developer workflow](../architecture/21a-developer-cli.md#personal-development-bridges) describes how to test this. Command names and connectivity behind a router remain open. This feature can follow the separate stage work. It is unimplemented and grants no deployment authority.

## Review follow-up · proposed checks

Claude reviewed the decision set. Carry forward the following safeguards: reserve an authoring-space identifier now; keep policy changes separately authorised and invalidate stale approvals rather than silently relaxing them; apply the same contributor and independence checks to owners and agents. Enforce the digest and permissions server-side, including when a plugin owns the interface. Check in-process plugin coupling and contributor rights before relying on an exception. Rehearse startup with images cached and external connectivity disabled, with local secret generation and backups that cover collaborative state and retained releases. These are checks to perform, not completed tests.
