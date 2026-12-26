# Composing MCP operations

[The dispatcher](dispatch.ts) is private server code. This change installs no listener, route or tool. The existing seven draft tools keep their current paths and grants. A new registration must never inherit a legacy key merely because it is called full.

## One composition point

The installation supplies reviewed modules and reserves all names already served by the existing handler. Build this once per installed inventory. Reject a duplicate at startup. When a feature is absent, omit its module. Do not infer a service from a guide, manifest, URL, tool argument or OAuth scope.

```ts
const dispatch = composeOperations(installedModules, existingToolNames);
const tools = operationTools(dispatch, resolveGrant);
```

Use this same object for the network transport's `RemoteTools` and the development adapter. Only the transport verifies a credential. For each request supply the authenticated `{ creatorId, grantId, clientId }` to `tools.resolve`. It returns a request-local dispatcher or null. Refuse null. Use `tools.list(api)` or `tools.call(api, name, input)`. Never cache the dispatcher for a session. A successful listing does not authorize a later call. A write with status `unknown` may have committed. Check the domain receipt before retrying.

The issuer's `resolveGrant` reads the current grant and creator and returns `{ installation, workspace, site, stage, agent, sponsor, grant, client }`. The sponsor, grant and client must match the verified binding. Keep access tokens, cookies and raw credentials outside this object. Select the installed site and stage on the server. A rotating access credential must not change a grant's lifetime.

## Ownership and dependencies

| Owner | Files and responsibility | Before connecting |
| --- | --- | --- |
| Registry | [Operation contracts](../../../../internal/operations/README.md), `dispatch.ts`, [dispatcher tests](../../test/mcp/dispatch.test.ts) | No SDK, listener or service dependency |
| Transport | `mcp/network.ts`, OAuth and development transport adapters | Authenticate every request, pass the verified binding, call the shared object |
| Issuer | Grant resolver and transactional authority | Bind installation, workspace, creator, grant and client. End Full Owner permanently on loss of ownership. Preserve scoped snapshots |
| Feature | Its own adapter, guide and tests | Export a module using `defineOperation`. Include a reviewed binding, exact schema and decoder, hold, domain service and public projection |
| Runtime | Installation composition and signed source | Provide the explicit inventory and reserved names. Verify migrations, matching signed source and rollback before activation |

Only the composition owner changes the installed module list. Feature authors need no changes to `serve.ts`, `agents.ts` or `mcp/handler.ts`.

## Transaction contract

Use the same domain service as the admin. The hold receives the principal, exact descriptor and either a list request or a decoded selector. Acquire the appropriate locks before supplying the held context. Resolve live rights and source pins from the installation. The context includes the grant and client, transaction, exact resource scope, saved selection, clock and `allowed` check. Check **every** descriptor effect, creator, client, grant version, resource, stage, package binding and human business constraint through commit. Record both identities in the transaction. Roll back on throw. A declaration never authorizes plugin execution.

The issuer projects current Full Owner rights only inside that hold. It must never make a scoped snapshot dynamic. Sign-out leaves a grant alone. Reappointment cannot revive an ended grant. Filter results through the feature projection before release. Do not return credentials.

Run `node --test internal/operations/*.test.mts apps/server/test/mcp/dispatch.test.ts` with Node 24. The synthetic example checks a package replacement, a guessed name, a client mismatch and revocation during a write. It uses a transaction double. Real issuer, OAuth, database and signed-stage integration remain separate checks.

Following the [identity rules](../../../../docs/architecture/16-identity.md), direct calls check current visibility before decoding arguments. For example, an unexpected field returns `denied` for both a hidden tool and an unknown name. Only a visible tool can return `invalid`. A valid call still checks the exact resource and effects under its own transaction.

## Reviewing a schema and a connection

Build the grant inventory with `withInputSchema(binding, inputSchema)` from [the catalogue](../../../../internal/operations/catalogue.mts). Use the same binding and schema in `defineOperation`. The dispatcher computes the digest again. A changed schema requires fresh review even when its name and revision are unchanged. Object member order is immaterial. The host must still revise the binding when changing decoder semantics or the result contract.

An explicit null deadline removes only the time limit. The host still checks the root creator, every applicable ancestor, current stage access and individual effects under the same hold. Preserve the original lifetime and checks for legacy selections. Never convert a missing deadline into a permanent grant. A changed principal or stage closes this request binding. Resolve a new request with the verified transport identity.

Hidden and missing operations still have the same refusal. After visibility succeeds, an outage before execution is unavailable. A lost response after a possible write has an unknown outcome. Reconcile it before retrying. The two runtime modules are packaged alongside the dispatcher. This adds no listener, route, rotation mechanism or default registration.
