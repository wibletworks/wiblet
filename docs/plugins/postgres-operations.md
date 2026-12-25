# Check declared operations on PostgreSQL

**Disconnected work for maintainers.** The [adapter](../../apps/bridge/src/plugin-operations.ts) issues PostgreSQL statements through the Bridge's existing pg dependency. No route calls it. A site owner cannot enable it. Keep grants and visitor intake off. Never install the [companion tables](../../apps/bridge/src/plugin-operations.sql) on a running stage.

## Checks

From the repository root with Node 24 and workspace dependencies installed, run

```sh
apps/server/node_modules/.bin/tsc -p apps/bridge
node --test apps/bridge/test/plugin-operations.test.ts
```

Type checking and the six [driver tests](../../apps/bridge/test/plugin-operations.test.ts) passed with Node 24.22.1. They check role selection, bound values, opaque references above the safe integer range, projection and answer restrictions, conditional changes, stale or revoked decisions, receipt replay and an uncertain commit. A test double cannot verify SQL syntax, lock behaviour, permissions or persistence.

## Disposable PostgreSQL guard

The [test-only guard](../../apps/bridge/test/plugin-operations-docker.ts) follows the recovery rehearsal at `1882ad6b` with separate resource labels. Use the reviewed Apple Silicon OrbStack installation only. The guard checks the canonical user-owned socket, OrbStack listener, CLI, daemon and architecture. It pins the socket inode and uses an explicit local host, empty CLI configuration and restricted environment. Docker and Compose overrides, proxy settings and SSH sessions stop the exercise.

The local PostgreSQL 17.11 image must match `linux/arm64`, ID `sha256:a470461db3d4079fb4cb545328a6ef7c7d1ffc33e6981f5d3e2cfda1634d297e` and repository digest `postgres@sha256:2d2b8998d31037bf721cfdf764d76ba74171b4fab3431b7f72c27c56ddbdf9e3`. The fixture never pulls or starts an image by tag. A changed installation or image needs separate review.

The [three simulated guard tests](../../apps/bridge/test/plugin-operations-docker.test.ts) and read-only preflight passed locally. Neither command creates resources.

```sh
node --test apps/bridge/test/plugin-operations-docker.test.ts
node --input-type=module -e "import {localDocker, preflight} from './apps/bridge/test/plugin-operations-docker.ts'; preflight(localDocker())"
```

**Independent PostgreSQL 17.11 result at `176e747b75f774004d049199b93fb4f963eec395` · 1 of 1 passed.** Concurrent identical submissions produced one row and one receipt. Changed bytes were refused. Two changes at the same version had one winner. Authorised note editing, filtered export, deletion and replay after deletion passed. Four successful attempts remained. Revocation and a changed generation each blocked access.

Only the driver double simulated a lost commit reply. The PostgreSQL run did not cover restart, a public Bridge receipt, notification, recovery or activation. After independent guard review with a free database test slot, run

```sh
node --test apps/bridge/test/plugin-operations.check.ts
```

