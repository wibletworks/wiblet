# Rehearse leaving the shared Bridge

**Disposable Docker fixtures only.** This tool takes no installation, project, credentials, volume or site as input. It never enables migration in Wiblet. The current setup still refuses the old shared volumes. Keep the old installation and its software intact.

From the repository root with Git history including `8aad161` and `82d39190`, Node 24, the locked workspace dependencies, a POSIX host with tar and a local Docker Compose context on a Unix socket:

```sh
node --test tools/bridge-migration/*.test.mjs
node tools/bridge-migration/check.mts --preflight
apps/server/node_modules/.bin/tsc -p tools/bridge-migration
```

The tests exercise synthetic Docker listings, startup checks, log ownership and tracked file modes under a restrictive file mask. The preflight command builds and runs the old revision in a random project. The only form is the read-only test act from that revision. It activates a synthetic release on each stage, submits three forms with the same attempt key and different messages, and requires three distinct receipts. It signs a closed policy, checks that new submissions fail and existing receipts replay, then stops the writers. No target server starts in this mode. It removes its own installation and temporary backups at the end.

## What the rehearsal can touch

Both project trees come from Git archives. The shared runtime uses `8aad161`. The stage runtime and the two mounted helpers use `82d39190`. This tests those exact revisions even when the working tree has newer code. Keep both commits reachable in CI. The harness itself and the local Docker daemon must be trusted. Use a local context without a Docker host override and the daemon’s default builder.

The rehearsal extracts only tracked files with Git’s archive mask set to `0022` for that command and `tar -xpf` to retain their modes. This keeps scripts executable and source readable by the container user even under a caller mask of `0077`. Private scratch roots use `0700` and backups use `0600`. No system or user defaults change.

After resolving the context once, every Docker operation uses the canonical Unix socket. Before building, the harness renders both Compose models in a private directory and checks project names, local volumes, bridge networks, image names, loopback ports and read-only archive binds. It refuses existing names, Compose project labels or image tags. It checks each frozen model again after rendering and checks its bytes before reuse. The helpers only mount from the target archive. The original authoring volume is identified through the source inventory and mounted read-only for target pairing checks.

On an unexpected rehearsal failure the tool attempts to save the last 200 log lines per remaining fixture container before cleanup. It checks each container’s ID, name, project, service, tag and image ID first. Already removed containers cannot supply logs. Treat the reported temporary directory as private. Its files use `0600` and may contain sensitive fixture details. Inspect them locally and remove them after diagnosis. The tool leaves raw service logs out of terminal output.

Cleanup uses the reserved projects and matching Compose labels, names and drivers. It removes only the fixture tags with the recorded image IDs. If cleanup fails, keep the reported scratch path private. It can contain backups, generated credentials and rendered models. Check the inventory before attempting recovery. The checks guard against accidental reuse. They assume nobody else changes the reserved resources, socket or private exports during the run.

The inventory reports context, project, source revision, a digest of the rendered Compose model, image tags and IDs, mount sources, destinations and access. Keep it private. Each database has to match its stage, login, pairing keys, epoch and policy in the authoring database. The check records row digests, direct Live table grants, selected role privileges, receipt IDs and a test sequence. It reads each logical archive back, checks the PostgreSQL archive listing and checksums the private and delivery archives. The preflight passed locally. An archive listing alone cannot prove a restore.

**Limits.** The closed fixture schema has three original tables, a test act and a test sequence. The comparisons do not establish all effective permissions, including PUBLIC grants, schema, database and sequence permissions, role settings or unknown objects. The old revision has no sealed-secret store. An opaque private file tests byte preservation only. No real secrets, customer data, remote hosts or production traffic belong in this exercise. It neither backs up the whole authoring installation nor grants permission to migrate one.

**Before any future real move**, require explicit operator confirmation of the exact installation, downtime, independently verified backup, rollback boundary and destination inventory. Follow the [inventory guide](../../docs/setup.md#inventory-before-a-backup-or-upgrade). Freeze deployments, jobs and incoming writes, account for every writer and wait for active transactions. Keep original volumes and images offline and intact. Never copy shared PostgreSQL data files or its server password to the stages. Do not reopen writes until every comparison and the restore rehearsal passes. Once new writes begin, rollback needs reconciliation. Stop on any ambiguity.

## Restore and return

```sh
node tools/bridge-migration/check.mts --rehearse
```

This repeats preflight from scratch. Do not pass a Compose file, old project name, backup or destination. Allow several minutes and enough Docker space for a shared fixture and three new servers. Images are built with local random names, including a test-only form handler mounted separately. The fixture transfers data through private temporary files and local pipes. Keep its inventory output private.

1. Reject a swapped dump and a damaged private archive. Confirm the original pairing and file hashes before provisioning a new destination. Use the original authoring volume read-only for the signed calls. The old authoring server stays stopped.
2. Wait for the final PostgreSQL server on each stage and on rollback. The temporary initialization server can answer SQL on a socket that soon disappears. Require PostgreSQL as PID 1 and a successful `pg_isready` check, then run `SELECT 1`. On an empty server per stage, create only its own restricted role with login disabled. Use PostgreSQL’s custom-format dump and restore with database creation and grants. Retain the original database name, stage and UUID. Set a fresh route and login password in the copied Live folder. Each Keeper gets a different new server password. Compare server identities and credential fingerprints without printing the credentials.
3. Let that stage’s Keeper apply its normal restrictions. Compare every fixture table, direct Live table grants, stage identity, policy number, sequence and receipt. Check the private file bytes and delivery archive before starting Live or Pages. Reject any mismatch.
4. First inject a missing insert grant into Development. Require refusal before starting a site. Remove only that disposable failed target, restart the original servers with their original volumes, verify running image IDs against the initial build and compare the signed responses, database records, authoring counters, files and HTTP receipts.
5. Repeat without the fault. Replaying each attempt must return its original receipt, with no change to the rows. A new key must still be refused. Stop the targets before restarting the originals and repeat the rollback checks.

The original Docker run against the standalone stage revision `7336a3d` passed both rollbacks. An independent repeat exposed a race when the temporary PostgreSQL server shut down during Production initialization. With the final server check in place, the full rehearsal from `8aad161` to `82d39190` passed locally under `umask 077`, including both rollbacks and fixture cleanup. The integrated target includes a separate Media volume. This rehearsal does not verify Media migration. The injected grant mismatch stopped the first restore with only the Development database and Keeper running. The second restore returned all three original receipts from distinct clusters.

A failure other than the planned refusal ends the test and cleans up its generated projects. This is a bounded rehearsal. It has no facility for moving a user’s installation, reopening writes, reconciling divergent data, restoring an independently lost authoring plane or migrating unknown schemas. It does not establish recovery of a deployed secrets feature.
