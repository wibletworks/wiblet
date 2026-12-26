# 08 · Publishing, version history and stages

G0 design proposal · [Direction](../decisions/direction.md) · [Release mechanics](../architecture.md) · [Bridge](07-bridge.md) · [Workspaces](09-workspaces.md)

**Publish a reviewed change, not the current contents of a workspace.** A stage is a destination with a URL, active release, policy and service bindings. By default editors share a workspace. Dev, test and production can serve different releases without maintaining three copies of every draft. A solo site can start with production and private previews only.

## What an editor sees

| Action | Result |
|---|---|
| Edit | Autosave acknowledged changes to a draft. Distinguish local pending edits from saved revisions. Visitors see no change. |
| Preview draft | See work in progress, including later edits. Not an approval link. |
| Prepare release | Select pages or changes. Start from the target’s current release. Include only selected changes and explicitly confirmed dependencies. Freeze a named candidate and its exact comparison. |
| Review | Show destination and domain, before/after, shared impacts, omitted drafts, service changes and a private fixed preview. Require access to the whole comparison. |
| Publish | Apply configured solo or team policy. Show Preparing, Active and Verified separately. If verification fails after activation, report what is actually serving. |
| Restore | Preview the difference from today, check compatibility and [URL continuity](12-seo.md), then approve a new activation. Preserve drafts and history. |

Keep ordinary publishing short. An eligible solo owner can review and publish in one flow. No mandatory dev → test → production sequence unless site policy requires it. No Git vocabulary required. A team can require a different reviewer. Only the restricted agent in the G1 fixture lacks approval and publication here. For Full Owner follow the release rules below.

## Worked example: preserve the correction

1. Production P10 shows **14 May** with the original layout. A designer prepares a new layout against P10. Test T4 shows the redesign and 14 May. Store its production ancestry, not just the test stage’s last activation.
2. Choose **Correct live page**. Open a separate correction from P10. Set **16 May**. Review shows only the date; the unfinished redesign is excluded. Publish P11. T4 remains exactly as tested. Label it “Based on P10 · Production has changed” and link to the differences. Reconcile the correction with the editable draft without modifying any frozen release.
3. Choose **Prepare for production** from T4. Compare the common base P10, selected T4 and current P11 by stable field and dependency IDs. Keep the production date because T4 did not change it. Take the redesign because P11 did not change it. Do not read unrelated edits made after T4.
4. Show **“The live date changed to 16 May. We kept it. Preview the updated design before publishing.”** Freeze a new production candidate against P11. If testing is mandatory, retest the combined result with test bindings before production approval. No approval silently carries over.
5. If T4 instead says **18 May**, show both values with authors and context and require a choice. No last-writer-wins. When both sides edited the same rich text differently, show the affected blocks and require reconciliation of the field. Never replace the entire body automatically. If the new template removed the date field, block until the mapping is resolved. A successful field comparison is not proof that the date is visible.

## Review continuity

At freeze list every included agent changeset, its authors and delegated identities, scope, disposition and resulting revisions. Never sweep in pending suggestions or incomplete runs. Require explicit acknowledgement of included direct edits. Apply the [contributor rule](../specification.md) to independent approval. Use the installation’s solo or independent review policy for every interface.

**Agent releases.** Apply [Full Owner and Never expires](../specification.md#full-owner-and-never-expires). Approval, publication, restore and policy edits are distinct effects. A scoped draft key grants none of them. Full Owner can perform each action when an owner can, including solo approval and activation in one authorised flow. Require explicit destination and frozen release identity. A team rule requiring another eligible reviewer still applies. Compare contributors, delegators and reviewers by root person in both directions. Invalidate prior approvals when eligibility or policy changes. Neither a comment nor a plugin service identity grants publication. The G1 scoped agent test exercises only its restricted grant.

Evaluate the full frozen diff including indirect dependencies, not the requested title alone. Unknown or out-of-scope changes require review by an eligible principal. Bind approval to candidate digest, destination, current base, policy generation and approving authority. Recheck both grants as applicable, contributor exclusions and safety checks at activation, including queued work. Revocation invalidates affected pending approvals and jobs. Enforce the same independent review requirements across interfaces. Test publish-only after an eligible approval, approval-only refusal to activate, both under independent review, a concealed shared design change and revocation after queueing.

A successor candidate lists authorised unresolved threads from its predecessor with links to the original comparison. Require explicit carry-forward, mark addressed with evidence, or leave detached for review. Never move a thread or inherit approval silently. Recheck access at both ends. A blocking concern remains a gate until an eligible reviewer clears it; do not leak restricted context.

## Boundaries

- **Promotion:** reuse the tested build and selected revisions where compatible. Bind the destination’s own credentials, permissions, endpoints and runtime policy. Never copy test submissions, customer records, orders or experiment activation. A target-specific rebuild requires fresh evidence. Compare route output and shared dependencies, not just source files.
- **History:** distinguish editorial checkpoints, reviewed builds and the activation history of each destination. Record actor, origin, reason, previous generation, immutable candidate digest and approval. Restoring one field creates a draft; restoring a complete release creates a new activation. Never reset the history counter.
- **Conflicts:** automatically propose only unambiguous changes. Revalidate references, routes, redirects, template compatibility, global styles and plugin requirements together. A missing common base, divergent schema, delete versus edit or incompatible code change blocks automatic promotion. Preserve both versions. Start with shared drafts. Independent editable histories remain opt-in after these cases are proven.
- **Scheduled releases:** if offered, schedule the frozen candidate, not “whatever is latest”. At execution recheck authority, policy, target generation, dependencies and service compatibility. If stale, pause and request review rather than silently merging. Resolve uncertain retries by activation ID.
- **Hosting:** prepare isolated output and compatible service bindings before switching. Use the delivery target’s authoritative activation mechanism. A downloaded ZIP is an export, not a verified live release. A file host without atomic switching must not claim it. Keep the former release available for recovery, subject to revocation and compatibility.

**Claude review:** adopted explicit stale-stage indicators and conservative rich-text conflict handling.

## Evidence to collect

Use synthetic gallery records. Exercise the clean correction, conflicting dates, a changed shared artist, a newer draft after approval, an interrupted activation and a lost success acknowledgement. Confirm a stale scheduled candidate stays paused even if a rollback restores the same bytes. Restore P11 after a later sale and verify the order and enquiry receipts remain intact. Ask an unfamiliar editor which date visitors see and what is excluded before they publish. These are acceptance cases, not completed implementation tests.

## Review across destinations

One gesture may record two approvals atomically only when policy permits and both named targets, bases, binding versions, policy generations and the exact candidate are visible and authorised. Otherwise review separately. Never invent a Test stage or pre-approve a step requiring observed Test verification. Recheck independently at activation. Test advancing does not itself invalidate Production. A changed Production base, binding, permission or policy stops the affected action.

Apply review blockers to included content and dependencies, not unrelated drafts. Keep Compare available. Follow [admin recovery](24-admin.md) and the [activation protocol](../architecture.md). Reconcile an uncertain operation by ID. A newer live generation defeats a stale retry or rollback even if the content matches.
