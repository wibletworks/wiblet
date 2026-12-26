# Connecting an agent over HTTPS

**Private implementation, awaiting integration.** There is no live endpoint in this checkout. The examples below use invented addresses. The [local stdio adapter](README.md) remains available for development.

## For the person connecting an agent

The intended connection setting is Streamable HTTP at `https://management.example/mcp`. The client and the browser must both reach that management host over the existing private network or HTTPS proxy. A cloud client may have no route there. Keep site bridges private.

1. Add the URL to the agent client and choose OAuth. The client should open Wiblet in your browser. Check the host before signing in.
2. In the owner account, check the client ID and exact return address. Treat client names as unverified. Choose the site and grant explicitly. Cancel if the requested access or return address looks wrong.
3. Once connected, list tools and try a permitted read first. If you end the grant or lose owner access, a subsequent request must fail. Reconnect through the browser after a credential expires and cannot refresh. Never paste a token into a conversation or URL.
4. If a write loses its response, read back the operation status before retrying. Keep the same operation ID.

These steps need the management route, normal browser login and grant picker supplied by the integrated product. Only the official TypeScript client has been exercised, using an in-process Fetch adapter. No installed agent or browser has connected by URL.

## For the operator and integrator

[Authorization in 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization) and [authorization in 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) share protected-resource discovery. The [2026 transport changes](https://modelcontextprotocol.io/specification/2026-07-28/changelog) replace initialization with per-request metadata and discovery. The official TypeScript server 2.6.0 handles both generations using one factory and stateless legacy fallback.

- Use one canonical HTTPS origin without a trailing slash. Validate Host against trusted configuration at ingress. Ignore untrusted forwarded headers and replace the client address with the server-derived value. Bound body sizes, timeouts and registration rates before dispatch. Preserve SSE, Authorization, MCP headers and WWW-Authenticate. Disable caching and redact query strings, cookies, authorization, bodies and redirects in logs.
- Use `identityOptions(pool, origin, secret, false)` from [identity.ts](../identity.ts) for the same login database and session policy. At setup, review and run Better Auth migrations with `oauthOptions(base, origin).options` in the isolated database. Instantiate [remoteManagement](oauth.ts) once with those base settings, the canonical origin, exact configured callback URIs and the registry adapter. Do not mount the provider router directly.
- The Fetch handler returns a Response or null for unrelated same-origin routes. Send it `/mcp`, `/.well-known/oauth-protected-resource/mcp`, the root protected-resource fallback, `/.well-known/oauth-authorization-server/api/auth` and `/api/auth/oauth2/*`. Only authorize, consent, register, token and revoke are routed. The issuer is `https://management.example/api/auth`. The resource is the exact MCP URL. Pass that resource on authorization, exchange and refresh.
- Only public clients with token endpoint authentication method `none` and explicitly configured HTTPS or numeric loopback HTTP callbacks can register. Match the full URI including port. A changing port, a custom scheme, a confidential client or an unlisted callback will require separate compatibility work. Never allow wildcard redirects. Check compatibility privately before enabling a client.
- The management UI owns `/mcp/login` and `/mcp/consent`. Preserve the signed query across normal login. Verify it with the provider's `verifyOAuthQueryParams` before rendering. Show the client, callback, site, authority, duration and account. Keep the page same-origin, unframeable, no-store and no-referrer. Submit same-origin JSON to `/api/auth/oauth2/consent` with `oauth_query` (the signed query without the question mark), `accept` and, on acceptance, the selected `grantId`. Follow only the validated provider result. Restart authorization if the query expires.
- [RemoteTools](network.ts) is the integration contract. Resolve the signed-in creator, selected grant and client ID against authoritative state on consent, token delivery and every request. Enforce creator ownership, expiry, permanent termination on demotion and revocation there, including after re-promotion. List only permitted tools. Call the existing typed dispatcher with the same authority and check again in the write transaction. No grant creation, self-escalation, shell or extra approval is provided by this adapter.
- Missing, invalid or expired credentials and ended grants return 401. A valid credential with a live grant but without the `mcp` scope returns 403 with an `insufficient_scope` challenge. Requesting that scope cannot widen the grant. OAuth scopes `mcp` and `offline_access` control connection and refresh. They confer no site rights. Existing narrow grants retain their bounds. Full Owner and Never expires are choices for the underlying creator-bound grant only. The [Better Auth provider](https://better-auth.com/docs/plugins/oauth-provider/tokens) stores hashed opaque credentials, issues five-minute access tokens and rotates refresh tokens with a 30-day lifetime. The adapter checks the resulting grant before releasing credentials. A refused exchange may consume the code or rotate a refresh token. Restart from the connection URL.

## Offline verification

With the locked workspace installed and Node 24, from the repository root run

```sh
node --test --test-concurrency=1 apps/server/test/mcp/{handler,stdio,network,oauth-client}.test.ts
apps/server/node_modules/.bin/tsc -p apps/server
```

The [network fixture](../../test/mcp/network.test.ts) uses Fetch requests and a disposable in-memory Better Auth database. It covers discovery, authorization challenges, signed consent, PKCE, binding, rotation, revocation, simulated demotion, scoped tools and both protocol generations. It opens no listener and retains no registration. PostgreSQL migration, real role transitions, integrated dispatch, browser redirects, proxy streaming and installed-client behavior still need an independently reviewed private fixture. To back out before integration, leave the handler unmounted and discard the isolated fixture.

The [SDK client exercise](../../test/mcp/oauth-client.ts) uses the official TypeScript client 2.6.0 with a synthetic public client, sign-in and explicit consent. The SDK handles discovery, registration, PKCE, token exchange, both protocol negotiations, list and call, and refresh. The test checks that simulated creator loss invalidates access. Its Fetch implementation sends requests only to the in-memory handler. The callback is parsed directly. A browser, PostgreSQL and a real management server are outside this check.
