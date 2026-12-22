# 18 · Events, automations and workflows

G0 proposal · [Operations](13-operations.md) · [Bridge](07-bridge.md) · [Shared services](14-services.md) · [Authority](16-identity.md) · [Contacts](17-contacts.md)

**Make the common website job readable as a sentence.** Keep durable event delivery in core. Provide a native rule editor for routine work and optional handoff to external systems. No hosted workflow dependency, embedded scripting language or general-purpose graph editor required. Names are examples, not a shipped API.

## One enquiry, three independent outcomes

A visitor submits a quote request. The Bridge persists the submission and receipt together with its outbound record before showing success. If management is offline, the receipt still means stored, not notified. Import the receipt once. Forms emits `forms.submission.accepted` only after the configured validation and moderation policy passes. A duplicate handoff cannot start another acceptance. Rejected spam never starts a customer email.

> **When** Quote request is accepted in Production
>
> **If** the visitor requested a reply
>
> **Then** queue the approved acknowledgement through Email.

Offer a starter recipe that groups independent rules under “New quote request”. A separate rule notifies the sales channel with a protected link, not raw form answers. Another creates a CRM opportunity using the submission reference. Use an already confirmed contact link when available. A guest enquiry stays a lead without forcing an identity match. No step subscribes the visitor to marketing. Do not let contact matching or CRM downtime delay acknowledgement. If a plugin lacks a required capability, mark that rule unavailable, name the dependency and require an explicit decision about enabling the rest.

The operator sees each outcome against the receipt: **Email queued · Team notified · CRM needs attention**. Open the CRM error, fix the connection and retry only the failed action. Provider acceptance does not prove delivery. Never offer “run everything again” as the default recovery. Warn if Forms already owns an equivalent acknowledgement; use one owner and a shared business deduplication key across rules for the same intent.

## Vocabulary and boundary

| Part | Meaning | Example |
|---|---|---|
| Event | Immutable fact after a commit; not a veto or permission | A form passed moderation |
| Trigger | A subscription to a specific fact, or later a clock or manual start | Quote request accepted |
| Condition | Typed, side-effect-free check | Requested reply equals true |
| Action | Existing authorised operation selected by the rule | Queue transactional acknowledgement |
| Automation | Saved and versioned trigger, conditions and ordered actions | Notify sales |
| Workflow | A longer process with durable state, waits or decisions | Review a proposed homepage and request changes |

Core invariants such as taking a durable receipt, granting access and checking an exact release belong to their owning operations. Turning off automations must not disable them. An event cannot undo a committed sale. A workflow may request review or remind an eligible reviewer, not manufacture approval. Never publish the latest draft because an unrelated approval event arrived. Agent assignment signals availability, not authority: the agent must claim the current task through [collaboration](10-collaboration.md).

## Operator experience

Start with recipes and an accessible list of When / If / Then steps. A site without rules needs no setup. Pick a source and target by name. Show only compatible fields from the event or previous action outputs. Label whether values are from the event revision or read now. Distinguish missing data from false. A missing required input stops that path visibly. Offer simple ordered actions for dependent work; independent outcomes use separate rules. No raw JSON needed.

Draft → simulate → review → enable. Simulation uses fixtures by default, never dispatches messages, invokes live provider writes or changes records. Show matched and skipped conditions, resolved destinations, data leaving the site, action owner and unknown provider outcomes. No arbitrary plugin code in simulation; unsupported previews say not simulated. A real test is a separate authorised action using test bindings and capture destinations. Editing an active rule creates a draft. Show a diff and pending runs before enabling. Production enablement is a separate privileged decision, not implied by editing content or installing a plugin.

History answers “why did this run, skip or stop?” Show event time, rule version, target, safe step results, attempt count, next retry and permitted recovery. Separate no matching event from condition false. Redact payloads, enforce source access on links, retain minimal evidence with an expiry. Notify on persistent failure or a paused rule, not every success.

## Define once, including plugins

Event producers register a namespaced versioned fact, owner, disclosure policy, subject, revision, stable event ID, occurrence time, origin, correlation and cause. Trusted infrastructure attaches installation, site and relevant workspace or stage. Do not infer Production from Main. Keep event envelopes minimal; resolve permitted data using the pinned revision. If it has expired, stop rather than substitute the newest record. Evaluate current consent, delivery restrictions and authority again before effects.

