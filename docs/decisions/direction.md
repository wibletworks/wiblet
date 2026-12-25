# Wiblet · G0 product decisions

Accepted product direction, 22–23/12/2026. This record supersedes conflicting v0.3 proposals and the initial G0 assessment. It does not certify a working implementation or close G0.

1. **Core.** Build Wiblet’s own core with maintained libraries, not on top of a host CMS. Own schemas, permissions and release snapshots. The Payload experiment is comparison evidence, not a dependency. Reuse proven text editing, storage and other components where they fit.
2. **Licensing intent.** Anyone offering a modified core as a hosted service should share their core modifications under open-source terms. Independently authored plugins must be able to remain proprietary. A permissive licence alone would not deliver this. Target AGPL-3.0-only with a reviewed extension permission and Apache-2.0 for independent public libraries. Competing hosts are permitted in the design. [Legal review and artefact checks](../architecture/33-licensing.md) remain outstanding. No licence applied.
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

## Review follow-up · proposed checks

Claude reviewed the decision set. Carry forward the following safeguards: reserve an authoring-space identifier now; keep policy changes separately authorised and invalidate stale approvals rather than silently relaxing them; do not delegate owner self-approval to an agent. Enforce the digest and permissions server-side, including when a plugin owns the interface. Check in-process plugin coupling and contributor rights before relying on an exception. Rehearse startup with images cached and external connectivity disabled, with local secret generation and backups that cover collaborative state and retained releases. These are checks to perform, not completed tests.
