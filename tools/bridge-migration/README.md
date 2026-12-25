# Rehearse leaving the shared Bridge

**Disposable Docker fixtures only.** This tool takes no installation, project, credentials, volume or site as input. It never enables migration in Wiblet. The current setup still refuses the old shared volumes. Keep the old installation and its software intact.

From the repository root with Git history including `8aad161`, Node 24, the locked workspace dependencies, a POSIX host with tar and a local Docker Compose context on a Unix socket:

```sh
node tools/bridge-migration/check.mts --preflight
apps/server/node_modules/.bin/tsc -p tools/bridge-migration
```

The first command builds and runs the old revision in a random project. The only form is the read-only test act from that revision. It activates a synthetic release on each stage, submits three forms with the same attempt key and different messages, and requires three distinct receipts. It signs a closed policy, checks that new submissions fail and existing receipts replay, then stops the writers. No target server starts in this mode. It removes its own installation and temporary backups at the end.

The inventory reports context, project, source revision, a digest of the rendered Compose model, image tags and IDs, mount sources, destinations and access. Keep it private. Each database has to match its stage, login, pairing keys, epoch and policy in the authoring database. The check records row digests, grants, receipt IDs and a test sequence. It reads each logical archive back, checks the PostgreSQL archive listing and checksums the private and delivery archives. The preflight passed locally. An archive listing alone cannot prove a restore.

**Limits.** The closed fixture schema has three original tables, a test act and a test sequence. The old revision has no sealed-secret store. An opaque private file tests byte preservation only. No real secrets, customer data, remote hosts or production traffic belong in this exercise. It neither backs up the whole authoring installation nor grants permission to migrate one.

**Before any future real move**, require explicit operator confirmation of the exact installation, downtime, independently verified backup, rollback boundary and destination inventory. Follow the [inventory guide](../../docs/setup.md#inventory-before-a-backup-or-upgrade). Freeze deployments, jobs and incoming writes, account for every writer and wait for active transactions. Keep original volumes and images offline and intact. Never copy shared PostgreSQL data files or its server password to the stages. Do not reopen writes until every comparison and the restore rehearsal passes. Once new writes begin, rollback needs reconciliation. Stop on any ambiguity.
