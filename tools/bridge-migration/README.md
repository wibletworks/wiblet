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

## Restore and return

```sh
node tools/bridge-migration/check.mts --rehearse
```

This repeats preflight from scratch. Do not pass a Compose file, old project name, backup or destination. Allow several minutes and enough Docker space for a shared fixture and three new servers. Images are built with local random names, including a test-only form handler mounted separately. The fixture transfers data through private temporary files and local pipes. Keep its inventory output private.

1. Reject a swapped dump and a damaged private archive. Confirm the original pairing and file hashes before provisioning a new destination. Use the original authoring volume read-only for the signed calls. The old authoring server stays stopped.
2. On an empty server per stage, create only its own restricted role with login disabled. Use PostgreSQL’s custom-format dump and restore with database creation and grants. Retain the original database name, stage and UUID. Set a fresh route and login password in the copied Live folder. Each Keeper gets a different new server password. Compare server identities and credential fingerprints without printing the credentials.
3. Let that stage’s Keeper apply its normal restrictions. Compare every fixture table, grants, stage identity, policy number, sequence and receipt. Check the private file bytes and delivery archive before starting Live or Pages. Reject any mismatch.
4. First inject a missing insert grant into Development. Require refusal before starting a site. Remove only that disposable failed target, restart the original servers with their original volumes and compare the signed responses, database records, authoring counters, files and HTTP receipts.
5. Repeat without the fault. Replaying each attempt must return its original receipt, with no change to the rows. A new key must still be refused. Stop the targets before restarting the originals and repeat the rollback checks.

The local Docker run passed both rollbacks. The injected grant mismatch stopped the first restore with only the Development database and Keeper running. The second restore returned all three original receipts from distinct clusters.

A failure other than the planned refusal ends the test and cleans up its generated projects. This is a bounded rehearsal. It has no facility for moving a user’s installation, reopening writes, reconciling divergent data, restoring an independently lost authoring plane or migrating unknown schemas. It does not establish recovery of a deployed secrets feature.
