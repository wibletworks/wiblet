# Resume G1A · editing and recovery

**Paused, not accepted.** Resume only on assignment. Start from updated `main` after the checkpoint merges. Before merge only, use `build/g1-connected`. Do not start from an old worktree. The code tested below is `3bcb8d3` (base `bbdbd17`). The editor and MCP tips `ba90782` and `d649b7e` are preserved for history. Their changes are already integrated; do not merge or replay those branches.

## Take over without losing work

```sh
git clone --branch main https://github.com/wibletworks/wiblet.git wiblet
cd wiblet
git status -sb
git rev-parse HEAD
git merge-base --is-ancestor 3bcb8d3 HEAD
git diff --stat 3bcb8d3..HEAD
```

In an existing clone, check status and fetch before comparing. Stop on unexpected changes, a different history or another writer. Read [repository rules](../AGENTS.md), [commit and review rules](../CONTRIBUTING.md), [specification](specification.md), [decisions](decisions/direction.md) and [gate criteria](roadmap.md). The specification is the target, not an inventory. The local prototype is not an installer or an approved release.

Use a visible T3 Code thread per assignment. Branch from the verified integration tip in a separate worktree. Agree the interface and one writer per file before parallel work. Keep shared manifests and integration with one driver. Run database and browser suites serially. Use synthetic data only. Keep generated logins, state, tokens, screenshots and sensitive test output out of Git. Stop on data loss, silent overwrite, permission mismatch or leakage; preserve a redacted reproduction before proceeding.

## Resolved: the blocked switch

**Cause: the check, not the switch.** `d79e4c7` made the warning say a sent but unanswered change **may not be saved**, which is right, and updated the stand-in checks but not the journey, which still waited for **isn’t saved**. Reproduced with Node 24 and Chromium on 24/12/2026: the switch was held, and only the words differed. [The journey](../apps/server/browser/journey.check.ts) now expects the exact warning and that it never claims **isn’t saved**. No selector was loosened and no time limit changed. It also covers staying, leaving, the restart and a single stored edit.

## Run the journeys

Use Node 24, pnpm 12.30.1, Docker Compose and the preloaded image pinned in [compose.yaml](../apps/server/compose.yaml). Follow [server setup and recovery](../apps/server/README.md) for a disposable checkout. Use Linux for the full integration suite. Set `WIBLET_PLAYWRIGHT` to the absolute folder containing `node_modules/playwright` with Chromium installed, not the module directory itself.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm typecheck
node --test --test-name-pattern='create two exhibitions' apps/server/browser/journey.check.ts
node --test --test-name-pattern='signing out leaves nothing' apps/server/browser/journey.check.ts
pnpm test:journey
```

Run each separately. The previous **outer** 220-second limit cancelled the suite after two passes and one failure. Give the full run room for all four individual timeouts. The sign-out case passes: after a refused artist choice, the next person using the same tab receives no prior content or queued write. It had hung because the check itself left one answer unread, not because of the Workbench. Check service shutdown after an interruption. Do not wipe a volume or regenerate local credentials to hide a failure.

## Checkpoint evidence and remaining work

| Check on the combined source | Result |
| --- | --- |
| `pnpm typecheck` | Passed for the server project |
| `pnpm --filter @wiblet-internal/admin test` | 191 passed |
| `pnpm --filter @wiblet-internal/admin exec node --import tsx --test browser/connected.check.ts` | 58 passed with a stand-in server |
| `node --test --test-concurrency=1 apps/server/test/mcp/*.test.ts` | 20 passed |
| `pnpm test:journey` | Artist withdrawal and competing covers passed. The outage and sign-out journeys pass since their corrections |

Before claiming G1A, rerun `pnpm test` for [persistence](../internal/persistence/README.md) and `pnpm test:server` for HTTP and PostgreSQL. Those suites were not rerun in this checkpoint. Track these outcomes against the [roadmap](roadmap.md), recording what is actually demonstrated:

1. **Connected editor:** two independent entries, mobile preview, contextual crop, stable opening/closing field mapping after reorder, keyboard conflict resolution and shared description convergence. Whole-field conflicts do not establish collaborative text editing.
2. **Authority:** compare the same allowed and denied edits through admin, HTTP and [MCP](../apps/server/src/mcp/README.md). Check stale, expired, restricted and cross-target cases, revocation, audit and durable retries. Human sessions and delegated agent tokens are distinct; enforce grants at the server.
3. **Clean setup and human evidence:** prove offline empty ownership claim, explicit import, broken-import diagnosis and fixture-to-build steps. A seeded fixture is not a bare installation. Retain the unfamiliar editor and accessibility checks and outstanding [G0 evidence](decisions/README.md).
4. **G1B remains separate:** isolated synthetic review, exact approved candidate delivery, independent serving and recovery. Never substitute the latest draft. No production publication or licence grant.

Commit each checked outcome with its tests and owning guide. Include `Docs:` per changed guide and `Checks:` with results. Run `git diff --cached --check` before committing, `python3 tools/check_docs.py HEAD^` afterwards and the same check against the agreed base before handover. Record branch, base, head, guide paths, failures and next action. Require independent review of the exact revision and passing checks before integration through a PR. Preserve history; no direct push to main, squash or automatic deployment.
