# Appendix A. PostHog as the reference plugin

**Decision:** Use PostHog as the reference for how deeply an optional plugin can integrate. The following behaviour is proposed. Nothing in core should recognise PostHog by name. The plugin must be buildable by an external developer or agent using only the published SDK, documentation and normal permissions.

### Phased proof

**A1 · Basic integration.** Consent-aware page views, server-confirmed conversion, one native page panel, stage isolation, failure handling, public operations and documentation. Validate against synthetic traffic only. Test it alongside G4 if authorised.

[Run the A1 collection, admin and MCP mock](../../plugins/posthog/README.md) with synthetic data. The exercise includes SQLite replay, an isolated native panel and a private SDK build that registers two OFF copies of the same package. The signed local simulator checks consent separately. Installed owner approval, live consent, the mounted admin route and provider integration still need end-to-end proof.

**A2 · Depth benchmark.** Experiments, edge variants, replay, surveys, identity mapping and richer diagnostics follow demonstrated need, provider entitlement and a privacy review. They are not prerequisites for site migration. The journey and checks below describe the complete benchmark; record A1 and A2 results separately.

### What editors see

A page editor can open Analytics alongside SEO and History. Show traffic, sources, conversion and fresh or stale status. Allow optional list columns, dashboard widgets, media interactions, release comparisons and contextual links to heatmaps, funnels, errors and replays where supported. Provide a mapping editor for events from other plugins, a sanitised test view and explicit controls for sampling, consent and stage targets.

### Reference journey

An editor opens a landing page, compares visits and completed sign-ups across releases, and requests a new design from an external agent. The agent builds a template variant in an isolated branch. The editor previews both variants in test, selects the existing `signup_completed` event as the goal and reviews the audience and data collection settings. An authorised operator promotes the tested artefact and explicitly enables the production experiment. The editor sees results against the actual variant served, can open the corresponding PostHog report and can stop the test without redeploying. A before/after comparison alone is not evidence of causation.

### Required public extension points

| Platform contract | PostHog use | What the platform must provide generically |
|---|---|---|
| Admin UI | Page insights, release comparisons, dashboard cards, connection health, contextual links | Page, collection, release and dashboard slots, accessible controls and scoped permissions |
| Browser runtime | Page views, route transitions, interactions, web vitals, optional surveys, error capture and session replay | Consent changes, navigation lifecycle, approved asset loading, redaction markers and performance budgets |
| Server events | Confirmed sign-ups or form completions, independent of a thank-you page loading | Versioned event schemas, stable occurrence IDs, durable retries, deduplication and delivery diagnostics |
| Edge rendering | Resolve a flag to a registered, compatible template variant before returning HTML | Bounded decisions, safe default, cache isolation, consistency across hydration and variant-specific previews |
| Publishing | Correlate behaviour and errors with page, template and release; report a deployment | Stable IDs, dependency checks, release events, stage context and rollback hooks |
| External access | Discover configuration, inspect reports, validate tracking, manage mappings and control experiments | Typed, permission-checked operations shared by UI, API, CLI and MCP; audit trail, dry runs and approval gates |

Support optional identity and group mapping for signed-in sites. Reset identity on logout. Treat surveys, replay, experiments, error tracking and analytics as independently configurable capabilities. Do not duplicate the entire PostHog interface. Link to specialist views. Check provider API support and account entitlements before promising a control; expose unsupported capabilities clearly, never simulate success.

### Operating rules

- **Stage isolation:** Default development, previews and test to capture off or a dedicated test project. Promote mappings, never credentials, active experiment state or test telemetry. Show the target project and stage before enabling production. Private query credentials stay server-side. Prefer scoped OAuth for customer connections.
- **Privacy:** Default to no collection before consent. Apply policy on both client and server. Allowlist properties, strip query strings and personal values, disable unrestricted autocapture, and exclude admin, private previews and sensitive routes. Replay requires explicit enablement, masked inputs and blocked sensitive regions. On withdrawal stop collection and recording. Provide a local event inspector with sanitised examples.
- **Attribution:** Attach stable page ID, template version, content revision, release ID, stage and the variant actually shown as appropriate. One logical navigation produces one page view. Record exposure only for a served variant. Use server acceptance as the authoritative completion event; reuse the same occurrence ID on retry. Never send submission bodies.
- **Delivery:** A provider outage must not block the page or submission. Prefer locally available flag decisions with a bounded fallback. Never mix variants in a shared cache. Both variants retain accessible, indexable HTML, correct canonical URLs and normal HTTP status codes. No crawler-specific content. Display stale report timestamps and distinguish missing data from zero conversions.
- **History:** Version mappings, event definitions and variant bindings. Track external experiment IDs and detect remote drift. Rolling back the site does not rewind analytics or external experiment state. Fall back safely if a variant disappears. Disabling must stop capture, queued dispatch and variant selection without breaking the site. Remote data deletion is separate and explicit.

