# First draft storage check

This is an internal, synthetic database test, not a server or an installation. From the repository root use Node 24 (tested 24.24.0, native TypeScript stripping, not a typecheck), pnpm 12.30.1 and Docker Compose with `up --wait` (tested v5.8.1 on Linux x86-64). No application dependencies. Prepare the pinned PostgreSQL image in compose.test.yaml and the pnpm cache first. An empty cache needs an approved connected preparation step (`pnpm install --frozen-lockfile --ignore-scripts`); the test never pulls an image.

```sh
pnpm install --offline --frozen-lockfile --ignore-scripts
pnpm test
```

With the image loaded, `node --test internal/persistence/draft.test.ts` also works without pnpm. Run once at a time per checkout on a local, trusted Docker engine. The test uses a checkout-specific Compose project, a new schema per run and a retained test volume. It restarts and stops its own PostgreSQL service. No TCP listener, network or host port. Local trust inside this test container is for synthetic data only. Never use this configuration for an installation. If interrupted, check `docker compose ls`, match the project to this checkout and stop it with `docker compose -p <project> -f compose.test.yaml stop`. Keep the volume for diagnosis. If the image is missing, load the exact digest before retrying.

## Storage contract

At READ COMMITTED, lock one existing draft before looking up an attempt. A complete JSON object is the next draft value, not a patch. Each successful edit is also its receipt. Retry with the same draft, authenticated actor, operation ID, base revision and JSON value. Return the original revision even after later edits. Reject changed intent (`mismatch`), out-of-date new writes (`stale`), absent drafts (`missing`) and invalid input (`invalid`). Re-read and reconcile stale work rather than retrying over a newer value. Only acknowledge after transaction commit.

The test discards a reply, verifies a different PostgreSQL start time, retries, then checks the stored rows and actor/draft isolation. Normal restart is not a power-loss test. The test harness uses fixed SQL fixtures only. No public SQL access: integration still needs bound parameters, stable site-scoped draft IDs, current permissions, schema validation, migrations and concurrent writer tests. Do not prune receipt rows.
