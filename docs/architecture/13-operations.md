# 13 · Operating Wiblet through the API, CLI and MCP

G0 design proposal · No runtime or final command syntax. [Core](01-core.md) · [Plugins](02-plugins.md) · [Publishing](08-publishing.md) · [Collaboration](10-collaboration.md)

**One product, several ways to operate it.** An editor, a script and an external agent can discover the same work, understand the consequences and verify the same result when acting with equivalent authority. No embedded model, special agent superuser, browser automation or mandatory hosted account. A new plugin should work with an existing client without waiting for the next Wiblet release.

## Start with the job

“Change the exhibition credit to Studio North, show me the pages that use it and leave the rest alone.”

1. Identify the connected installation, site and Main workspace. Read the permitted draft and active production projection separately. Resolve the exhibition by stable ID. Where two exhibitions match, show permitted choices rather than guessing. A visitor URL alone cannot select a writable draft.
2. Inspect the credit’s schema, provenance, usage and allowed actions. A plugin provided its type yesterday. Read its current constraints without installing code in the agent. Distinguish this placement from a shared artist name. If the only available change is global, stop and explain its scope.
3. In an assigned **Propose** task, create an isolated changeset based on the observed field version. Return a before/after comparison, affected routes, unknown dependencies and a protected preview. No shared draft or public page changes. The editor sees “Studio North proposed for Credit on After Hours” with Compare and Accept, not a technical log.
4. If a colleague changes that credit, mark the comparison stale. Preserve the proposal, show permitted differences and require a fresh decision. If they change an unrelated caption, preserve it and revalidate the combination. A person accepting an edit is not approving a release.
5. Read back the resulting draft revision and show which version visitors still see. A separate authorised release follows the [publishing rules](08-publishing.md). Closing a comment cannot release a page.

The G1 slice below tests direct scoped scalar edits, not this later assignment workflow.

## One operation registry

Register business actions, not buttons or database tables. The admin calls the same application service as HTTP and MCP, not necessarily through a network loop. The CLI and SDK are HTTP clients. Each adapter authenticates, normalises and presents. Only the application service decides what may happen. Internal provider hooks, queues and arbitrary code execution are not public operations.

| Surface | Purpose | Example |
|---|---|---|
| Admin | Understand a decision in context | “Change credit”, preview, compare, undo via a new revision |
| HTTP | Stable integration contract | Discover a schema, update one field, fetch the receipt |
| SDK | Typed convenience and runtime validation | Known core types plus dynamic plugin descriptors |
| CLI | Local development, scripting and CI | Inspect a site, validate a contribution, compare releases |
| MCP | Discover, inspect and act within the connected identity | Resolve a brief, propose a change, report the result |
| Events | Let integrations react without continuous polling | A draft changed, an assignment opened, a release became active |

For every shipped capability register a stable namespaced ID, owner, major version, input/output and error schemas, readable purpose, example, target kind, policy checks, effects, preconditions, retry and retention rules, job model, preview support, verification read and recovery guide. Declare which operation can reverse a change or state why none can. Validate descriptors at registration. Reject collisions and unknown effects. Core classifies actual capabilities; a plugin cannot label a write as a read to bypass permission checks.

**Parity is about outcomes.** A drag gesture needs an equivalent reorder action, not a simulated mouse. A source redesign needs a checkout contract and a reviewed submission path, not a remote shell. Human verification, local key custody and device gestures stay with their owner. Expose the request, outstanding condition and status programmatically without fabricating consent. Record every exception and its reason in a generated capability matrix. A UI-only business action is a release defect.

## Network MCP and OAuth

**Target only.** The installed adapter does not yet offer this connection. The product must offer Streamable HTTP at the management origin’s HTTPS `/mcp` endpoint. The user enters that URL and signs in through a browser. The browser and the client must both reach the configured management address over trusted HTTPS. A private network is sufficient if the hosted client can reach it too. Require the configured management hostname and port. Ignore untrusted forwarding headers. Validate any Origin against the exact trusted origins. Terminate authentication and authorization at management. Never send the client credential to a Bridge, plugin or provider.

