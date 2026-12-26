# Release and Bridge operations for an installed Test site

This is an optional adapter for the [shared dispatcher](dispatch.ts). It supplies no listener, credentials or blanket grant. An installation without a stage host lists none of these tools. The [fixed selectors](stage-paths.ts) cover Test only.

## Review and switch a copy

Every input names `destinationId: "test"`. Use `core_test_release_destinations_v1` for current rights and `core_test_release_history_v1` for release history. Compare shows the serving generation and exact draft differences. Freeze submits an operation ID, that generation, the chosen changes and a note. It returns a candidate ID. Waiting lists copies still under review.

Inspect that ID with `core_test_release_candidate_v1`. Use `core_test_release_page_v1` with the same ID, a path and `before` or `after` for inert page HTML. Treat page contents as untrusted data. No visit cookie, bearer URL or copy ticket is issued. Served page reads the current stored page.

Approve and activate are separate requests. Each takes its own operation ID and the exact candidate ID, digest, generation, destination and policy version the reviewer saw. Respect the inner gateway outcome even when dispatch succeeded. Restore prepares a rollback candidate for all content or design only. It requires its own review and activation. For uncertain effects inspect candidate activation and history before any retry. Keep the original operation ID. The ordinary operation lookup can spend an unused ID and ranges across destinations, so this adapter does not expose it as polling.

## Bridge operators

Health uses the operator’s [standing](../bridge.ts) check. It can complete pairing, so discovery never calls it and the operation is marked as an effect. Only the stage, state and policy number are returned. After restoring an older admin database, review people and open forms before explicitly requesting recovery. Recovery calls `goOnFrom` and returns the state from before the attempt. Check health again. Never infer recovery from the initial answer. The operator lease must authorize pairing and any key changes. Site ownership alone supplies no operator permission.

## Mount contract

1. In [installed routes](installed-routes.ts) pass the optional `InstalledOperations.stageOperations` from trusted server configuration. Its `holdFor(value, inventory)` returns a [StageHost](stage-operations.ts) bound to the current issuer transaction. It supplies the exact principal, reviewed descriptor pins, expiry, restrictions, resource and destination with a matching core revision. Never create rights from discovery. Revalidate stage, fields, operator and creator under locks through each effect and disclosure. A database rollback cannot undo a file switch or Bridge effect.
2. Give the human and agent gateways the same server-owned Test publishing configuration. The separate authority patch enables `testOwnerReleases: true` there only. `releaseService` binds one destination and keeps the actual agent as actor. The [release gateway](../releases/gateway.ts) resolves the current Full Owner chain for stage rights while retaining actor field checks, authorship, approval and operation records. Historical contributors include the root human even after a key ends. Other stages and granular grants receive no new rights. Never change the SQL exclusion or impersonate a person.
3. For authorized operators only, provide `bridgeService` with the approved installation, fixed stage socket and pool. Omit Bridge when no operator lease is available. No production selector is mounted. A separate Production registration requires its own issuer, host, rights and explicit destination.
4. Compose the returned modules beside the existing tools. The optional mount patch adds the installed selectors and module hook. The unified dispatcher can forward existing installed calls unchanged. No default launcher supplies a stage lease.

The [adapter tests](../../test/mcp/stage-operations.test.ts) use the real dispatcher and [human HTTP decoder](../releases/http.ts) with synthetic services. The [mount test](../../test/mcp/installed-stage.test.ts) uses a scripted issuer and requires the matching installed manual seal. The [policy tests](../../test/mcp-stage-contributors.test.ts) use scripted lineage. None prove a database transaction, real independent approval, live Bridge, HTTPS connection or publication.

### Private installed runtime

Supply `releases` to [installedTestRuntime](../installed-test.ts) only under a current, independently reviewed Test lease. The [mount](../installed-releases.ts) matches installation, site, database and pairing epoch. It refuses a second publishing configuration. One Test publishing object with owner-chain checks serves the human gateway and the local and HTTPS agent dispatchers. Each agent operation uses its held issuer transaction. A refused gateway sub-operation rolls back to its own savepoint. The trusted authority supplies stored descriptor rights and any separate operator service. With no authority the launcher leaves this mount off. This does not enable Production.
