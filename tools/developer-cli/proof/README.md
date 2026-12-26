# Selected Test health through an installed CLI

This private proof exercises the [installed OAuth client](../README.md#installed-oauth-proof) against the server's existing grant picker and diagnostics. The packaged guide changed after ea0cf868, so the archive digest changed. Both standalone executables are unchanged. The archive digest is in [archive.sha256](archive.sha256).

## Reproduce without starting services

Use an Apple Silicon Mac with Node 24, npm 11.19.1, cached pnpm workspace dependencies and the supervisor's read-only browser inventory. From this CLI checkout choose a new private worktree path. The commands below use a sibling named cli-health-check. Only the disposable checkout receives server files.

```sh
root=../cli-health-check
git worktree add --detach "$root" 615c534f9fe8879c99316d63b9d7ae5f26a09976
git -C "$root" restore --staged --worktree --source=90aa71b0db5d6ca61127ca29debb89e07a42f394 -- \
  apps/server/src/mcp/oauth.ts apps/server/src/mcp/owner-browser.ts \
  apps/server/browser/mcp-owner.ts apps/server/browser/mcp-consent.ts apps/server/browser/mcp-rehearsal.ts
git -C "$root" restore --staged --worktree --source=78b30123da5467043baf126d25e556a362b3d44f -- \
  apps/server/test/release-test-browser-network.ts apps/server/test/release-test-browser.ts
(cd "$root" && pnpm install --offline --frozen-lockfile --ignore-scripts)
sh tools/developer-cli/proof/run.sh "$root" --health
```

The runner verifies all three signatures and requires staged server tree `fd14afb5ddefd796b6e8775a7bdbf73e844069d6` with no additional changes. The ordinary proof without the flag requires a clean supported server revision. The extended proof packs twice, checks the sealed digest, installs with scripts disabled and runs the same negative controls. It also checks the browser inventory and compiles the OS policy on `true`. It then runs the [health exercise](health.mjs) in a network-denied Node process.

The exercise uses Better Auth in memory, the real owner screen and enrolment reader, MCP SDK and dispatcher, diagnostic operations, stage discovery and health projection. Storage, the signed-in browser, MFA admission and the probe are synthetic. One existing grant is selectable. Another creator's grant is hidden. The scripted selection reads the available radio button. No new grant is issued and no token is passed as an argument.

- With the current grant and health.read, the only listed operation is core_diagnostics_health_v1. The result is healthy for Test management with a five-second lifetime.
- Removing health.read before discovery returns denied. Removing it after discovery returns unavailable because the network handler conceals unlisted tools. Neither reaches the operation.
- Losing ownership after discovery or changing the creator during consent prevents success. Only the positive case enters the operation hold.

## Supervised network work still pending

[supervised.mjs](supervised.mjs) exposes a single Test doctor exercise for a separately approved supervisor. The proof runner never invokes it. The supervisor owns the assigned canonical HTTPS IPv4 loopback origin, disposable mode-0700 scratch directory, fresh synthetic owner, authenticator, selected grant and child cleanup. Supply independent, bounded, certificate-pinned transports without proxy or automatic redirects. Keep the synthetic sign-in cookie only in the browser transport. Bind both transports to that exact allocation and abort immediately on lease loss. The recheck callback must verify ownership and deadlines before each request and launch.

The verified shell wrapper gives Chromium no direct network permission. The owner flow from e3b5a416 handles sign-in, review and callback interception. The relay fulfills approved browser requests via the supervisor. It rejects other origins, methods, grants and external redirects. The reserved callback never goes to DNS. The browser inventory and sandbox executable pins come from the shared release test. A route interceptor alone cannot establish OS isolation.

Before any positive live claim, the supervisor must verify kernel denial against a separate owned listener, including descendants, and observe the selected-grant and cancel paths on the actual browser. Stop on a timeout, connection refusal, missing confinement, unexpected listener or leftover process. Do not substitute a different browser, weaken TLS or start a service from this proof. Real browser consent, network transport, database authority, MFA and cleanup remain unverified.

## Durable issuer guard

For the offline guard check, use a clean signed checkout of `73c2f5a6cbd27ab434fb07a92958a442071988d7` or the registration follow-up `71deb77e087776d31366f3004ad2ae091acad302` with its frozen offline dependencies. Run from the CLI checkout.

```sh
sh tools/developer-cli/proof/run.sh /path/to/disposable-issuer-checkout --issuer-check
```

This runs the default narrow proof and [guard checks](issuer-check.mjs) with the installed package. The guard checks verify the browser inventory and reject missing evidence, stale health, different identities, extra calls, disclosure of raw browser errors and entry without an allocation. They open no listener and launch no browser. Use the separate `--health` projection above for positive in-memory health. The issuer checkout alone lacks that diagnostic mount.

[durableDoctor](issuer.mjs) is an import-only handoff for the central assembler. It uses the owner's target and allocation checks, private wire, fresh contexts and existing grant picker. No second server, issuer or browser launcher is created. Keep the earlier deny-network relay separate. Neither path can retry through the other.

An independently approved run must have a fresh disposable client and grant, ordinary MFA admission and a registered Test health operation. Keep this isolated from the SDK renewal exercise because its grant is withdrawn and its stored token counts differ. Inside the owner's private wire, after binding the ordinary dispatcher, pass the held supervisor, wire, expected picker fields, invited creator ID, enrolled agent ID and two supervisor callbacks. The observer must read fresh issuer and operation records for that allocation. It must establish the exact identities, active owner and MFA, client, site, stage and independent Test and production evidence. Require zero consent, access and refresh records before and after cancellation. After acceptance require one consent, one access token, no refresh token, one Test health call and no operation writes. Never derive these counts from CLI output. Abort if durable audit evidence is unavailable.

The marker callback must accept only the reviewed sequence for this exercise. Each attempt begins with `browser.fresh` then `browser.ready`. The first ends with `cli.cancelled` and the second with `cli.health`. A `browser.fresh.failed` marker means setup failed somewhere inside the owner's fresh-context call. It cannot distinguish launch from verification, version, context, routing or page creation. Follow the Test owner's split setup diagnostics at f190b283 and ordered checks at 999099e1 before scheduling a run. Never log raw exceptions or treat a preceding OS denial as browser success. Keep the OS policy, exact port, certificate pin, denial control, inventory, outer monitor and cleanup requirements intact.

The issuer owner still needs to wire the guard into an approved disposable supervisor, supply the durable observer and register the markers. No live result is claimed.
