# Wiblet · Delivery plan

**Agent acceptance across every gate.** Follow [P5](specification.md#full-owner-and-never-expires). Keep the scoped G1 case as a negative control. Also exercise an explicitly created permanent Full Owner through the same owner tasks, including later plugins, management and release decisions. Verify that signing out preserves access. Remove the creator’s ownership during a pending write and verify that neither the write nor a later retry succeeds, even after ownership is restored. Repeat with timed and permanent Full Owner keys. A scoped-only result does not establish parity.

[What G1A has shown, and what is left](evidence/g1a/README.md) · [What G1B has shown](evidence/g1b/README.md) · [What collections made in the admin have shown](evidence/g1/README.md) · [What G2 has shown](evidence/g2/README.md) · [Handover](handover/README.md).

**26 December 2026.** The [owner accepted G1 and G2](decisions/direction.md#g1-and-g2-owner-acceptance) to advance to G3. The linked evidence reports record earlier status. All criteria and outstanding observations remain on the checklist. No production release is approved. Other build notes below date from 25 December.

| Part | Stands |
| --- | --- |
| G1A, G1B, collections made in the admin | Accepted by the owner. Participant sessions remain outstanding. |
| [A site someone can run](#before-g2--a-site-someone-can-run) | Built: the whole site in the admin, updates, bulk import, editing on the page, the full screen preview |
| G2, three stages | Accepted by the owner. The newcomer session and physical phone check remain outstanding. |
| [G3](architecture/07d-what-g3-builds.md) | In progress. The planned trial covers the integrated local Bridge, Forms and plugin workflow with synthetic data. The full trial and G3 acceptance remain pending. |
| Building a site | Fields found in the page's code are in. Open: pages for any collection, pages in React, SVG drawings |
| G4, G5 | Not begun |

> [Accepted G0 decisions](decisions/direction.md) supersede conflicting proposals below. The shared-history and independent-review scenarios describe the first test, not the only supported modes.

Section 12 of the [product specification](specification.md). [G0 decision records](decisions/README.md) · [PostHog phases](plugins/posthog.md) · [Future plugin repositories and public SDK](decisions/009-plugin-repositories.md) (extract only after runtime and SDK acceptance)

**All of G1 is authorised for local implementation, 23/12/2026. G0 evidence remains open.** The owner approved G1A, then G1B, to overlap with discovery. This supersedes the sequencing below, not the acceptance criteria.

- **Destination:** G1B publishes only to an isolated local test site with synthetic data. “Live” in a G1 check means what that test site serves. No production, hosting or external service.
- **Limit:** review working software after one working day of foundation work across G1. No additional spend. Stop at that limit, or sooner for data loss, draft leakage, safety, scope or cost.
- **Missing evidence** still blocks verification of the affected criteria, including the open G0 records and every check that needs an unfamiliar person. Automated checks do not stand in for them.
- **Working arrangement:** implementation, native subagents, review and evidence stay in T3 Code threads. See [AGENTS.md](../AGENTS.md).

The [initial experiments](decisions/G0.md) are bounded evidence, not gate passes. Keep the neutral gallery fixture. Run first-site discovery alongside it with synthetic data. No gate authorises spending, production changes or publication.

See the [technical architecture draft](architecture.md) and [failure tests](architecture.md#8-what-to-prove-next). G1 must cover the activation crash, incompatible template and stale schema writes; G3 must cover plugin authority and recovery. These checks supplement the existing gate criteria.

### G0 · Decide what deserves building

Proposed limit: two working days for the assessment and a review before any extension. Use existing authorised resources only. A prototype or technical experiment needs an agreed development scope first.

| Decision record | Evidence required before accepting affected work |
|---|---|
| Build, extend or adopt | Compare a maintained headless CMS plus custom front end, reusable components and a custom core against the same gallery task. Record licences, upgrade burden, effort, operating costs and gaps. Prefer adoption where public extensions satisfy the commitments. Only build the missing parts. |
| Content and stages | Draw ownership of two exhibitions sharing an artist. Model an urgent live correction while a newer draft exists. Exercise shared history first and specify reconciliation before enabling independent histories. |
| Release and recovery | Walk through the frozen manifest, changed dependency, interrupted activation and each rollback axis with concrete examples. |
| Identity | Agree the §7 matrix, delegation and separation-of-duties cases. Identify independent approvals and external proof required of all equivalent callers. |
| Rendering | Demonstrate one coded template rendering the same candidate privately and publicly without a source rebuild for a text change. |

**G0 additions for P9–P12.** Compare candidate licences for open-source distribution, modification, plugin compatibility and future commercial hosting. Reject a mandatory hosted dependency. Walk through an admin-created collection, a plugin field and a theme override, then trace how a second host rebuilds them without private platform APIs. Record licence choice for separate approval before publication. [Recorded on 25/12/2026](decisions/direction.md#licence--25122026).

Observe an unfamiliar editor using a small clickable prototype. Ask what is saved and what visitors see. Capture first-site evidence for editing a project, maintaining a catalogue item and recovering an enquiry. Record any unknown answers instead of assuming the current site is faulty. Set a G1 timebox, cost ceiling and stop conditions before proceeding. Stop if a required decision lacks evidence, the boundary needs a private fork, or an existing solution meets the brief more economically and the custom work lacks justification.

**Close G0 only after review.** Confirm the fixture, acceptance owner, remaining evidence and limits. Have an unfamiliar editor explain the active date, excluded work and next action in the [interactive workflow](architecture/24-admin.md). Record failures and missing evidence. Keep resource targets provisional. No prototype substitutes for the integrated checks below.

### G1 · Two editors, one scoped agent and a reviewed release

One template, a title, a rich description, an image, a linked artist, one draft space and one isolated test front end. Use an independent reviewer/publisher for the approval check. Seed a prior release. No production infrastructure or analytics required.

#### G1A · Editing and recovery

On a prepared offline host, start with one Compose command, claim ownership locally and verify empty site and plugin inventories. Import the separate synthetic project. Follow the fixture → preview → check → build guide without a registry or external Git. Break an import and verify that a new developer can diagnose it. Map a rendered date range to stable Opens and Closes IDs after reordering. Check field-sheet fallback. Retain a durable edit receipt across retry and later rollback, not a visitor Forms receipt.

1. An unfamiliar editor creates an exhibition and previews it at mobile width. Check the same template with a second entry. A field label change and contextual crop must not change the other entry's values.
2. Co-edit the description and resolve competing image replacements by keyboard. Disconnect before and after acknowledgement, restart management and reconnect. Verify convergence, no duplicate operation and no lost acknowledged edit.
3. Update a field via MCP. Execute matching allow/deny cases through admin and HTTP. Reject a stale update, restricted relationship, expired grant and cross-target request. Revoke a live session and check the audit trail.

#### G1B · Review, publication and recovery

Keep all G1A checks. Correct the live date on the page and listing, excluding another editor’s unfinished cover and text. Check the exact output, metadata, media and absence of private mappings. Drop the activation response after the switch, interrupt verification, then activate a newer correction. Reopen the old error and reconcile by operation ID without replay or stale restore. Check changed template and schema failures. Both slices must pass together.

4. Verify conflicts and draft-only dependencies block freezing. Resolve both, then freeze a named candidate. After approval, change a field, artist and image. Release to test. Match the public HTML and assets to the frozen versions and show newer draft work separately.
5. Stop management. Load an uncached route successfully. Restore a preceding compatible release with management available again and confirm the newer draft survives. Check a build-only rollback keeps the content ID.
6. A fresh participant repeats the journey with the guides. Retain observations, access results, candidate identity, delivered revision, recovery evidence and timing measurements.

#### Collections made in the admin

**Decided by the owner, 24/12/2026: this is part of G1, and is built once G1A and G1B are joined on `main`.** Neither slice includes it, and G1 isn’t complete without it. **It is built, and waits for people to try it** [with the rest](evidence/g1/README.md). [The design](architecture/01a-collections.md) says how, and what shows that it works.

7. A site’s owner makes an Artist collection in the admin and links it to exhibitions, with no rebuild. An editor picks an artist at once. An external agent reads the same structure through MCP. Two exhibitions share one artist through a rename, a field added later, a refused hidden or stale write, a lost answer, a release and the return of an earlier one.

**Stop** on data loss, silent conflict, privilege mismatch, draft leakage, different preview and release render paths, hidden manual repair or an exceeded timebox. Review the evidence before expanding scope.

**Collaboration acceptance for G1.** One shared Main, one management writer. Use the [collaboration checks](architecture/10-collaboration.md). Verify a rejected edit never reaches peers, a lost acknowledgement does not duplicate an edit, and access loss prevents recovery disclosure. Test a stale scalar undo, shared-device sign-out and keyboard and screen-reader conflict handling. G1 disables shared rich-text undo with a visible explanation; never restore the entire paragraph as a shortcut. A scoped MCP scalar update is not an agent assignment. Stop on data loss, unauthorised disclosure, an inaccessible conflict or silent overwrite.

**After G1, before each feature ships:** prove personal merged-text undo, then field threads and scoped assignment changesets. Gate visual pins on reliable preview mapping. G3 plugin editor checks include thread continuity and host recovery. Test cross-process races before admitting multiple management writers. These are not prerequisites for the first single-writer exercise.

### Before G2 · A site someone can run

**Added by the owner, 24 and 25/12/2026,** after trying an installation with a site of their own. It came before G2. For G1, [the sessions with people](evidence/g1a/README.md) are still owed.

- **See and edit the whole site.** Pages, menus, site details and design settings, media, people and settings, from one sidebar. [The design and its order of work](architecture/01b-site-parts.md). Templates stay in code, with no page builder. Everything goes through the same review and fixed copies, on the same local test site.
- **Bring in a newer version of a site’s project without losing what is in it.** The operator first sees what it would do. Values that no longer have a field are kept, and a change that would alter what a value means is refused with the reason. If it fails, the site goes on with the version it had.
- **Bring in existing content in bulk,** with its pictures, as drafts that say who brought them. A trial run lists every problem with its place in the file. Repeating it makes nothing twice.
- **Edit on the page itself.** Click a title in the preview and type there, not only in the field at the side. Then long text, dates, choices and pictures. [The design and its order of work](architecture/24a-editing-on-the-page.md). It changes the draft through the same checks as the field, and visitors’ pages get nothing extra. It isn’t a page builder.
- **See the draft as a visitor.** The whole window is the site, its links work, and it follows the draft as it changes. [The design and its order of work](architecture/24b-full-screen-preview.md). It isn’t the fixed copy that an approval is about, and nobody without an account can open it.

**Shown when** the first two work on a Docker installation that already has content, two people and a release, and when stopped half-way.

An owner, without a developer, also edits a page the project brought, adds one from a template, puts it in the menu, changes the phone number once for every page, and publishes all of it.

### G2–G5 · Earn the next capability

**G2 is authorised for local implementation, 25/12/2026.** The owner asked for it to follow G1’s building without waiting. This changes the order, not the criteria. The owner subsequently accepted both gates on 26 December. [G1 participant sessions](evidence/g1a/README.md) are still owed. [The design](architecture/08a-stages.md) has the budgets and says how each case is shown. G2 is built, and [the evidence](evidence/g2/README.md) names what is missing.

- **Limits:** every stage runs on one computer with synthetic data. “Production” is a stage that behaves like one. No deployment, hosting or spending. The licence was the owner’s [separate decision](decisions/direction.md#licence--25122026).
- **Stop** as the table below says, and report it here.

**G3 is authorised for local implementation, 25/12/2026.** The owner asked for the Bridge first, with its own database, secrets, a compiler and the plugin system, then forms on it, and for the kit for plugin authors after that. [The plan](architecture/07d-what-g3-builds.md) has the order and the budgets, says how each case is shown, and lists what only the owner can answer. The same limits hold as for G2: one computer, synthetic data, and nothing sent anywhere. G1 and G2 now meet the owner acceptance prerequisite. G3 still needs its own review.

- **G2:** exercise [paired approvals](architecture/08-publishing.md), revoke Production permission after Test, and recheck phone selection and return after resize.
- **G3:** install the exact outside-workspace Forms package offline. Disable its UI mid-task and resume through core. Reconnect an old form twice after upgrade with one durable receipt and no real send. Keep trusted loading off unless independent authority checks pass.
- **G4/G5:** [rehearse transfer](architecture/31-recovery.md) with the old host disconnected and restarted. Verify it cannot resume effects, recover protected data, honour later erasures and hold uncertain sends.

| Gate | Evidence | Stop if |
|---|---|---|
| G2 · Independent stages | Distinct synthetic dev, test and production-like builds. Race two activations, correct the target mid-review, interrupt publication, expire a preview and test cold reads. Verify independent receipt storage across a CMS outage. | A stale promotion wins, a private route leaks, cache entries mix, propagation is unreported or a confirmed receipt disappears. |
| G3 · Forms and enquiries | An external agent builds a neutral plugin from published docs using only public interfaces. Test duplicate submits, attachment rejection, moderation, role checks, durable receipts, retry, disable under load and recovery. | The plugin relies on core edits or undocumented setup, duplicates a handoff, excludes keyboard users or loses records. |
| G4 · First-site rehearsal | Assemble a private portfolio and catalogue slice. Verify mobile navigation, saved list recovery, correct contact links and a synthetic enquiry through the agreed destination. Exercise A1 separately in an authorised test project, or record it as unverified and leave it off. | Site rules leak into core, the visitor mistakes an enquiry for a reservation, or a required flow fails. Optional analytics cannot block the site when disabled. |
| G5 · Cutover readiness | Rehearse migration, redirects, rights, accessible mobile flows, privacy, clean restore and rollback. Assign release authority and verify the exact candidate. | Any critical workflow, recovery owner, compatibility check or release approval is missing. Production activation is a separate decision. |

**Additional gate evidence.** In G1 create the linked Artist collection and its relationship through the admin, then inspect the same schema through MCP. In G3 restyle the forms plugin with a theme, embed it in a site template and restore that combination on another host. Repeat with a missing transitive dependency and verify safe refusal. Before G5 perform the full portability rehearsal above, including private records, stage bindings and recovery. These checks do not require operating a commercial service.

**Measurement rule.** In G1 record editor input-to-preview, save acknowledgement and publish-to-visible latency with stated device, network, sample and cache conditions. Before G2 set [numerical budgets](architecture/08a-stages.md#budgets) from these observations for each interaction, propagation and per-template script/image weight. Repeat under cold and warm conditions after every gate. Missing field data is unknown, not a pass.

**Enquiry contract before G3.** Confirm catalogue ownership, recipient, operational access, retention and applicable privacy obligations. Use spam controls, rate limits, upload size/type limits and quarantine until scanning succeeds. Restrict attachment access and test deletion. A durable receipt means received, not delivered to a third party. Expose pending, failed and reconciled status. Use a stable ID and reconcile uncertain external writes before retrying.

**Not on the initial critical path:** general content branching and merges, scheduled publication, advanced collaborative pointers, command palette, dark theme, multilingual editing, full CLI/SDK packaging and plugin marketplace. Deliver public HTTP and MCP together in G1, then the minimum documented developer kit for G3. Reassess deferred work against observed editor and developer needs.
