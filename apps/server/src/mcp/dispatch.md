# Composing MCP operations

[The dispatcher](dispatch.ts) is private server code. It installs no listener, route or tool. The existing seven draft tools keep their current paths and grants. A new registration must never inherit a legacy key merely because it is called full.

## One composition point

The [draft route catalogue](draft-routes.ts) binds the seven existing HTTP selectors to the input schemas shown by the [stdio handler](handler.ts). The server uses those selectors for POST requests. The dispatcher automatically reserves their names even when the installation passes no additional reservations. These descriptors identify existing operations. They never grant access.

[Draft transactions](../agent-draft-host.ts) read the proved agent's grant from storage. An independent scoped key keeps the same field and reach checks. A Full Owner key must also hold its current [creator chain](../owner-lineage.ts). A scoped child holds its issuing owner's chain and its own shorter term. The service still runs as that child. After the service returns, a failed check rolls back the transaction before the result can leave. A missing or stale chain raises a specific subtype of `NotAnAgent`. Only the agent boundary maps this refusal to `401 invalid-proof`. A database failure still yields `503`. An uncertain write must be reconciled using the original operation ID. Run the lineage migration before starting this server. The [offline checks](../../test/mcp/draft-routes.test.ts) use a scripted database connection. They do not verify PostgreSQL locks or installed migration.

This change enables neither Full Owner issuance nor remote OAuth. The installation supplies reviewed modules. Build this once per installed inventory. Reject a duplicate at startup. When a feature is absent, omit its module. Do not infer a service from a guide, manifest, URL, tool argument or OAuth scope.

```ts
const dispatch = composeOperations(installedModules, additionalReservedNames);
const tools = operationTools(dispatch, resolveGrant);
```

**Proposed integration.** This revision contains neither `mcp/network.ts` nor a `RemoteTools` interface. The example above constructs an in-process registry only. A future network transport and development adapter should share the same object. The transport must verify the credential. For each request supply the authenticated `{ creatorId, grantId, clientId }` to `tools.resolve`. It returns a request-local dispatcher or null. Refuse null. Use `tools.list(api)` or `tools.call(api, name, input)`. Never cache the dispatcher for a session. A successful listing does not authorize a later call. A write with status `unknown` may have committed. Check the domain receipt before retrying.

The issuer's `resolveGrant` reads the current grant and creator and returns `{ installation, workspace, site, stage, agent, sponsor, grant, client }`. The sponsor, grant and client must match the verified binding. Keep access tokens, cookies and raw credentials outside this object. Select the installed site and stage on the server. A rotating access credential must not change a grant's lifetime.

## Ownership and dependencies

| Owner | Files and responsibility | Before connecting |
| --- | --- | --- |
| Registry | [Operation contracts](../../../../internal/operations/README.md), `dispatch.ts`, [dispatcher tests](../../test/mcp/dispatch.test.ts) | No SDK, listener or service dependency |
| Transport | Proposed network and development adapters | Authenticate every request, pass the verified binding, call the shared object |
| Issuer | Grant resolver and transactional authority | Bind installation, workspace, creator, grant and client. End Full Owner permanently on loss of ownership. Preserve scoped snapshots |
| Feature | Its own adapter, guide and tests | Export a module using `defineOperation`. Include a reviewed binding, exact schema and decoder, hold, domain service and public projection |
| Runtime | Installation composition and signed source | Provide the explicit inventory and any additional reserved names. Verify migrations, matching signed source and rollback before activation |

Only the composition owner changes the installed module list. Feature authors need no changes to `serve.ts`, `agents.ts` or `mcp/handler.ts`.

## Transaction contract

Use the same domain service as the admin. The hold receives the principal, exact descriptor and either a list request or a decoded selector. Acquire the appropriate locks before supplying the held context. Resolve live rights and source pins from the installation. The context includes the grant and client, transaction, exact resource scope, saved selection, clock and `allowed` check. Check **every** descriptor effect, creator, client, grant version, resource, stage, package binding and human business constraint through commit. Record both identities in the transaction. Roll back on throw. A declaration never authorizes plugin execution.