### Acceptance checks

1. From a clean neutral starter, install using public interfaces only. Repeat setup via an authorised external agent, with no admin clicks required for platform actions. Verify denied roles cannot read reports or enable capture. Provider consent remains a separate authorisation.
2. Inspect browser and server traffic before consent, after opt-in and after withdrawal. Use synthetic sensitive values to verify masking and exclusion. Verify test traffic never reaches production.
3. Navigate directly, through client routing and back. Retry a confirmed submission after a lost response. Verify one event per intended occurrence in the test project and correct release attribution.
4. Exercise both variants through a shared cache, including cold loads and hydration. Verify correct HTML, no cross-visitor leakage, keyboard access, metadata and measured performance against a plugin-off baseline.
5. Block provider access, revoke credentials and simulate rate limits. Verify the site still renders, submissions persist, reports show an actionable status and retries are bounded.
6. Promote, roll back, then disable the plugin. Check actual front-end behaviour and external experiment status separately. Confirm no residual capture or broken templates.
7. Ship editor guides for setup, consent, interpretation and stopping an experiment. Ship developer guides for event contracts, template variants, SDK hooks, API/MCP examples, failure recovery and removal. Verify both guides against the candidate version.

### Provider references

[Web SDK](https://posthog.com/docs/libraries/js) · [Feature flags](https://posthog.com/docs/feature-flags/creating-feature-flags) · [Collection controls](https://posthog.com/docs/privacy/data-collection) · [Replay privacy](https://posthog.com/docs/session-replay/privacy) · [API access](https://posthog.com/docs/api)

### Test owner acquisition

The [server adapter](../../apps/server/src/analytics-off.ts) prepares one local analytics offer for an already provisioned, paired Test installation. It takes a trusted acquisition snapshot, the current owner's session and credential epoch, the expected request digest and the restricted Test writer supplied by the supervisor. There is no public endpoint. Never take these inputs from a visitor, agent, package or browser request.

The ordinary management intent and stage review check the current owner, signing key, destination, physical database, source pin and inventory. The owner reviews the exact acquisition message and signs it outside the adapter. One record attempt uses the existing PostgreSQL OFF writer. A spent job must match the original proof. If acknowledgement is lost, reconcile the matching job and receipt before further action. A refusal after recording management intent can leave that intent pending. Review or withdraw it through the existing owner controls.

A recorded receipt proves OFF storage only. It cannot authorise a Bridge delivery, service selection, activation, analytics query or event. The Forms supervisor remains restricted to its approved package. Its existing source inventory cannot approve analytics. A separate reviewed source binding and supervisor integration are required before an installed trial.

Run the [adapter tests](../../apps/server/test/analytics-off.test.ts) with the server dependencies installed and Node 24.

```sh
node --test apps/server/test/analytics-off.test.ts apps/server/test/test-off-supervisor.test.ts
```

These tests run the real owner admission, SDK, signing verification, management intent and PostgreSQL writer against database client doubles.

A separate check uses two real PostgreSQL 17 servers. One has Wiblet’s own management tables and a session signed in with an authenticator. The other is a Test database made by the Keeper’s own setup, on a private socket with no network. It needs Docker with the PostgreSQL image from [Setup](../setup.md#start-it-with-node) loaded, and makes and removes its own containers.

```sh
node --test apps/server/test/analytics-off.check.ts
```

It checks that an unreviewed source, another physical database, another login, an older owner epoch, a wrong signature and an ended session keep nothing. It also checks that signing out waits for an approval in progress, that the restricted login can’t read or change anything else, and that two approvals at once leave one OFF receipt. Run on 27 December 2026, all four cases passed.

The Keeper’s setup records a reviewed source for Forms only. The check adds the analytics one itself, as the database’s administrator. A supervisor that does this after a review is still missing, and so are real pairing, storage recovery and a delivery to the Bridge. Keep the frozen alpha package unchanged until its runtime inputs are reviewed again.
