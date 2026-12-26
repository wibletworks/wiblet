# Installed management and retained packages

## What starts today

[The start command](../reference/commands.md#wiblet-start) prepares the [management listener](../../apps/server/src/installed-management.ts) before reading installation state. With a private installation directory, an invalid loopback setting stops startup. The supervisor option discards the published port so the management origin follows the bound port. A missing private installation stays missing. A local checkout keeps its usual port.

The launcher accepts the two serving logins. It rejects administrator credentials, prototype site settings, a second listener configuration and prebuilt Forms or manual registries. Existing Bridge connections and publication settings pass through. Startup neither scans the [offline package store](offline-store.md) nor opens a form. This option gives no new access to a site or stage.

## Proposed registration contract

The following interfaces are for a future opt-in Test host. This change supplies no registration endpoint.

1. Use `defineOperation({ binding, inputSchema, hold, decode, run, project })` for each application service. Call `composeOperations(modules, reservedNames)` once per installed inventory. Each binding identifies its owner, dotted operation ID, major version, reviewed revision, target, effects, checks and preconditions. Use `withInputSchema` to include the complete input schema digest in the descriptor fingerprint. Store the approved owner, ID, major and fingerprint together. Reject duplicate IDs at the same major, duplicate tool names and collisions with existing tools. Text descriptions and package manifests alone cannot register a service.
2. Each executable operation supplies a closed object schema, decoder, transaction holder, service and result projection. List and call use the same visibility decision. Check visibility before returning validation details. An unknown name and an inaccessible name must be indistinguishable. Recheck policy and authority before committing or disclosing results.
3. Resolve `{ creatorId, grantId, clientId }` in the trusted transport on each request. Bind the authenticated client and grant to installation, workspace, site, stage, destination, resource, restrictions, agent, human sponsor and credential ancestry. For a plugin, include the exact package digest and instance binding. Keep scoped approvals pinned to reviewed operations. A time limit of `null` removes only the clock deadline. Revocation, ancestor loss and creator loss still terminate authority. Full Owner follows the current owner's business permissions and independent-review rules.
4. For Forms, the installation supplies a trusted `TestFormsHost` separately from settings. Its inputs are the site, signed Test link, approved inventory, withdrawal signal and agent resolver. Check the current paired peer, private socket, policy, database, generation, candidate and signed lease selectors before exposing `plugin_forms_read_v1`. Require a stored scoped grant or a separately verified current owner. Abort on withdrawal and rebuild the registration from newly approved inputs.

## Keeping packages switched off

Recheck [installedOff](../../internal/plugin/store.mts) on the management and Test sides against the approved publisher, ID, version and digest. Retain earlier versions for receipts and rollback. Never infer the active version from directory order. For the proposed Test exchange, require one signed owner decision, a one-use reservation and a matching signed stage receipt before storage preparation. Reconcile an uncertain delivery against the original receipt before any further action.

Keeping bytes and preparing storage authorize no visitor traffic. A separate reviewed release switch and current stage policy must identify the exact package, schema, layout and binding. Missing or inconsistent evidence keeps the operation unavailable. Leave production, mail delivery and remote consent outside this Test registration.

## Independent review

- Run `node --test apps/server/test/installed-management.test.ts` on Node 24. Check the normal listener defaults, ephemeral loopback selection, refusal of conflicting settings and the empty private installation case.
- Confirm the start command selects the listener before opening storage. Check that previews, Pages, shared request handlers and legacy key scopes are unchanged.
- Before any later activation, verify package retention, signature and receipt matching, schema drift, hidden calls, policy withdrawal during discovery and revocation before delivery. Require a separate supervised Test run with physical audit receipts and an unchanged production stage.

A successful Test read holds the session and stage through response finish and the audit. Node also closes a completed response. Only an early disconnect cancels delivery. Verify the audit separately because HTTP 200 alone cannot establish that the audit committed.