The issuer projects current Full Owner rights only inside that hold. It must never make a scoped snapshot dynamic. Sign-out leaves a grant alone. Reappointment cannot revive an ended grant. Filter results through the feature projection before release. Do not return credentials.

Run `node --test internal/operations/*.test.mts apps/server/test/mcp/dispatch.test.ts` with Node 24. The synthetic example checks a package replacement, a guessed name, a client mismatch and revocation during a write. It uses a transaction double. Real issuer, OAuth, database and signed-stage integration remain separate checks.

Following the [identity rules](../../../../docs/architecture/16-identity.md), direct calls check current visibility before decoding arguments. For example, an unexpected field returns `denied` for both a hidden tool and an unknown name. Only a visible tool can return `invalid`. A valid call still checks the exact resource and effects under its own transaction.

## Reviewing a schema and a connection

Build the grant inventory with `withInputSchema(binding, inputSchema)` from [the catalogue](../../../../internal/operations/catalogue.mts). Use the same binding and schema in `defineOperation`. The dispatcher computes the digest again. A changed schema requires fresh review even when its name and revision are unchanged. Object member order is immaterial. The host must still revise the binding when changing decoder semantics or the result contract.

An explicit null deadline removes only the time limit. The host still checks the root creator, every applicable ancestor, current stage access and individual effects under the same hold. Preserve the original lifetime and checks for legacy selections. Never convert a missing deadline into a permanent grant. A changed principal or stage closes this request binding. Resolve a new request with the verified transport identity.

## Open limits before route activation

The server uses the draft catalogue for its existing paths. No additional module is mounted. The dispatcher adds no listener and enables no production access. Resolve these limits before connecting a transport.

- **Stage selection.** Each resolved connection is fixed to one server-selected stage. A stage change closes that binding. Full Owner should cover every stage where the creator has authority, subject to the same business rules. The dispatcher has no way to select among those stages on one connection. The host must resolve and verify the intended stage for each request.
- **Visibility and outages.** [`registeredService.discover`](../../../../internal/operations/registration.mts) catches failures during the visibility check. A store outage can hide one tool or leave the list empty. A direct call can return `denied` just as it would for a hidden or missing tool. An empty list or denial alone cannot establish that permissions changed. After visibility succeeds, a failure entering the execution hold can return `unavailable`.
- **Issuer errors.** An issuer exception can escape unchanged from `tools.resolve` or either identity check in `tools.list`. The initial identity check in `tools.call` maps an issuer exception to `unavailable`. A transport must catch and redact raw errors before sending a response or logging diagnostics.
- **Transaction retries.** Each host `hold` must execute its callback exactly once and roll back on throw. Discovery and execution have separate holds. If a host commits a write and invokes the execution callback again, the second authority check can fail and return `denied` even though the first write committed. A lost write response can also produce `unknown`. Reconcile the original operation against its durable receipt before retrying any uncertain write.
- **Schema enforcement.** The lower-level `registeredService` still accepts a binding without `inputSchemaDigest` and can execute it with a matching selection. The MCP path through `defineOperation` computes the digest with `withInputSchema`. Require that path and verify the reviewed schema digest for every executable registration before activation.
- **Results that are not JSON.** `tools.call` turns the result into text after the hold has committed, outside any catch. A value that JSON cannot hold, such as a BigInt or a loop, throws there. The write stands and the caller gets an exception instead of `unknown`. TypeScript is the only guard. Check the projected result before commit.
- **Reasons for a refusal.** `invalid` does not say which field is wrong, and no status says that a revision is stale or in conflict. A person sees both. The existing tools return `issues` and `next`, and the [operations design](../../../../docs/architecture/13-operations.md) asks for a code, path, message and next step. Return the same reasons before an agent depends on this.
- **Timing.** A hidden name opens a hold and a missing name does not, so the answers match but the time they take can differ. Decide whether that matters before names can be guessed over a network.
- **Long lists.** `list` opens one hold for each operation, one after another. Measure it with a full owner catalogue.
