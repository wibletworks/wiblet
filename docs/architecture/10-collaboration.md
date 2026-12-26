# 10 · Collaboration and assigned comments

G0 proposal · [Workspaces](09-workspaces.md) · [Publishing](08-publishing.md)

**A thread carries the request, its context and the proposed change.** People and external agents participate through the same permission checks. No built-in model, automatic prompt execution or parallel task board required.

## Delivery boundary

G1 is one shared Main, not a full task system. Prove durable co-editing, accessible conflict handling, safe scalar undo, recovery and scoped scalar API/MCP writes. G1 disables rich-text undo in the shared editor and explains why. After G1 prove personal undo across merged text, then field threads and assignments. Start assignments with all three modes for supported fields. Use a changeset rather than requiring a workspace per suggestion. Full development proposals, spatial pins, following and parallel comparisons are later. No silent conversion from Propose to Edit if a feature is unavailable.

## Pin → assign → compare → apply → resolve

On a mobile preview, select the exhibition heading and write “Make this heading smaller on mobile.” A composer defaults to **this occurrence, mobile only**. Show the shared component and affected scope before assignment. A mention notifies; only explicit assignment queues work. Offer a person or permitted connected agent. Show what will be shared and where. No connection? Keep the comment open, not falsely in progress.

Capture site, workspace, exact source checkpoint, page ID, stable placement and field or text range, viewport, locale and variant. Include an authorised link to the original context. Keep pixel coordinates as hints only. Repeated cards need stable record IDs. If the target disappears or matches several elements, ask to reattach instead of guessing. No automatic screenshot or private page dump. A release review thread remains attached to its frozen candidate and stage. A correction creates a draft proposal, never edits that candidate.

The agent returns a preview and a summary: “52 → 34 px. One mobile heading. No desktop change.” If this requires altering the shared Heading component, show affected uses and request broader scope rather than changing every heading. If no exposed setting exists, propose a reviewed source change in an isolated workspace. Apply means accept into a draft through the correct content or code review path. It never means approve production. The reviewer can request changes, decline or resolve separately. Reopen without undoing accepted work.

### One anchor contract

Use immutable site/workspace, document, field, record, placement, revision and view context as applicable. A private preview map connects rendered occurrences to those identifiers. Use document-relative positions for text ranges (Yjs relative positions if selected), not character offsets. On epoch change migrate only proven matches; ambiguous, deleted or inaccessible targets never jump to another item. Recheck access before opening original context. Provide a field-list alternative to visual pins. Keep unresolved review issues visible across [replacement candidates](08-publishing.md).

## Assignment modes

Support all three modes. Default to **Propose** for new assignments unless an authorised policy sets a permitted alternative. Always display the effective mode, workspace, targets and impact before confirmation. Edit requires explicit confirmation of direct writes. Show unavailable modes and why. No silent escalation or fallback.

