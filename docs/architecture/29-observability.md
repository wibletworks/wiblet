# 29 · Observability, logging and diagnostics

G0 proposal. Complements 07, 13, 18, 20, 21A, 22 and 25–28. Test question: can a restricted operator explain a missing email after an upgrade without seeing the recipient, repeating the submission or relying on a third-party monitoring service?

## Confirmed product decisions

- Core groups incidents and supports assignment, comments, acknowledgement, escalation and resolution history. Leave on-call scheduling, public status pages and postmortem tooling to extensions.
- Automate bounded, low-risk recovery with visible attempts, backoff and escalation on exhaustion. Consequential interventions require explicit policy and authority. Never blindly repeat uncertain external effects.
- Core verifies deployments and offers configurable ongoing checks for public sites and connected services. Independent observers and synthetic browser journeys are optional integrations, not installation prerequisites.

## Start at the affected object

Give each page, deployment, plugin, workflow and receipt a contextual activity view backed by the same permitted evidence as the installation health view, CLI, API and MCP. Owner summary: effect, scope, when last checked, next safe action and link to the installed guide. Developer detail: stable reason code, revision, provider version, attempts and timings, with gated diagnostics. Agent response: typed evidence references, source, freshness, unknowns and allowed next operation IDs. No embedded AI. A search result or diagnosis grants no permission to act.

## Evidence contract

- A receipt proves one committed operation. An audit entry records who acted, delegated authority, target, policy decision and result reference. Record required audit and outbox with the mutation or refuse it. Never sample mandatory evidence. No credentials or full record dumps.
- A business journey joins durable facts across independent stores. Bridge acceptance, installation acknowledgement, workflow run, send intent, attempts, provider acceptance and downstream delivery evidence are distinct. A workflow can fan out. Separate logical effect ID from attempt ID. Preserve trusted site/stage scope, original release and form binding, handler version at execution, and observed vs occurred times. Order by causal links, not remote clocks. Reconcile by receipt after reconnect. Late, contradictory or repeated provider events are deduplicated and retained for reconciliation. A provider acceptance is not inbox delivery; absence of an event is not failure.
- Structured logs aid investigation. Traces explain latency. Metrics describe aggregate health. None substitutes for receipts. Use OpenTelemetry conventions for optional telemetry; start a fresh internal context at untrusted edges. Do not propagate personal information or private metadata via baggage. Traces may expire or be sampled without changing the known business outcome. Distinguish unknown, expired, pending and confirmed failure when authorised; never disclose hidden steps via counts or gaps.
- For a timeout after dispatch, reconcile against provider evidence or a proven idempotent retry contract. Otherwise hold as uncertain, not automatically failed. No automatic fallback send. Confirmed rejection can be retried only after correcting the cause and checking current policy, destination, provider and original intent. Recheck state under a claim before dispatch. Never rerun the entire form or reset other successful branches. Journal any intentional new send as a new authorised effect.

## Health and incidents

Separate public routes, intake, management, publishing, collaboration, storage, integrations and recovery by stage. For each record vantage point, last attempt, last success, timeout and expiry. A stale probe becomes unknown, not healthy. Show degraded capabilities separately from working ones. Distinguish last backup from last successful restore test. A local check is not visitor availability. Only probe configured owned targets; limit redirects, resources and interval. No production writes from a health check. External observation and off-host notification are optional and necessary for detecting total host loss from elsewhere.

Group occurrences by stage, component, safe reason and compatible cause, not message text or visitor. Keep actual affected record versions separate. Open on impact or sustained thresholds, allow assignment to a person or registered agent, acknowledge without resolving, deduplicate alerts, bound escalations and verify recovery. Distinguish service restored from remaining failed jobs. Route alerts via existing workflows with a reserved core incident inbox and loop guard. Never depend solely on the failed provider to report itself. Maintenance suppresses notifications, not collection. CLI host-side read-only checks work without the management API; report unavailable data honestly.

## Small installation

Use PostgreSQL for durable evidence, incidents, indexing and bounded metric rollups. Keep high-volume logs in a rotated local sink and diagnostic samples in a bounded buffer. No mandatory collector or SaaS, no new visitor script. Measure save latency, job age, stuck receipts, publication time, disk headroom, worker restarts, dropped telemetry and recovery age. Bound labels to controlled dimensions; no per-user IDs, raw URLs or query terms as labels. Separate measured worker process usage from estimates for shared or trusted execution. Reserve storage for writes. Drop low-priority telemetry first, record gaps, never block core work on an exporter. Apply per-plugin size/rate quotas. Reject unsafe custom attributes and treat plugin messages as untrusted text.

## Privacy and retention

Default deny raw bodies, cookies, headers, query strings, personal identifiers, tokens, environment values and arbitrary stack locals. Use allowlisted fields before persistence or export. Current object and field authority applies before aggregation, search, related links, autocomplete and exports. Separate rights for health, evidence, sensitive details, temporary debugging, export and intervention. Remote exporters require explicit destination, scoped data classes and a test. No background upload to Wiblet Works. Support packs are opt-in, local, time- and component-scoped, previewable and audited. Debug windows expire automatically; immutable redaction rules still apply. Keep debug detail shortest, aggregate trends longer, and durable business/audit evidence under separate retention policy. Do not prune evidence still needed for retry safety, reconciliation or active holds.

## Independent review amendments

Adopt Claude Sonnet’s two findings. For observed pre-commit refusals keep bounded counters by known form, stage and safe reason, not content. Counts do not identify a specific attempt; an unreachable host may leave no evidence. Provide a durable attention queue, responsible role and escalation deadline independent of email for uncertain effects. A restricted user may request authorised review. An authorised handler can record handled elsewhere with audit; this does not change delivery evidence. Rehearse escalation with email unavailable.

Use the public SDK to declare effect identity, retry guarantees, reconciliation support and versioned reason codes. Core persists the handler version and intent before dispatch through the transactional API, never the lossy logging path. If recording fails do not dispatch. After crash or upgrade use compatible reconciliation or hold and escalate, never guess. Test with a separately packaged provider lacking a lookup hook.

## Acceptance rehearsals, not implementation evidence

1. With admin stopped accept a synthetic enquiry on an eligible form, inside its policy window, on independent intake. Check that a form that is not eligible is refused with no receipt. Reconnect twice. Follow one receipt across an upgrade. Simulate rejection, timeout after acceptance, duplicate webhook and a late bounce. One logical intent, no duplicate automatic delivery. Test restricted views, forged correlation IDs and expired traces.
2. Break email alert delivery and crash a noisy plugin. Persist one grouped incident without recursive sends. Verify recovery separately from backlog. Stop exporter and fill diagnostic quota. Check durable writes and bounded memory. Simulate unknown host status from a stale probe.
3. Plant synthetic secret and personal canaries. Inspect UI, CLI JSON, MCP, logs, export, support pack and outbound headers. Revoke access mid-investigation. Check no secret or restricted counts escape. Stop management and compare host-side evidence against an independent synthetic probe.

Reference: [OpenTelemetry context propagation](https://opentelemetry.io/docs/concepts/context-propagation/).
