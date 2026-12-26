# Find a permitted release command

This opt-in server adapter implements a small part of [private search](../../../../docs/architecture/28-search.md). It helps someone choose a release task for the current workspace and stage. It reads command descriptions only. It never opens a draft, inspects page text, calls the Bridge, approves a copy or switches a release.

## Find and recheck

Use `core_test_release_commands_v1` on Test. The corresponding Production definition is `core_production_release_commands_v1`. No destination, account or credential goes in the request.

1. Send `{"query":"approve","kind":"change"}`. An empty query lists all permitted tasks. The optional kind is `read` or `change`. Matching ignores case. Every word must occur in the operation name or its description, in any order, so “copy approve” finds the task that approves a copy. An exact name comes first, then names holding every word, then the rest.
2. Show the workspace and stage with the results. Keep the returned version in this session only. Send `{"open":"core_test_release_approve_v1","version":"<returned version>"}` to recheck a selection. An open returns only the permitted name, description and kind. Continue separately through the [ordinary release workflow](stage-operations.md) with its own rights and review.
3. A ready empty array means no matches. Until a first approved release is live, the answer is unavailable. If unavailable or denied, discard old suggestions. A hidden command and an unknown name give the same open result. Never repeat the search under another identity or stage.

For a saved filter, store only the validated output of `releaseFilter`. Do not store results, versions, receipts or rights. Reapply the filter under the recipient's current session. Treat search terms as private and share them only by explicit choice. This module provides no persistence or query logging.

## Host contract

[The adapter](release-commands.ts) uses a held server transaction. Bind the verified installation, workspace, site, destination and current viewer to one delivery folder. Hold the issuer, release and policy through projection. The host's `current()` must confirm the viewer may discover commands and observe release changes on this destination. It returns null on refusal. On success it supplies the digest of the canonical approved activation and a 64-character lowercase hexadecimal authority epoch. Rotate that epoch on reissue, restore or any change to the viewer's rights. Use the host's authoritative record for the expected activation. Do not derive it from an arbitrary folder submitted by a client.

- For a human, call `adminReleaseCommands(hold, input)` inside the verified admin session. Supply the human viewer and an `allowed` check for each canonical descriptor. Never issue a surrogate agent.
- For an agent, register `releaseCommandOperation(stage, host).module` through [central dispatch](dispatch.ts). Review its own exact inventory pin. A pre-existing scoped key gains nothing. Keep the real agent, creator and client binding. Resolve any Full Owner authority through the current creator policy. The held transaction supplies a [stage host](stage-operations.ts) bound to that same transaction and its existing stage permissions. Use a missing pin or false policy for a denied task. A thrown host lookup means discovery is unavailable.

The current delivery must be marked, have the expected stage ID and have an approved activation after initialization. The adapter checks it again before returning results. The version changes with the viewer, authority epoch, stage policy, activation or permitted descriptors. A private stage can be searched only by a currently authorized viewer. No public search index is created.

## The panel for people

[The panel](../../../admin/connected/release-commands.tsx) sits last on the [Test release screen](../../../admin/releases.md#find-a-test-release-task), and only when the server says it answers the search.

It takes a signed-in connection’s `request` and sends only a query, or a name with its version. It asks nothing until someone presses **Find tasks**. **Check access** looks one task up again, shows its operation name and does nothing else. The keyboard then goes on from the status line, because the pressed button is gone. Any answer for another stage or workspace, of another shape or with a repeated name shows as **Tasks unavailable. Search again.** So does an answer with more than 11 tasks, which is every Test release command there is. When you add one, raise that limit in the panel too. Closing the panel, hiding the tab, typing or switching connection drops the results. Nothing is stored.

Run `node --import tsx --test test/release-commands.test.tsx` from `apps/admin` for its markup and the answers it refuses. [The browser check](../../browser/release-commands.check.ts) opens the real admin on the real server: searching, checking with the keyboard, a narrow phone, and Production without the panel. Run `WIBLET_PLAYWRIGHT=/path/to/a/folder/with/playwright node --test apps/server/browser/release-commands.check.ts` from the root, with Docker.

## Offline verification

Run `node --test apps/server/test/mcp/{dispatch,stage-operations,release-commands}.test.ts internal/operations/{registration,catalogue}.test.mts` from the root in Bash or Zsh with Node 24. The [fixture](../../test/mcp/release-commands.test.ts) uses a temporary delivery and synthetic authorization hosts with the actual registry and dispatcher. It covers switching stages, republishing the same bytes, losing creator rights during discovery, hidden commands, stale versions, expiry and a failed lookup.

The shipped launcher, installed HTTP routes, admin interface and credential issuance are unchanged. This adapter still needs their integration and verification under real transaction and restore locks. The fixture does not establish installed Full Owner parity.

## Installed Test

The [installed release mount](../installed-releases.ts) offers the search only with a paired Test delivery folder. A signed-in person posts to `/api/release/commands`. A Test agent uses `/api/agent/test/release/commands`, or the search tool on its MCP connection. Both go through [one adapter](installed-release-commands.ts). There is no Production address. A draft-only credential gains nothing.

The Test stage host must support the search descriptor as its own reviewed read. The adapter asks the existing issuer and stage host about each command and keeps those that the owner's current release roles also allow. Without a pin for the search the tool is hidden. Without a pin for a task, only that task is left out. Approving or publishing a copy still needs its own checks.

The release gateway holds the destination. It compares the live release, generation, candidate, digest, approval and stage terms with their records, and applies the private-stage field check. A mismatch gives no answer. It never reconciles, switches or writes a copy. If someone else has Test's turn, the search gives up after three seconds, like the release screens, and answers unavailable. The version also binds the installation epoch, current policy and role rows and, for an agent, the generations of its owner and credential. Rotate the installation epoch after a restore: the transaction stamp of a role row can't tell a restored database from the original.

### Check it

`node --test apps/server/test/mcp/installed-release-commands.test.ts` covers the selector, raw MCP handler and admin answer with a simulated database. With Docker, [the live test](../../test/release-commands-live.test.ts) runs the real server on PostgreSQL with synthetic people, three stages and an approved release:

```sh
node --test apps/server/test/release-commands-live.test.ts
```

It covers what each person and agent finds over HTTP and through the MCP program, refusals, an ended agent, a new release, a role taken back, a new installation epoch and a publish in progress. It also sends 31 requests at once, ten of them for the menu that offers Forms, to a server with five connections. A search must never borrow a second connection while it holds one. It also checks that a search changes nothing.

**Not covered:** its agent's saved permissions are a stand-in, because no public issuer for them exists yet, and so is the Forms menu. The restore is a new epoch, not a restored database. The remote HTTPS connection has no check of its own.