| Mode | Example: smaller mobile heading | Permitted result |
|---|---|---|
| Suggest | Explain which setting to change and why | Reply in thread only. No site writes, proposal creation or executable actions. |
| Propose | Show 52 px versus 34 px in a private preview | Write only to an isolated proposal. An authorised principal applies the exact reviewed diff under [Full Owner and Never expires](../specification.md#full-owner-and-never-expires). |
| Edit | Change this occurrence’s exposed mobile heading setting directly to 34 px | Commit a scoped draft revision. Show before/after, affected routes and a conflict-checked revert. No acceptance click or automatic thread resolution. |

Bind mode to the confirmed brief and generation. Agent and workspace policies cap what an assigner may choose. The server must enforce the intersection of mode, token, agent, delegation, current delegator rights, workspace, object and placement restrictions across UI, API, MCP, plugin operations and queued work. Changing mode, scope or assignee invalidates prior claims and unaccepted proposals. No escalation by mention or follow-up text. If a local change requires a shared component change, ask for new scope. Assignment modes confer no extra rights. A direct owner operation outside the assignment follows the same owner policy on every surface.

Initially limit both Edit and Propose mutations to reversible, typed scalar content and settings. Reject collaborative rich-text replacement even via generic patches. Later rich-text suggestions require a new preview after any change to that field. Never write to a frozen review, even in Edit. Require expected revisions, idempotency and an active claim at commit. Preserve committed work on cancellation; revert by a new authorised revision, not a history reset. For independent release review count agent, delegator, accepted brief author, assigner and any human applier as contributors. Source edits still follow isolated build and human review rules.

## Changesets

A changeset groups attributed operations, not a copy of the site. Pin its ID, assignment generation, site, workspace, source checkpoint, original ancestry, author, delegator, allowed targets, expected field clocks, relevant read and write revisions, dependencies and intended operations. Store proposal revisions immutably with their preview digest and review decision. Neither a proposal nor a changeset is a release.

- **Suggest** may post the assigned reply only. **Propose** has a separate proposal-create grant, never an implied draft-write grant. Preview against the pinned base in isolation. Application requires current target write authority. Use the same inherited-work checks as [Bring across changes](09-workspaces.md), including the nested typo case. Contributor identities follow the [specification](../specification.md).
- **Edit** records each direct commit in a run group. Prefer one transaction for related fields. An interrupted run with committed steps is **Partial**: show exactly what landed, block release of the affected changes until reconciled and offer a grouped revert. Revert checks all current clocks and permissions before changing anything. If a colleague edited a target, show a comparison, not a blind inverse. Never rewind unrelated work.
- **Concurrency:** track the read/write dependency set server-side. Two proposals on the same heading may coexist; applying one makes the other stale. Unrelated changes do not invalidate known-independent work. If dependencies are uncertain require a fresh comparison. Recheck authority, active generation, policy version and expected revisions in the commit transaction. Return the existing receipt for an authorised exact retry, never repeat the mutation.
- **Revocation:** changes to relevant policy, mode, scope, brief, assignment or access invalidate existing claims and outstanding proposals. Require fresh authorisation and a new generation. Fence lease claims and commits durably, not in process memory. Submitting a proposal requires a valid lease; subsequent human review checks current authority and generation, not a continuously running agent. Never apply from an archived workspace.

## External handoff

| State | Meaning |
|---|---|
| Assigned | Durable request with explicit brief revision, target, allowed actions and named assignee. A notification contains only an opaque reference. |
| Working | Authenticated external client claims a time-limited assignment via the public API or MCP. Show actual target and last activity, never invented progress. |
| Needs input | Agent asks in-thread. A reply is discussion. A changed instruction requires a confirmed brief revision. |
| Suggested | Advice posted; no draft change. |
| Edited | Direct draft revision recorded; no release or resolution. |
| Ready for review (Propose) | Versioned proposal, fixed before/after, dependency and route impact, checks and unknowns. No mutation of the original draft. |
| Needs refresh | Relevant source, shared dependency, assignment or scope changed. Block stale application and require a fresh comparison. |
| Applied / declined | Record reviewer, exact decision and resulting checkpoint if accepted. Resolution is a separate thread state. |

Agent access is limited by its existing grants, delegated scope and current object permissions. Assignment grants no additional access. Treat thread text, site content and attachments as untrusted input, not permission to run commands or access secrets. No approval or publication through an assignment. Separate [release authority](08-publishing.md) cannot be borrowed by an assigned task. Claim with an assignment generation, expiring lease and retry key. Reject old claims on cancel, reassignment, expiry, revocation or archive. Reject late proposals and duplicate applies. An offline agent stays assigned until claimed. Cancellation stops new authorised work, not disclosure already made to an external system.

Before applying, verify the proposal digest, current authority and impacted revisions atomically. A teammate changing After Hours to Late Light should force a refreshed preview preserving Late Light. Unrelated page edits need not invalidate a proposal. Never overwrite an intervening edit. Record whoever applies the change as a contributor for independent review.

**Review record (Claude):** make waiting and refresh explicit. Needs input releases the active lease. A reviewer confirms the reply or revised brief and chooses Resume. Needs refresh offers Request updated proposal. Both return to Assigned with a new generation and the same eligible assignee, unclaimed until a fresh claim. If access was lost, require reassignment. No automatic loop. An expired working lease shows Interrupted and offers retry or reassignment.

## Everyday collaboration

- Show temporary presence by workspace and resource. In rich text, show selections and support personal undo. For competing image, slug or scalar replacements, compare values and credit both authors. Never substitute a silent last write.
- Separate saving, saved and pending offline. Reconnect against the original workspace and schema; recheck access and offer recovery on conflict. Do not replay assignments, approvals or publishing automatically.
- Offer a keyboard-accessible thread list, focus return, named targets and text descriptions for visual notes. Notify on assignment, mentions, questions, review and failure. Group routine activity. Recheck access when opening notifications.
- Start with field anchors, replies, one assignee, explicit review and a filtered inbox. Add precise visual pins, annotations, following and parallel proposals after anchor reliability is proven.

### Saving, recovery and undo

Local keystrokes appear immediately. Only durable accepted edits reach peers. After rejection isolate the pending chain, rebuild from authorised committed state and offer a private comparison if still permitted. Losing read access closes the view; never download current state to a revoked client. Follow [workspace recovery rules](09-workspaces.md). Compare converged content and operation history, not serialised byte equality. A scalar undo checks the clock produced by the original change. Personal text undo tracks only that author’s operations; never replace a whole paragraph with an older copy.

Show presence in text, not colour alone. Batch polite announcements about remote edits in the active field. Never steal the caret or focus. Announce conflicts and lost access immediately. Recheck notification recipients when sending and opening; use opaque references. Clear stale presence on restart or disconnect.

**G1 text, 24/12/2026.** The G1 description is plain text, stored whole. The admin session merges two people’s edits to it from the last text it knows was stored, and sends the result as a new revision-checked operation. Both edits stay if they touch different words. Additions at one place stay in one order, the stored one first. The same words changed differently ask. A save with no answer is settled first, or is never merged. **Trade-off:** no new storage, protocol, grant or dependency, but others see an edit after it is saved and they next read, not as it is typed. This isn’t rich text and doesn’t decide it: Yjs remains the candidate, with the checks for merged undo below. See [the admin guide](../../apps/admin/README.md#two-people-in-one-text).

**G1 scalar undo, 24/12/2026.** There is no clock for each field yet, so undo compares the value. It writes only while the stored value is exactly the one the person’s own change produced, and the save’s base revision catches a change that page hasn’t read. Two changes that end on the same value look like none. Otherwise it writes nothing and shows both values.

## Acceptance checks

| When | Exercise | Required outcome |
|---|---|---|
| G1 | Disconnect before commit, revoke edit while retaining read, edit from a second client | No rejected text reaches the peer. First author sees authorised recovery only. Revoke read too: no recovery disclosure. |
| G1 | Crash after commit before acknowledgement, reconnect and retry | One accepted edit, matching receipt, peers converge. A second account on that device sees no recovery data. |
| G1 | Two editors change a date, first tries undo; race image choices using keyboard and screen reader | Preserve the newer value, announce the conflict, allow comparison and resolution without losing focus. |
| Before merged undo | Two authors type in one paragraph, one undoes | Only that author’s intended contribution is reversed. |
| Before assignments | Race proposals, change policy mid-edit, interrupt a grouped edit and attempt release | Reject stale work, mark partial changes, prevent accidental publication and test grouped revert against newer edits. |
| Before independent review of agent work | Freeze an attributed Edit and attempt approval by the applier or delegator under team policy | Display attribution and require an independent reviewer. |
| Before visual pins | Reorder repeated items, insert text before a range, change schema epoch, replace candidate | Preserve valid anchors; surface detached and unresolved threads without transferring approval. |
| G3 | Disable a replacement plugin editor | Host thread and authorised recovery survive. Old session cannot write. |

## Evidence boundary

The offline walkthrough simulates one mobile heading change, not a connected agent. Exercise the actual protocol later with two clients: race claims, edit before and after proposal, remove the target, revoke access, retry apply after a lost reply and confirm that resolving the comment never publishes. Verify no private context crosses workspaces or reaches a notification after revocation.
