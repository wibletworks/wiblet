# Installed credential lifecycle

This [service](agent-credentials.ts) runs in a management transaction. The [installed HTTP adapter](installed-agent-access.ts) offers `neverExpires` for granular grants only to a currently admitted owner on the installed site. The password-only baseline has no strict MFA session, so it cannot offer this option. Full Owner creation and `ownerV1` stay off until the complete operation surface is available. The [existing seven draft tools](mcp/dispatch.md) keep their current grants.

## Admission and delivery

Use the installed site and the human session returned by the current management identity. Supply a [session host](database.ts) with the people lock. The service checks the same actor and session, active factor, strict session marker and current ownership tenure before and after the operation. A password-only installation cannot issue through this service. Signing out does not revoke an agent.

A delegated call needs an authenticated agent and its human root. The trusted issuer must check the exact client, credential generation, action, command and current policy under the same transaction in `AgentCustody.current`. Stage a private handoff for that same verified recipient in `stage`. Never send anything from a transaction or expose a token to a tool. Only an admitted human may receive the one-time token in the existing private response. A lost response requires reconciliation before any new operation.

- The internal issuer accepts a new `operationId`, a client label, either `preset: 'owner-v1'` or one explicit granular reach, and an independent `hours` choice of 1–720 or `'never'`. Both public adapters reject a preset in this slice. A delegated child remains bounded by its parent. A finite parent can shorten the effective date returned for an unlimited child.
- Rotate a live raw credential with its target ID, a new operation ID and the current decimal generation string. An absent generation in the agent list means `'0'`. Only the human root or an authorized Full Owner ancestor may receive the new credential in this slice. Another root cannot receive it. OAuth enrolments use separate reference custody. Rotation leaves the delegation and child links intact.
- Revoke a grant and its descendants with a target ID and operation ID. Use revocation after suspected disclosure. Restoring ownership never reopens a revoked grant.

The [storage migration](../../../internal/persistence/draft.sql) keeps original verifiers immutable and appends replacements. The [server](serve.ts) passes a `credentialHost` bound to the original verified credential into the draft gateway. It checks the verifier in **each** queued operation transaction. The agent boundary maps `RetiredProof` to `401 invalid-proof` and leaves database failures on the uncertain outcome path. The service records the human, caller, operation and target without the key. Rollback on any error is mandatory.

## Registered operations

The [MCP bindings](mcp/credential-operations.ts) cover granular issue, rotation, revocation and receipt lookup. Supply a trusted operation host holding the exact connection, installation, site, stage, client, resource policy and credential generation through commit. Use `credentialBindings()` for the schema fingerprints. Existing scoped keys inherit none of these operations. A failed handoff throws through the outer transaction. Check `core_agents_status_v1` with the original operation ID before retrying an uncertain write. A receipt confirms a past action and cannot recover the credential. These modules have no network mount or default recipient.

## Verification

Run `node --test apps/server/test/agent-credentials.test.ts` for scripted transactions only. The [PostgreSQL cases](../test/agent-storage.test.ts) require a separately allocated disposable environment. Verify migration, both lock orders, old and new proofs, active MFA loss, unchanged descendants, cross-root denial and cascading revocation before activation. Existing records must be retained on rollback. Reverting to a server that checks only the first verifier would revive old credentials, so disable credential traffic and retain replacement-aware verification during rollback.

[Installed credential tools](mcp/installed-credentials.ts) bind the installation, workspace, site and stage once. The issuer must lock the exact reference and current restrictions for every transaction. Rotation must retire that reference. The dispatcher checks owner ancestry, the operation and its decoded target before use and checks again before commit. A verified bearer alone grants no operation.