Actions explicitly opt into automation using the [existing operation registry](13-operations.md). Reuse the handler, permissions, schemas, retry contract and receipts. Do not expose every API method as an unattended action. Plugins may supply typed predicates over allowed projections, not arbitrary scripts. Validate compatibility at edit and activation. Pin contract versions and step IDs. A removed plugin or incompatible upgrade pauses affected steps with repair instructions. Expose rule creation, inspection, simulation, activation, suspension and safe recovery through the same API, CLI and MCP contracts as the admin. No special agent path.

## Execution and authority

- Persist business state and outgoing fact in one transaction. Dispatch after commit through a durable worker using the existing store initially. No external broker required. Assume duplicate or out-of-order deliveries. Bind each event to the active rule version at event commitment using a durable activation boundary; retries never select a newer version. New rules do not replay old events implicitly.
- Save a unique run per installation, site, scope, rule and event. Persist per-step progress and a stable intent key before external work. Reuse the key on retries and pass it to providers where supported. Reconcile after a crash. Retry bounded transient failures with backoff; invalid configuration needs repair. Unknown external acceptance requires reconciliation, not blind resend. Preserve completed effects and present partial outcomes honestly.
- Each active rule has a named accountable owner and a narrow workload grant. Enabling requires authority to delegate the relevant reads, writes and outbound data flows. A visitor event supplies data, never credentials, a destination URL or elevated permissions. Do not reuse installer sessions. Recheck source, destination, service grants and suspension before each effect. Revoke or pause on loss of required authority. Never allow a rule to change its own permissions or approve a release.
- Carry causal identifiers through internal events. Block recursive re-entry by default. Limit chain depth, fan-out and rate per site, including external callbacks where causal IDs may be lost. Isolate failures and keep a visible recovery queue. Pause stops new runs and holds unfinished steps; show what is already in flight. Resume requires explicit review of held work and missed events, not automatic catch-up. Never silently rebind old runs to new credentials or destinations.

## External systems and later workflows

Offer scoped outgoing webhooks for tools such as n8n. Verify destinations, authenticate deliveries, include stable IDs, minimise data and show delivery status separately from external completion. Inbound integrations use authenticated, typed endpoints with replay protection and their own limited authority. They cannot assert internal events such as release approval. Prefer one owner for each side effect. No unmanaged callback URL from visitor data.

Later add manual runs, time-zone-aware schedules and durable delays. Show next occurrences and define missed-run and daylight-saving behaviour before activation. A reminder must recheck current state after waking: a cancelled booking gets no reminder. A wait for human input stores the exact decision target, deadline and permitted responders. If a newer revision supersedes it, request fresh review. A website release rollback does not rewind operational history, resend receipts or restart jobs.

## Review refinements (Claude)

1. One receipt timeline starts before any rule: stored at Bridge → awaiting import → in moderation → accepted or rejected → individual action states. Expose only observed states. If management cannot reach the Bridge, show the last successful sync and unknown status, not an empty inbox presented as current. Name any missing service: “Submission saved, notification unavailable”. Link to the existing job and service status instead of inventing a second job model.
2. Promote definitions only. Resolve stage-specific identities, recipient mappings, connections and grants locally. Never copy credentials, runs, event cursors, pending sends or enabled state. Imported or restored rules start paused. Simulate and approve before enabling. Use a new activation boundary; do not replay missed events or silently replace a running production version.

## Evidence and sequencing

G1 proves commit and event integrity, not a workflow builder. In the Forms exercise use local fake transports, a test inbox and synthetic submissions. Disconnect management, reconnect twice, accept one submission and verify one logical acknowledgement. Leave a second submission in moderation. Fail CRM, retry and confirm no repeat email. Test the same effect already configured by Forms. Revoke access mid-run, change a rule while queued, simulate unknown acceptance, remove a provider, trigger a cycle and clone production configuration to test. Require no real sends, no stale grants and a clear recovery path. Before adding a canvas or arbitrary branching, identify a recurrent site task the simple editor and external handoff cannot cover.
