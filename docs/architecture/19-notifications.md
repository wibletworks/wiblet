# 19 · Notifications and activity

G0 proposal · [Collaboration](10-collaboration.md) · [Operations](13-operations.md) · [Services](14-services.md) · [Identity](16-identity.md) · [Events](18-automations.md)

**After an interruption, show what still needs a decision, what changed and where to resume.** A person can use Wiblet without connecting an external channel. No separate chat or task database.

## Three questions, three views

| View | Question | Behaviour |
|---|---|---|
| Inbox | What needs my attention? | Personal, prioritised, with Needs action and Updates. Unread is a filter, not a task state. |
| Activity | What happened here? | A permission-filtered timeline on a page, release or site. Group edits by session rather than listing keystrokes. |
| Audit | Who did what under whose authority? | Restricted evidence of grants, approvals, changes and outcomes. Independent retention. Not cleared by inbox actions. |

Use source records as the authority for pending work. An unread mention is not an assignment. Reading, archiving, marking all read or muting updates never accepts a proposal, acknowledges an incident, resolves a thread or clears an outstanding obligation. Keep outstanding work visible even if its original notification expires. Badge counts distinct visible open requests, not messages. Use a separate unread indicator.

## Worked interruption

A designer asks an agent to change the mobile heading. The agent needs clarification. Show one item: “Which pages should use the smaller heading?” Open the original mobile placement with its thread. A reply alone does not resume work. The designated reviewer with confirmation rights confirms the revised brief and chooses Resume. A later proposal changes the next action to Compare. Show the exact before/after and provide an accessible text alternative. Opening the comparison on a phone then a laptop preserves the outstanding decision. If the heading changed again, show Needs refresh, not Accept.

After a separate release, four failed delivery attempts for the same destination produce one incident. Show the current consequence, last successful release if known, next retry and a link to permitted evidence. A later successful retry updates that incident and removes the old action. Never infer recovery from silence. A new failure after confirmed recovery is a new incident.

## Attention and delivery

- Default: in-app requests for assignments, questions, reviews and failures requiring intervention. Mentions and replies go to Updates unless they carry a real request. Routine saves, agent progress and successful background jobs belong in Activity. Suppress redundant self-notifications, not failures or obligations.
- Let people follow a thread, page or release and mute routine updates. Support per-category immediate, digest and off preferences, personal time zone and quiet hours. Snoozing postpones a reminder, not the deadline. Show waking time and keep snoozed work discoverable. Never hide a blocking failure at its point of use. Protect essential account security notices against ordinary mute rules; no plugin may declare itself mandatory.
- In-app is the baseline. Use shared Email when configured. Additional delivery providers such as Discord, Slack and push are optional. Keep personal preferences separate from administrator-approved team routing. A team channel is not proof of permission to see private content. Default to a generic message and an authenticated opaque link; no form answers, customer details, private titles, preview secrets or approval buttons in external messages. Customer receipts are transactional mail, not staff preferences.
- A notification wakes an external agent, never grants a task or permission. It carries only an opaque reference. The agent must authenticate, obtain current context and claim the current generation. Reassignment invalidates prior actions. No automatic production authority.

## Implementation contract

Derive attention from committed events and current obligations. A plugin registers a versioned category, default audience rule, grouping key, typed target and an existing permitted operation for the next step. Core validates recipients, priority and channel. Neither raw HTML nor arbitrary destinations come from event data. Use the same registry for list, inspect, read, snooze, preferences and authorised actions across all shipped surfaces. A notification is not a second implementation of the action.

Deduplicate delivery by site, environment, recipient, event, category and channel. Group visible items separately by subject and obligation or incident generation. A new assignment generation or candidate cannot inherit a stale read or snooze. Delayed events cannot reopen resolved work. Use durable cursors and resynchronise from current state after a gap. Mark-all-read applies only through the observed cursor. On reconnect reconcile server state without stealing focus. Announce significant changes in text and support keyboard navigation and return focus.

Recheck recipient access when generating, listing, counting, sending a digest, opening and acting. Remove revoked items and cached snippets from active views on revocation; never reveal whether a restricted target exists. Previously delivered copies cannot be recalled. An old link never acts on a newer candidate. Use bounded retries and the provider receipt; an uncertain email outcome is not permission to resend. Keep the inbox working during a provider outage. Test and development use capture destinations, never production recipients.

## Review refinements (Claude)

Route questions to the assigner if eligible, otherwise the designated authorised reviewer. Re-evaluate when access changes. If neither qualifies, flag an unassigned decision to an authorised coordinator without disclosing restricted content. Do not silently grant access. Interrupted and Partial are Needs action, not progress. For Interrupted, offer retry or reassignment. For Partial, show committed edits and the release block, then offer reconciliation or a permission-checked grouped revert. Test both with a revoked assigner.

## Proof before adoption

Use synthetic fixtures. Mark everything read while a proposal is waiting and a new mention arrives. Verify the review remains and the newer mention stays unread. Resolve on another device, replay an older event and reopen an old link. Revoke access between digest creation and send. Reassign an offline agent, fail a provider repeatedly, recover, then simulate a new failure. Check counts, source links, accessible names and duplicate suppression. An unfamiliar operator should identify the next decision and distinguish a saved draft from a failed live release. No full notification centre required for G1.
