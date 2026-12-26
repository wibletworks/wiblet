# Find a permitted release command

This opt-in server adapter implements a small part of [private search](../../../../docs/architecture/28-search.md). It helps someone choose a release task for the current workspace and stage. It reads command descriptions only. It never opens a draft, inspects page text, calls the Bridge, approves a copy or switches a release.

## Find and recheck

Use `core_test_release_commands_v1` on Test. The corresponding Production definition is `core_production_release_commands_v1`. No destination, account or credential goes in the request.

1. Send `{"query":"approve","kind":"change"}`. An empty query lists all permitted tasks. The optional kind is `read` or `change`. Matching checks the operation name and description after case folding. Exact names come first.
2. Show the workspace and stage with the results. Keep the returned version in this session only. Send `{"open":"core_test_release_approve_v1","version":"<returned version>"}` to recheck a selection. An open returns only the permitted name, description and kind. Continue separately through the [ordinary release workflow](stage-operations.md) with its own rights and review.
3. A ready empty array means no matches. If unavailable or denied, discard old suggestions. A hidden command and an unknown name give the same open result. Never repeat the search under another identity or stage.

For a saved filter, store only the validated output of `releaseFilter`. Do not store results, versions, receipts or rights. Reapply the filter under the recipient's current session. Treat search terms as private and share them only by explicit choice. This module provides no persistence or query logging.

## Host contract

[The adapter](release-commands.ts) uses a held server transaction. Bind the verified installation, workspace, site, destination and current viewer to one delivery folder. Hold the issuer, release and policy through projection. The host's `current()` must confirm the viewer may discover commands and observe release changes on this destination. It returns null on refusal. On success it supplies the digest of the canonical approved activation and a 64-character lowercase hexadecimal authority epoch. Rotate that epoch on reissue, restore or any change to the viewer's rights. Use the host's authoritative record for the expected activation. Do not derive it from an arbitrary folder submitted by a client.

- For a human, call `adminReleaseCommands(hold, input)` inside the verified admin session. Supply the human viewer and an `allowed` check for each canonical descriptor. Never issue a surrogate agent.
- For an agent, register `releaseCommandOperation(stage, host).module` through [central dispatch](dispatch.ts). Review its own exact inventory pin. A pre-existing scoped key gains nothing. Keep the real agent, creator and client binding. Resolve any Full Owner authority through the current creator policy. The held transaction supplies a [stage host](stage-operations.ts) bound to that same transaction and its existing stage permissions. Use a missing pin or false policy for a denied task. A thrown host lookup means discovery is unavailable.

The current delivery must be marked, have the expected stage ID and have an approved activation after initialization. The adapter checks it again before returning results. The version changes with the viewer, authority epoch, stage policy, activation or permitted descriptors. A private stage can be searched only by a currently authorized viewer. No public search index is created.

## Offline verification

Run `node --test apps/server/test/mcp/{dispatch,stage-operations,release-commands}.test.ts internal/operations/{registration,catalogue}.test.mts` from the root in Bash or Zsh with Node 24. The [fixture](../../test/mcp/release-commands.test.ts) uses a temporary delivery and synthetic authorization hosts with the actual registry and dispatcher. It covers switching stages, republishing the same bytes, losing creator rights during discovery, hidden commands, stale versions, expiry and a failed lookup.

## Installed Test

The [installed release mount](../installed-releases.ts) supplies command discovery only with a paired Test delivery folder. The [admin release history](../../../admin/releases.md) submits a signed-in POST to `/api/release/commands`. The Test agent selector is `/api/agent/test/release/commands`. The ordinary installed dispatcher and the issued connection share [one adapter](installed-release-commands.ts). There is no Production selector. A scoped draft credential gains no installed authority.

The Test stage host must support the command descriptor as its own reviewed read. The adapter requests discovery only. It reuses the existing issuer and stage host for each permitted command and intersects those permissions with the creator's current release roles. A missing command pin hides the search tool. A missing action pin omits just that task. Approval or publication of a specific copy still requires its own checks.

The release gateway holds the destination and checks the current release, recorded generation, candidate, digest, approval receipt and stage terms. It applies the ordinary private-stage field check. A mismatch suppresses discovery without reconciling, switching or writing a candidate. The request-local index contains only visible command descriptions. The version also binds the Test installation epoch, current policy and role rows, and for an agent the live owner and credential generations. Rotate the installation epoch after restore. A role row's transaction stamp alone cannot distinguish a restored database.

Run `node --test apps/server/test/mcp/installed-release-commands.test.ts` for the installed selector, raw MCP handler, admin projection and a real temporary delivery with a simulated database and permission host. The [integration checks](../../test/mcp/installed-release-commands.test.ts) do not start a listener. Live SQL, restore, network and browser checks remain outstanding. No credential issuance changes are included.