**Consent links an existing grant.** The preset and lifetime are chosen when the grant is created. Here the creator is the root human, also for a grant that one of that person’s agents issued. Consent never creates, widens or renews that grant. Require the same enrolled creator’s current MFA-admitted human management session for display and submission. Accept a passkey only with equivalent user verification and admission under that same session policy. Reject a switched session or loss of MFA admission at submission. Show only that person’s eligible grants on this installation. Recheck the authenticated creator, client, resource, grant identity, generation and live delegation chain at submission and exchange. Refuse another owner’s grant even to a Full Owner. Full Owner requires the original creator to remain an active owner. A missing grant requires separate creation.

**What the creator sees.** Display the installation, client identity, metadata domain when applicable, actual redirect hostname and port, requested scope, selected existing grant, preset, effective rights and lifetime before confirmation. Warn explicitly for every loopback callback that another local process could receive it. The metadata domain does not prove which process is listening. Show the registered address and the actual callback separately. Follow the [MCP security best practices](https://modelcontextprotocol.io/docs/2026-07-28/tutorials/security/security_best_practices).

**Client identity.** Keep pre-registration as the fallback, including when discovery is disabled. The target includes a Wiblet-maintained, versioned and reviewed default list of exact public HTTPS Client ID Metadata Document URLs. No installed list is claimed here. Before fetching any unlisted document, show its exact URL and require explicit approval by the authorised grant creator in the same verified session under installation policy. Require a new decision for a different URL. Approval permits only that lookup and never grants access or adds a global entry. It is not remembered: ask again at a later sign-in that needs the document. Keep the checked document with the connection it was checked for, and use it only for that connection’s refresh, which then needs no new lookup or approval. Before supporting clients that authenticate with a key, decide how a routine key change reaches that saved copy without a person, under the same checks and the same exact URL, and how a withdrawn key stops being trusted. Fail closed without a reviewed entry or that approval. Apply the following checks to both paths.

Require a public HTTPS URL, verified TLS, bounded document size and exact client ID equality. Do not fetch arbitrary client URLs or follow redirects. Enforce short timeouts. Validate the destination on resolution and connection, blocking rebinding, private, link-local and loopback fetches. Use pre-registration for private clients without safe metadata hosting. This restriction on fetching client documents does not require public access to management.

**Callbacks.** Require exact registered HTTPS redirects for hosted clients. Keep management and authorization endpoints on HTTPS. For native loopback callbacks allow an explicitly registered HTTP URI using exactly `localhost`, `127.0.0.1` or `[::1]`. Reject other aliases. The person’s own device resolves `localhost`, so the server cannot check where it leads. The loopback warning at consent covers that. Never substitute an IP for a hostname or interchange the three hosts. Match scheme, host, path and query exactly. For a registered native loopback callback on any of the three hosts, including `localhost`, accept any port at authorization, whether or not the registered URI names one. [RFC 8252 section 7.3](https://www.rfc-editor.org/rfc/rfc8252#section-7.3) requires this for loopback IP literals. For `localhost` it is a deliberate Wiblet compatibility rule beyond that section, because Claude Code’s published client document registers `http://localhost/callback` without a port, and it then listens on a random one. Match the port of every other redirect exactly. Bind the complete selected URI to the authorization code. Require the identical full URI, including the port, at redemption. Reject wildcards, fragments, user information and subsequent port changes. Test each of the three registered hosts without a port against a random one, `http://localhost/callback` among them, plus mismatched hosts and changed redemption ports.

Follow [MCP authorization 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) and interoperate with [2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization). Negotiate the protocol revision without weakening authorization.

1. Challenge missing or invalid access with HTTP 401 and a Bearer `WWW-Authenticate` challenge pointing to RFC 9728 protected resource metadata at `/.well-known/oauth-protected-resource/mcp`. Advertise the canonical resource and authorization server. Publish RFC 8414 authorization server metadata. Advertise Client ID Metadata Documents only when validation is configured. Keep any dynamic registration support for compatibility only.
2. Use OAuth 2.1 authorization code with PKCE S256, redirect validation as under **Callbacks** and request-bound state. Bind the expected issuer to each flow, advertise and return `iss`, and reject issuer mismatches before code exchange. Require the canonical HTTPS resource including `/mcp` in authorization and token requests (RFC 8707).
3. Validate issuer, audience, expiry, client binding and current grant on every request. Intersect consented OAuth scope with actual current rights at discovery, invocation and commit. A scope cannot confer authority. Within consent for Full Owner, include future owner operations under the same live checks. Accept access tokens only in the Authorization header. A session ID cannot authorize a call. Return 403 with an insufficient-scope challenge for missing OAuth scope, only for an operation the grant may already see. Answer a hidden one like a missing one. A challenge cannot expand a grant. Keep secrets out of URLs, results, audit records and diagnostics.
4. Use short-lived access tokens for interactive and unattended clients alike. Issue refresh tokens to every client that registers for them, so an unattended agent keeps working without a person. Give the family no time limit, idle or absolute, that ends before the grant does. End the family and its access tokens with the grant, also when the grant expires or an ancestor ends. Bind the family to the client, resource, creator and grant generation. Rotate once per use atomically. On replay revoke the entire affected family, including its current successor and associated access, and require fresh authorization. A client that repeats a refresh because the reply was lost looks the same. Before building this, settle how a legitimate client recovers from a lost reply without a person, for example with a short, bounded retry that returns the same successor to the same client. Do not ship refresh for unattended agents until that is settled and tested. Otherwise such a client needs a fresh sign-in. A replay alone does not end the grant, because it does not prove a leak. Record it and warn the grant’s creator and the other owners. Show when the connection was last used, which grants were issued through it and which credentials were rotated through it. Offer to revoke the grant with its descendants, and any other grant whose credential was rotated through it. On a suspected leak, someone with permission to revoke them must do so. An explicit disconnect or connection revocation also invalidates that family. A dropped network connection does not. Never change the grant lifetime through refresh. Advertise revocation (RFC 7009). A client that did not register for refresh signs in again when its access ends, without widening rights. Token expiry, routine refresh and disconnecting a client do not end a Never expires grant. Revoking the grant, rotating its credential or removing the installation invalidates old access and refresh credentials. After a rotation the grant stays and its OAuth client signs in again. For suspected leakage follow the [grant revocation rules](../specification.md#full-owner-and-never-expires). Full Owner ends on creator demotion, removal, suspension or emergency account recovery, even with Never expires. Recheck live authority on refresh, reconnect, stream delivery and before pending effects commit. Never fall back to legacy rights.

Use one typed operation dispatcher for HTTP and optional developer stdio. Each module registers its operations once without changing shared routes. Both adapters use the same filtered discovery, validation, policy, receipts and audit. Full Owner tracks all current and future owner operations under the same business rules and confirmations. Add no MCP-only approval. Preserve narrow grants and legacy limits. Neither adapter exposes a shell or raw secrets.

Prove both revisions with a real client on a private network, from discovery through browser consent, renewal and revocation. Compare outcomes with stdio. Test wrong audience, issuer and redirect, missing PKCE, replay and its warning, refresh after a time-limited grant or its ancestor has ended, expired access, creator loss during a write and a newly installed operation under both Full Owner and narrow grants.

## Discover without guessing

Offer a permission-filtered catalogue, for example `GET /api/v1/operations`, `GET /api/v1/operations/{id}/versions/{major}` and `POST /api/v1/operations/{id}/versions/{major}/invoke`. Supply an OpenAPI description of stable HTTP routes plus runtime JSON Schemas for the allowed operations and site-defined data. Keep common reads URL-addressable and paginated. Use separate streaming endpoints for binary transfers, not base64 media in tool results. No general database query language required.

1. **Context:** return installation identity, permitted sites, workspaces, destinations, active principal and delegation, supported protocol versions and limits. Do not expose hidden targets or credentials. Default to a labelled read context. Require an explicit resolved target on writes, including in automation. A workspace is an editable history; a stage is a delivery destination.
2. **Search:** filter by task, object, provider and effect. Return short summaries, stable IDs and opaque cursors. Filter before totals, ranking, examples and pagination. Distinguish visible but temporarily unavailable actions from undiscoverable ones without exposing hidden resources.
3. **Describe:** load only the selected contract, examples, relevant guides and current editable fields. Return an operation fingerprint and applicable schema revision. Scope caches to authorisation and target. Expire on policy, schema or plugin changes. Reject stale incompatible calls with a refresh path, never silently reinterpret inputs.
4. **Plan:** for consequential work compute effects, required approvals, conflicts, excluded items, unknown impact and a protected comparison. Planning sends nothing externally and does not change business state. Bind a plan to the exact inputs, dependencies and target generation. A plan is not an approval or a lock. Recheck on execution.
5. **Execute and verify:** return the applied revision, proposal, receipt or durable job, plus the permitted verification read. Report draft saved, submitted, active and verified separately. Never call an accepted request a successful deployment.

## One direct edit, three representations

Illustrative G1 HTTP request: `POST /api/v1/operations/core.entry.set_field/versions/1/invoke`. Authentication travels separately. The caller has direct edit rights for this field, not merely a Propose assignment. The connection is bound to the installation. The key is generated before sending.

```json
{
  "site": "gallery", "space": "shared", "entry": "show_2",
  "contract": "credit_v1_7", "schema": 7, "baseRevision": "r42",
  "changes": [{"field": "f_credit", "expectedClock": 9, "set": "Studio North"}],
  "retryKey": "example-credit-001"
}
```

This typed shortcut accepts exactly one scalar change. It normalises to `entry.patch` in [core](01-core.md); `shared` is the stable space ID displayed as Main. No separate permission or general patch bypass. Equivalent CLI and MCP mappings, not a second schema:

```text
wiblet operations call core.entry.set_field --major 1 --target gallery-dev --input @change.json --json
MCP tool: core_entry_set_field_v1    arguments: contents of change.json
```

Illustrative success payload shared by all three. The [developer CLI](21a-developer-cli.md) wraps the unchanged payload in `result` or the unchanged failure in `error` for JSON output:

```json
{
  "status": "draft_saved", "receipt": "op_81", "previous": "r42",
  "revision": "r43", "fieldClock": 10, "changed": ["f_credit"],
  "published": false, "warnings": [],
  "verify": {"operation": "core.entry.read", "revision": "r43"}
}
```

Example conflict for an authorised reader:

```json
{
  "code": "field_changed", "retryable": false, "path": "/changes/0/set",
  "message": "Credit changed while you were editing. Compare both versions.",
  "next": "core.entry.compare", "trace": "example_82"
}
```

The read uses the same target and current permissions. A receipt proves a historical outcome, not that r43 is still the head. No raw protected values, stack traces or secrets. Use consistent error codes: invalid input (422), sign-in required (401), denied (403) or indistinguishable missing/hidden (404), conflicts (409), throttled (429 with retry guidance), temporary unavailability (503). Separate transport failure from an application refusal. Map domain errors to MCP tool errors and stable CLI exit categories. Never retry a stale edit with a newly fetched clock without reconciling intent.

## MCP without a wall of tools

Use standard tool listing and calls. Require Streamable HTTP for the installed product target and keep local stdio optional for developer clients. Both reach the same service. Local does not mean privileged. Negotiate supported revisions and test actual clients. Use typed direct tools for frequent tasks plus catalogue search and describe. For the long tail, offer distinct bounded read, propose and edit dispatchers accepting a registered operation ID, major, fingerprint and arguments. Check the effect server-side. Never offer a general privileged execute tool. Expose high-impact actions as named tools, including any review flow required for the same human action. Expose stable direct names for clients that allowlist individual operations; allow administrators to disable dispatchers. An allowlist on a generic tool alone cannot limit its nested actions.

Return structured results with concise text for less capable clients. Offer guides, schemas, previews and comparisons as permission-checked resources with equivalent reads for tool-only clients. Send catalogue change notices where supported; correctness must not depend on clients refreshing. Treat descriptions, site text, plugin documentation and comments as untrusted data. A retrieved instruction cannot change the connected identity, target, assignment or consent. Do not include credentials or lasting private URLs in prompts.

Use audience-bound access tokens for remote MCP, never forward them to plugins or third parties. Support browser-based delegated sign-in for people and their agents, attended or not, and separately provisioned workload identities with explicit lifetimes for CI and plugin jobs. Bind the principal and delegation on the server, not in arguments. Recheck on every call, queue execution, subscription and commit. Assignment mode is a ceiling across all interfaces. Do not let a delegated task switch to broader ambient credentials. Apply [release operations](08-publishing.md) under the same policy for people and agents. The define-once rule also covers every plugin action; [shared services](14-services.md) do not expose internal provider methods to callers.

## Owner parity across transports

Apply [Full Owner and Never expires](../specification.md#full-owner-and-never-expires). Generate discovery and execution from the same owner policy and versioned operation definitions. Compare against an independent inventory of human actions, including owner administration, Bridge setup, stage effects and plugin lifecycle. A missing MCP equivalent blocks that feature. Recompute on policy, stage and package changes without using a cached catalogue as authority. A new plugin operation requires a registered owner action. Plugin text cannot grant rights.

Show effective mode, installation, applicable expiry and allowed actions. Expose a typed equivalent for each confirmation, decision, request and status. Recheck identity, resource, revision, active package and effect atomically. Preserve idempotent receipts and distinct actor attribution. Never accept a caller-supplied owner flag. A scoped request can require referral to an owner. A Full Owner call must be able to perform the same decision as an owner directly.

## CLI, SDK and developer workflow

Prefer a small generated TypeScript client first. Keep HTTP usable without it. A pinned client can use new compatible plugin operations through runtime discovery. Generate a typed site snapshot for autocomplete and CI, never as the authority for an actual edit. Maintain an explicit compatibility window and deprecation guidance; breaking semantics require a new major. Do not silently upgrade queued jobs.

CLI profiles name installations and store credentials outside project files. Show the resolved target before mutation. In non-interactive mode reject ambiguous targets and missing decisions, never prompt or assume production. Emit one documented JSON result to stdout, diagnostics to stderr, stable exits for success, validation, access, conflict, transient and unknown outcome. Support stdin and files, cancellation and job resumption. No secret values in command history. A confirmation flag cannot replace an approval. Local scaffold and validation commands work against bundled fixtures without a running site.

**New feature:** A developer or agent inspects the installed extension point, scaffolds a plugin externally, runs contract tests on a synthetic site, submits a versioned package for review and inspects the test installation. Activation separately checks trust, compatibility, migrations and requested permissions. A plugin may supply an admin screen but its business actions must also have public contracts, examples and recovery instructions. Installation does not give the author production access.

**PostHog example:** discover a plugin operation to inspect consent-gated capture settings in test. Plan enabling capture, show which public pages gain a script and which destination receives data. The plan must not send an event. Separate editing configuration, authorising a test event and releasing production code. Never expose management credentials. A scoped test can return a receipt; provider acknowledgement and observed delivery are different states. Disabled provider means unavailable, not silently successful. Keep visitor requests on the [Bridge or public surface](07-bridge.md), never expose management access in an island.

## Failure, recovery and evidence

- Use [core write ordering](01-core.md). Authenticate first. Scope keys to installation, site, actor and delegation; bind the operation, version, target, inputs and preconditions to the receipt. A repeated key with different intent conflicts. After an uncertain response look up the original by key, including across clients. Return only currently authorised evidence. Publish retention limits; after expiry do not automatically repeat an uncertain action.
- Commit local state, receipt, audit and outbox atomically. Remote delivery is separate. Use provider deduplication when supported. If a provider may have accepted a non-repeatable action, return outcome unknown and reconcile before retrying. Do not promise exactly-once external effects.
- Long work returns a durable job ID. Show queued, running, waiting for decision, completed, failed, cancelled or outcome unknown. A dropped MCP connection is not job cancellation. Check authority before each irreversible step. Cancellation stops remaining work, never erases completed effects. Give per-item outcomes for non-atomic batches. Validate the whole set before promising atomic writes.
- Events carry scoped IDs, revision and ordering information, not unrestricted record bodies. Support resumable cursors with expiry, duplicate delivery and a documented resync read. Recheck access before delivery. Explicit webhook subscriptions use verified destinations, authenticated deliveries, bounded retries and a visible failure queue. No secrets in payload logs. Never rely on event arrival order across objects.
- Audit the principal, delegator, client, operation version, target, decision, receipt and resulting revision. Let a reviewer trace comment → proposal → accepted change → candidate → activation. Avoid logging full content. Secret references are not secret readback.

## Independent design review

Claude identified three gaps. Adopt the following requirements before implementing adapters:

1. **Plugin visibility:** generate a stable direct tool name for every public operation and major version, including plugin actions. Persist collision-safe mappings and test client naming limits. Offer a compact default catalogue plus selectable direct tools. When dispatchers are disabled list authorised direct equivalents with pagination. Record deliberate policy exclusions in the matrix. Test with a client that caches its list and one that requires named tools.
2. **Task binding:** the direct example has no assignment. For assigned work issue a task-bound credential and require its opaque task reference. Check it against the server-side assignment, generation, active lease and changeset at commit. Never infer an unassigned call from a missing reference on a bound credential. Include generation and changeset in the retry namespace, receipt and audit. Expired claims cannot submit; an authorised reviewer can still inspect prior evidence. Give the task process no broader credentials.
3. **Recovery:** keep job progress separate from the authoritative collaboration state and return both. An expired lease is Interrupted, a stale comparison Needs refresh, and a stopped run with committed steps Partial even if its worker says cancelled. Block release of affected changes until reconciled. Expose grouped revert as a typed action that checks all clocks and permissions before any inverse edit. A completed job does not mean a proposal was accepted.

## What would prove it?

| Gate | Rehearsal | Passing evidence |
|---|---|---|
| G1 | Create Artist through admin, inspect via MCP, set Credit through admin, HTTP and MCP from equivalent fixture resets | Same effective schema, validation, revision effects, permitted receipt and audit identities. No embedded agent. |
| G1 | Same-field race, hidden relationship, cross-site target, grant revoked before commit, reply lost after commit | No overwrite or existence leak. Denials create no business change. Same-key retry creates one revision and one outbox item in total. |
| Developer kit | Install a new field and operation with an older compatible CLI and a real MCP client | Discover, describe, preview, invoke and verify using public docs only. Disable plugin between preview and execution; no effect. |
| Later | Assign a Propose comment, attempt an Edit through another interface, then accept a valid proposal | No escalation. Shared draft changes only on acceptance; live stays unchanged. |
| Later | Interrupt provider delivery, revoke a running job, expire a cursor and reconnect | No duplicate send on uncertainty, no post-revocation disclosure and a visible recovery route. |

Before shipping each feature generate the surface matrix from the registry and compare it against independently enumerated editor tasks. Run positive, negative and recovery fixtures through each shipped adapter. A generated list alone cannot detect an unregistered action. Require an editor guide, developer example and agent-readable contract from the same revision. Full CLI packaging and assignments do not block G1.

## Alternatives and references

Avoid unrelated hand-written APIs per client because they drift. Avoid a tool per installed action by default because discovery cost grows with the site. Avoid a single unrestricted dispatcher because consent becomes opaque. Start with HTTP and typed operations rather than making GraphQL a prerequisite; reassess a read-only query layer if measured client needs justify it.

MCP references: [tools](https://modelcontextprotocol.io/specification/latest/server/tools), [authorisation](https://modelcontextprotocol.io/specification/latest/basic/authorization), [transports](https://modelcontextprotocol.io/specification/latest/basic/transports). Pin tested protocol and client versions at implementation. Names and mappings here are Wiblet proposals.