The [disposable check](../../apps/bridge/test/plugin-operations.check.ts) creates a dedicated labelled bridge network and one labelled container with a random password, tmpfs data and one ephemeral IPv4 loopback port. It verifies resource identities before use. It uses the [documented Forms example](../architecture/02a-plugin-system.md#a-package), a fixture of Keeper's declared columns and roles, and invented grants. Expect a missing grant to refuse, two simultaneous submissions to return one receipt, only one concurrent change at the same version to succeed, a filtered export, a replay after deletion and refusals after revocation and a generation change.

Cleanup checks the full IDs, names, labels, image, tmpfs, port and network membership before stopping and removing the exact container and its empty network. On interruption or ownership drift leave uncertain resources alone. Review the original full IDs together with `plugin-ops-<uuid>`, `plugin-ops-<uuid>-net` and the matching `org.wiblet.plugin-ops=<uuid>` label. Never remove resources by prefix or prune the host. Keep execution closed on failure.

## Supply trusted inputs

Call `postgresOperations(destination, key, packages, forms)` in the host. Start from the [storage inputs](operations.md#wire-the-fixture). Use the physical database UUID, stage `dev`, `test` or `production`, and the prepared layout digest in `layout`. This adapter expects the database name `wiblet_<stage>`. Use a separate stable stage comparison key. Never provide a provider credential. A new key, database, package or form set needs a reviewed migration before reuse. The fixture has no migration path.

The returned `binding` identifies the storage inputs. The `authority` helper identifies one approved scope for a generation and candidate. It covers the operation and visitor form digest or the person's identity, rights, table, rows, columns, view, answer permissions and exact ordered projection. Both helpers are private. Calculating a value cannot grant access. The fixture separately provisions the approved values in `plugin_ops.current_release` and `plugin_ops.grants`, which default to disabled. No policy writer ships here.

Use `invoke(pool, review, request)` with a dedicated host pool and the [compact request](operations.md#a-project-dashboard). Only the request comes from outside the host. The trusted async review callback receives the checked-out client twice, inside one transaction. It must independently verify the prepared layout, authenticated principal, session, exact publication and operation, grants and attempt issue time. It returns a fresh `OperationDecision` each time. For a page, supply `projection` as the ordered approved columns. Even a different subset fails. For mutations preserve the original key, issue time and bytes. The test supplies invented decisions. A signed preparedness check that reports off never qualifies.

The transaction locks the package's current release for update and the matching grant, Bridge identity and prepared record for share. It repeats the checks before committing. Release changes and revocations must update those same locked rows. This orders racing calls per package. An external authority needs a coordinated cutover before it can rely on those locks. The callback alone cannot prevent an external revocation race.

## What changes

The [shared planner](operations.md#plan-a-database-call) checks each declaration and input first. The adapter derives Keeper's namespace and switches locally to its read or write role for package queries. It checks the selected role's attributes and membership. Only checked identifiers enter SQL and values use parameters. A failed switch aborts the transaction. There is no fallback to broader table access.

- The host maps opaque UUIDs to exact bigint row numbers in `plugin_ops.records`. It stores the original form digest, operation, initial state, time and keyed match there. The declared table holds the answers. A similar independent submission gets a separate row and a possible link. Hidden references become null.
- Reads restrict physical IDs before state filtering and paging. An explicit form digest, column and question grant filters extra answers before returning the page. Up to 10,000 mapped rows per table, 50 returned rows and 256 KiB of reply JSON. Reduce the page size on overflow. The host can still read unprojected answers internally.
- Updates and deletes compare the row number and version in SQL. An update increments the version. A failed comparison rolls back the whole transaction, including the attempted receipt. Deletion removes the mapping and leaves the comparison for replay.
- The attempt table has a unique package and keyed attempt pair and a unique UUID receipt. On success the adapter returns `added` or `changed` and that receipt. An exact authorised retry returns the original result. The 10,000-attempt limit and 90-day key window follow the [fixture rules](operations.md#interpret-the-result). An uncertain commit returns `unknown` and discards the connection. Reconcile with identical bytes and the original key under fresh authority. A refusal cannot settle an earlier uncertain result.

## Gates before use

Keeper's layout at `dd7fd2a3` gives the scoped roles no login or members. Live cannot assume them. Only the disposable check uses its own cluster administrator to exercise role selection. Never give that account to Live or grant membership to force the check through. A reviewed execution boundary and companion table privileges are still required.

The storage receipt does not acknowledge a visitor submission. Before activation reconcile it with the Bridge's existing attempt transaction, journal and eligible jobs. Recovery at `b28fb646` covers policy and attempts only. It still needs declared table data, identity sequences, companion records, key continuity, grants and their revocation history. Neither publication rollback nor an empty replacement database can substitute for recovery. No retention worker, provider dispatch or real user data belongs in this exercise.


One row-version question remains open. Deleting a referenced row can clear a derived similarity link on another row through `ON DELETE SET NULL` without incrementing that other row's version. Do not rely on its version alone to detect link changes. Review the required refresh and concurrency behaviour before activation.
