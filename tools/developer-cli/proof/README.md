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
