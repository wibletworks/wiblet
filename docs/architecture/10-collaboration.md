# 10 · Collaboration and assigned comments

G0 proposal · [Workspaces](09-workspaces.md) · [Publishing](08-publishing.md)

**A thread carries the request, its context and the proposed change.** People and external agents participate through the same permission checks. No built-in model, automatic prompt execution or parallel task board required.

## Pin → assign → compare → apply → resolve

On a mobile preview, select the exhibition heading and write “Make this heading smaller on mobile.” A composer defaults to **this occurrence, mobile only**. Show the shared component and affected scope before assignment. A mention notifies; only explicit assignment queues work. Offer a person or permitted connected agent. Show what will be shared and where. No connection? Keep the comment open, not falsely in progress.

Capture site, workspace, exact source checkpoint, page ID, stable placement and field or text range, viewport, locale and variant. Include an authorised link to the original context. Keep pixel coordinates as hints only. Repeated cards need stable record IDs. If the target disappears or matches several elements, ask to reattach instead of guessing. No automatic screenshot or private page dump. A release review thread remains attached to its frozen candidate and stage. A correction creates a draft proposal, never edits that candidate.

The agent returns a preview and a summary: “52 → 34 px. One mobile heading. No desktop change.” If this requires altering the shared Heading component, show affected uses and request broader scope rather than changing every heading. If no exposed setting exists, propose a reviewed source change in an isolated workspace. Apply means accept into a draft through the correct content or code review path. It never means approve production. The reviewer can request changes, decline or resolve separately. Reopen without undoing accepted work.

## External handoff

| State | Meaning |
|---|---|
| Assigned | Durable request with explicit brief revision, target, allowed actions and named assignee. A notification contains only an opaque reference. |
| Working | Authenticated external client claims a time-limited assignment via the public API or MCP. Show actual target and last activity, never invented progress. |
| Needs input | Agent asks in-thread. A reply is discussion. A changed instruction requires a confirmed brief revision. |
| Ready for review | Versioned proposal, fixed before/after, dependency and route impact, checks and unknowns. No mutation of the original draft. |
| Needs refresh | Relevant source, shared dependency, assignment or scope changed. Block stale application and require a fresh comparison. |
| Applied / declined | Record reviewer, exact decision and resulting checkpoint if accepted. Resolution is a separate thread state. |

Agent access is limited by its existing grants, delegated scope and current object permissions. Assignment grants no additional access. Treat thread text, site content and attachments as untrusted input, not permission to run commands or access secrets. No agent approval or publication. Claim with an assignment generation, expiring lease and retry key. Reject old claims on cancel, reassignment, expiry, revocation or archive. Reject late proposals and duplicate applies. An offline agent stays assigned until claimed. Cancellation stops new authorised work, not disclosure already made to an external system.

Before applying, verify the proposal digest, current authority and impacted revisions atomically. A teammate changing After Hours to Late Light should force a refreshed preview preserving Late Light. Unrelated page edits need not invalidate a proposal. Never overwrite an intervening edit. Record the agent as contributor and human as reviewer.

**Claude review:** make waiting and refresh explicit. Needs input releases the active lease. A reviewer confirms the reply or revised brief and chooses Resume. Needs refresh offers Request updated proposal. Both return to Assigned with a new generation and the same eligible assignee, unclaimed until a fresh claim. If access was lost, require reassignment. No automatic loop. An expired working lease shows Interrupted and offers retry or reassignment.

## Everyday collaboration

- Show temporary presence by workspace and resource. In rich text, show selections and support personal undo. For competing image, slug or scalar replacements, compare values and credit both authors. Never substitute a silent last write.
- Separate saving, saved and pending offline. Reconnect against the original workspace and schema; recheck access and offer recovery on conflict. Do not replay assignments, approvals or publishing automatically.
- Offer a keyboard-accessible thread list, focus return, named targets and text descriptions for visual notes. Notify on assignment, mentions, questions, review and failure. Group routine activity. Recheck access when opening notifications.
- Start with field anchors, replies, one assignee, explicit review and a filtered inbox. Add precise visual pins, annotations, following and parallel proposals after anchor reliability is proven.

## Evidence boundary

The offline walkthrough simulates one mobile heading change, not a connected agent. Exercise the actual protocol later with two clients: race claims, edit before and after proposal, remove the target, revoke access, retry apply after a lost reply and confirm that resolving the comment never publishes. Verify no private context crosses workspaces or reaches a notification after revocation.
