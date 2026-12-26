# Reading the core manual through Help and MCP

This is an unmounted source exercise. The [native reader](installation-manual-reader.md) and [MCP adapter](src/mcp/manual-tools.ts) use the same six English guides, catalogue rules, topic IDs and revision digests. No listener, Help menu entry or MCP dispatcher registration is included. Existing keys receive no new permissions.

## Find and read a guide

In a host using these adapters, search for “recovery” in Help. An authorised agent can call `core_docs_search_v1` with `{"query":"recovery"}` and then `core_docs_describe_v1` with `{"topic":"core/wiblet/recovery/en"}`. Use the exact returned topic ID and digest with `core_docs_read_v1` or `core_docs_related_v1`. After a stale response, describe the topic again and review the new version. The [recovery guide](../../docs/reference/installed-manual.md) explains missing results and access checks.

Discovery permits search by title or ID and a description. Only reading permission permits body search, article text and related topics. Tool inputs never select an actor, stage, permission or release. A guide cannot authorise an operation.

## Host responsibilities

- The [core host](src/manual-core.ts) takes the existing identity provider and drafts pool. Each request resolves the session from the cookie and uses the existing session transaction. Before import, the installation-wide reader works with an authenticated session. A selected stage also requires the current site, a held destination and current stage rights. Receipt and pending views remain closed.
- Central MCP authentication must supply `ManualToolHost.withManual` for every list and call. Verify the precise key, site, stage and current sponsor rights. Resolve the stage without acquiring a delegation lock, then hold the destination before the delegation and recheck both. Use the same trusted clock for the decision and its expiry. Discard the result if the decision changes before returning. Return undefined for refusal and throw on an unavailable authority. Never infer this decision from an old key.
- Ship only the fixed public Markdown inputs named in the core host at their repository-relative locations. Both adapters check the same content seal when constructed. Review changes to every input before updating the seal. A digest identifies content and cannot authenticate an installation. Image packaging and a signed export still need verification.

## Package integration boundary

The [catalogue](../../internal/plugin/installation-manual.mts) and [reader composition](test/installation-manual-composition.test.ts) come from revision `1b83e171090c3be6c7dffa760b35fc89d115914c`. That composition uses synthetic 9.0.1 and 9.0.2 packages. The following Forms sequence is a separate acceptance target. The optional [installed guide adapter](src/installed-manual.ts) consumes grants supplied by the central host. It cannot create them.

The upgrade target is Forms 1.1.1. Revision `e529a069772c75c3076a32211764dbc736fc5a89` records package digest `3fea2e6d39ebb402118eec70571c41c335d0af7847977817334847992f3d9a01` and two-form Test build digest `5d081d41e474641b587d91b055ffd97e32db48d7f1183b87fb68cb2d5b1789fb`. Rebuild both form definitions and obtain fresh approval for the exact Test binding. Preserve Forms 1.1.0 for historical verification only. Never reuse its approvals.

| Test state | Authority and expected result |
| --- | --- |
| 1.0.4 active | The current signed stage binding selects 1.0.4. Help uses `wiblet-works/forms/use/en`. A separately approved agent uses `wiblet-works/forms/build/en`. |
| 1.1.1 stored OFF, then prepared | [Package custody](../../internal/plugin/store.mts) and catalogue preparation leave both projections at 1.0.4. Compare all hits, counts and reads before and after each step. |
| 1.1.1 activated | Only the original signed switch may select the new binding. Keep the IDs stable. Help follows the switch. Refuse the former agent decision until fresh consent. Reject the old digest after consent. |
| Disabled | Close the active binding. Compare normal search with the pre-activation core baseline, including counts. Keep core recovery. A separately authorised inventory view must label stored copies as OFF and must never restore an action guide. |

Compare the independent synthetic Production projection at every step. The durable writer, live registry and grant providers, and actual transports remain separate work. No package visibility can follow from a filename or a version comparison.

## Optional installed guides

An owner with access to the selected stage can search Help for **Using Forms**. An agent needs an explicit stage key and separate package approval to find **Building Forms**. Reading permission also allows a body search. Both readers use the current release and their own audience. An installation owner can open `/docs/topic?id=core%2Fwiblet%2Foff-custody%2Fen` to inspect stored OFF copies. This installation-wide topic is available only by direct request. It never appears in suggestions or MCP. The label describes custody, so a copy can be stored OFF while a separate stage binding uses that version.

The central route owner can compose these modules inside the existing host. No entry point invokes them in this change.

```ts
const guides = installedManual(privatePackageStore, formsGuideReviews, registry);
const human = coreManualHost(identity, draftsPool, guides);
const tools = manualTools(authenticatedScope, guides.agents(heldGrants));
```

- Register the [reviewed pins and guide digests](src/forms-manual-index.ts) at the host. The [package reader](../../internal/plugin/store.mts) verifies stored bytes for each read. A registration alone cannot make a release current.
- Implement `GuideRegistry.withCurrent` under the existing held management transaction. Verify the paired stage, current approved delivery, immutable switch writer, exact package and enabled generation. Supply one active binding with site, stage, generation, release digest and full pin. Keep the registry locked until the callback returns. Discard its result if the binding changes or expires. Return undefined when closed. Never derive a binding from a directory, pending build or request argument.
- Implement `HeldManualGrants.hold` with the central lock order above. Supply an owner decision for the exact agent, access level and binding. Recheck the decision, sponsor, key and expiry after the callback. A stale package decision leaves only core guides. Revoking the key removes all tools. A Forms record grant cannot substitute for guide consent.
- The adapter builds a fresh local catalogue inside each held read. Its in-memory commit cannot switch a stage. The same two stable topic IDs follow the next approved release without a process restart. Stage owners see the maintainer guide. The agent sees only its approved audience. Missing package bytes leave the sealed core available.

The [lifecycle regression](test/mcp/installed-manual.test.ts) copies Forms 1.0.4 and the [exact 1.1.1 fixture](test/fixtures/manual-forms-111/plugin.json) into temporary OFF custody. It runs the session transaction wrapper and both projections with scripted SQL, registry and grant decisions. It checks independent synthetic Production, replacement, withdrawal, recovery and missing package bytes. The fixture does not build or run a form, a provider or a signed activation.

## Offline checks

Run with Node 24 and the frozen workspace dependencies.

```sh
node --test apps/server/test/mcp/manual-core.test.ts apps/server/test/mcp/installed-manual.test.ts internal/plugin/installation-manual.test.mts
apps/server/node_modules/.bin/tsc -p apps/server --noEmit
```

The [parity test](test/mcp/manual-core.test.ts) calls the real reader, session transaction wrapper, catalogue and tool adapter in process. It scripts identity, SQL responses and held grant decisions. It opens no socket and exercises neither a real database nor bearer issuance.
