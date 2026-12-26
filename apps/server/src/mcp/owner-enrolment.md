# Owner enrolment and connection lifetime

## What the owner can do today

On an installed site, an admitted owner can choose **Never expires** for a granular agent in Workbench. This leaves its scope unchanged. The [installed adapter](../installed-agent-access.ts) checks the current site, MFA session and ownership before offering that lifetime. Fixed sites use the older finite contract.

The [Agents screen](../../../admin/connected/agents.tsx) shows **Full Owner** only if the server advertises `ownerV1`. The installed adapter omits that capability and refuses preset requests. [POST /api/agents](../serve.ts) returns 422 for that refusal. The [browser client](../../../admin/connected/agent-access.ts) expects a one-time token on success. The [MCP credential operations](credential-operations.ts) also reject preset issuance.

## What the private Test issuer does

[enrolTestOwner](generation.ts) is an internal transaction with no Workbench caller. It accepts an already approved client, a verified owner session, an operation ID and either 1–720 hours or `'never'`. It checks the approval, issues through the installed credential service and binds the resulting agent to the client, installation, main workspace and Test stage. Its response contains only `grant` and `expiresAt`. The [consent flow](installed-issuer.md) can select an eligible grant. It cannot create one. Enrolling a signing device is a separate action.

Do not enable the Workbench capability by returning a raw credential from this transaction. The [product contract](../../../../docs/specification.md#full-owner-and-never-expires) includes every stage and current owner operation. The [registered client](registered-client.ts) accepts Test only. Its approval is specific to a client, not a name entered in Agents.

## Supervised private Test connection

The [review screen](../../../admin/connected/test-owner-enrolment.tsx) and [request handler](owner-enrolment.ts) share a separate path, `/api/agents/test-connection`. The GET response names the configured installation, site, main workspace, Test stage, callback, client ID and MCP address. The owner chooses a lifetime and confirms that exact review in a POST. The server derives identity from the current management session. It returns an opaque reference, address and deadline. The screen directs the owner to sign in through the configured client. If a reply is lost, check Agents before issuing again.

The [admission function](owner-enrolment.sql) uses the ten-minute window from [management reauthentication](../origin/password.ts), measured from strict MFA session creation. Password re-entry alone cannot refresh it. The management writer must install the function after strict identity, stage and client setup. The restricted drafts transaction holds the people lock, checks stage visibility and owner revisions before and after binding, and verifies the client registration and new owner lineage. No request field can select a different caller or recipient.

The [Test runtime](../installed-test.ts) accepts `ownerConnections: true` only as a trusted supervisor option alongside an approved `issuer`. Leave it absent by default. Apply [prepareTestIssuer](generation.ts) migrations before starting the private runtime. The [management route](../serve.ts) requires the installed loopback listener on an ephemeral port, strict sessions, the matching installation and a live supervisor. It applies the ordinary origin checks, rejects bearer authorization and limits the JSON body to 8 KiB. The Workbench cookie stays on loopback. The HTTPS address displayed in Agents belongs to the registered OAuth resource.

In Agents, check the Test client ID, callback, release, installation and address. Select a lifetime and choose **Approve owner access in Test**. Enter the displayed HTTPS address in the registered client. Sign in there and select the Test grant. To stop access, choose **End** in Agents. Test connections have no copyable token or replacement-token action.

The [Test dispatcher](installed-routes.ts) composes the manual, Forms and optional SEO tools. It lacks the installation-wide owner surface. The supervised issuer checks private stage visibility and an active approved release at consent, discovery and the existing operation checks, including when creation is switched off. A missing release or stage permission blocks use. Disabling creation does not revoke grants. The management action holds the current package lease during issuance and rejects a changed review. This integration does not implement agent-issued descendants or enable `ownerV1` on the token route.

## Reconnecting

Never expires applies to the delegation. The [OAuth configuration](oauth.ts) sets a five-minute access token and a 30-day refresh token with no reuse interval. With offline access, the pinned provider computes each new refresh deadline from issuance, subject to any shorter resource policy. A client must store the rotated token and discard the old one. If the refresh window lapses, reconnect through consent using the existing eligible grant. Reconnection cannot extend a finite grant, undo revocation or restore lost ownership.

## Verification before activation

Run `node --test apps/server/test/mcp/owner-enrolment.test.ts apps/server/test/agent-credentials.test.ts` for scripted admission and delivery checks. They exercise no database or provider.

In a disposable PostgreSQL installation with synthetic owners, use the restricted drafts role and ordinary MFA sessions. Verify both terms through the management entry point, exactly one enrolment and audit event on retry, and no surviving grant on failed binding. Reject a different client, a peer recipient and expired proof. Check consent and refresh across the 30-day boundary, including an idle client reconnecting. Revoke the ancestor and repeat after creator removal and restoration. Confirm that active and queued work stops, an old refresh token cannot restore access, and existing scoped grants retain their original permissions.
