# Manage an offline Test provider

[Owner guide](resend.md) · [Registry](provider-registry.md) · [Session adapter](../../apps/server/src/provider-settings.ts)

Ordinary startup leaves email settings off. A supervisor can supply `notices` to the [private Test runtime](test-notice-handoff.md) to enable the owner HTTP route and policy host for synthetic capture. There is no settings screen, MCP registration or live delivery. The [separate capture exercise](resend-capture.md) uses its own in-memory settings. Running either check leaves the other unchanged.

For owners, configuring the reviewed example clears any earlier choice. Selecting it requires a separate decision. Withdrawing removes the preset and the selection. No action releases old notices. All outcomes keep external delivery off. Configured means the preset was accepted. It proves neither domain verification nor possession of a working credential.

## Owner operations

The tests pass synthetic same-origin POST requests directly to `providerSession` under `/api/plugins/email/` with content type `application/json`. A [bounded Test route adapter](resend-trial.md) now exercises these request shapes in process. When enabled, the installed router requires a strict same-origin owner session, rejects bearer credentials, bounds the request body, signals cancellation on disconnect and prevents caching. Never send an API key, address, provider identity, issuer or device proof. The exact compact body is at most 192 bytes.

| Path suffix | Body | Result |
| --- | --- | --- |
| status | `{"stage":"test"}` | Current provider ID, selection and configuration flags, delivery off and revision |
| configure | `{"stage":"test","expected":"<revision>"}` | Accept the fixed reviewed preset and clear selection |
| select | Same revision shape | Select the configured provider for this stage |
| withdraw | Same revision shape | Clear both selection and configuration |

Use the latest returned 64-character revision. Changed package, profile or generation requires another review. A failed or missing response can hide a committed change. Read status before deciding what to do. Never retry blindly. With no working package inventory or authority, refuse these operations and use independent stage suspension.

## Generic provider integration

The shared operation is `providerOperation(value, host, who, action, raw, authorized)`. Bind the actor and authorisation callback on the server. The registry owner supplies `ProviderHost.hold` with an exact generic registration, reviewed package inventory and independent stage decision. No Resend-specific code is imported by the settings module. The exercise uses the Resend package as a fixture.

Keep Full Owner parity in the central integration. Reuse the four actions under the held issuer chain and separate device review. Do not expose them to legacy or scoped callers. This checkout does not install the dispatcher or signed guard from the historical integration. No prompt, test input or client-supplied role is authority.

## Installation and queue owners

The host holds the installed package inventory, device approval and stage policy in the existing transaction after the people and session locks. Verify the exact site, Test pairing, generation, provider registration and independent reviewed profile. The profile digest must bind the pairing epoch, approved preset and device decision. The session and ownership checks establish who may act. They cannot stand in for that decision. Keep device proof out of request data, projections and audit logs.

`ProviderHost.hold` must refuse absent evidence and supply a withdrawal signal and `current()` that remain valid through commit. Every change must compare the previous generation, update provider and notice policies together, clear obsolete grants and leave earlier jobs held. The host must record both identities, issuer attribution, action and generations with the write. Repeated holds in one transaction must see that transaction’s pending write. Before commit the service checks the exact package, profile, generation, configured flag and selection against the expected outcome. A mismatch rolls back the write and audit together. Never commit inside a callback. Return false on a failed write or audit. No route creates a Forms grant, dispatches work, changes a credential or starts another queue worker. The supervised Test host uses the configured stage database. Verify its transaction and rollback behavior on an isolated installation before relying on it.

Run `node --test apps/server/test/provider-settings.test.ts internal/plugin/providers.test.mts plugins/resend/adapter.test.ts` with Node 24. The [tests](../../apps/server/test/provider-settings.test.ts) call the server adapter through the ordinary session transaction with a scripted identity, database and policy host. They cover ownership loss, withdrawal, audit rollback and stale revisions. They do not start HTTP, prove a real MFA login or demonstrate database locks.
