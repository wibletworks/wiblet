# Compare two approved site audits

This is an offline report contract for [technical audit](12-technical-audit.md) results. It has a synthetic human read and an MCP rehearsal. There is no installed screen, enabled key, live crawl or publishing action.

## Read the changes

Select an older and a newer approved release of the same site and stage. Start with high priority findings. Check new and worsening issues first, then persistent ones. Choose a topic or exact route to narrow the list. Each row gives the earlier count, later count and an action. Fix the affected page or template through the normal draft, review and release process. Compare the next approved release to check the result.

| Change filter | What the reader should see |
| --- | --- |
| `new` | The current audit found this issue on a path where the earlier audit had no such finding. |
| `worse` | Both audits found the issue and its count increased. |
| `persistent` | Both audits found the same issue count. |
| `improved` | Fewer occurrences remain. Keep the item open. |
| `cleared` | The route or rule remains but this check no longer reports the issue. Verify the result before closing it. |
| `removed` | The earlier page or redirect rule is absent. Check the removal and incoming links. |
| `unverified` | The approved origin changed for link checks, Home coverage changed for reachability, or indexing evidence depends on a changed stage policy or origin. Check the context before drawing conclusions. |

Changing the approved origin can turn the same absolute link from local to external or back. The scanner never follows external targets. It marks the entire links area unverified across different origins, including missing links, links through redirects and reachability from Home. This takes precedence over removal for those rows. Counts still show what each release exposed locally. Unverified rows contribute neither to cleared totals nor to active priorities. A policy version change alone leaves local link coverage comparable.

Counts group by exact source path and check code. Paths identify locations, so a rename can create a removal and a new finding. Identical counts do not prove identical underlying defects. Related routes are grouped. Page order is normalized before duplicate checks. A route absent from both reports may have no findings. The report is limited to the static [checks and coverage](12-technical-audit.md). It cannot establish actual search indexing, rankings or WCAG compliance.

## UX and MCP response

The [read contract](../../apps/server/src/seo/release-comparison-service.ts) is `seo.technical.compare` major 1, exposed in the isolated session as `seo_technical_compare_v1`. Both clients use the same service and closed input. For example, a synthetic Test selection is

```json
{"installation":"local","site":"gallery","workspace":"main","stage":"test","destination":"test","before":"t-3","after":"t-4","change":"all","area":"all","priority":"all","path":null,"limit":20,"cursor":null}
```

- Change uses the table or `all`. Priority accepts `high`, `medium`, `review` or `all`. Area accepts `indexing`, `metadata`, `structured`, `links`, `redirects`, `accessibility` or `all`. Path is exact or null. Use limits from 1 to 50.
- Successful responses contain `status: ok`, `before`, `after`, `summary`, `rows`, `total`, `next` and `receipt`. Each row contains `path`, `code`, `change`, `area`, `priority`, `beforeCount`, `afterCount` and `advice`. Render text literally. Announce the filtered total when filters change. Include column headings and textual priorities. Never rely on color alone.
- The summary always covers the full comparison. `pagesBefore` and `pagesAfter` count pages. `activeRoutes` counts distinct paths with current comparable findings. `highOpen` counts active high priority rows. `counts` groups row totals by change. `policyChanged` covers policy version, access, search or origin changes. `homeChanged` means only one release contains Home. Active rows sort first, then priority, change in table order, decreasing count, path and code.
- `total` counts filtered rows before pagination. Reuse `next` as cursor with the identical selection. Null ends the list. Reset the cursor on any filter, page size or release change. On `invalid-cursor`, restart. On `incomplete`, show unavailable coverage. Never substitute zero counts. On denial clear the report and check current rights.

## Resolver and authorization

Supply two verified [approved copies](../../apps/server/src/seo/release-comparison.ts) from an authenticated repository. Keep both approvals, historical policy, verified origin, manifest, redirects, all page bytes and complete route visibility stable under one hold. The stage resource is the later release ID. Restrictions bind both ordered activations and inventory digests. Check current agent and sponsor against both sides before reading, after parsing even on failure and through receipt and output. Roll back the receipt on withdrawal. Neither approval internals nor raw HTML are response fields. The single-page proposal resolver lacks complete site visibility and cannot serve this operation.

Bind the exact central registered service under the installed dispatcher only after independent review. A granular key needs this comparison operation and the exact authorized pair. Previous frozen inventory selections and legacy keys gain no permissions. [Full Owner](../specification.md#full-owner-and-never-expires) follows current ordinary owner rights automatically when mounted, subject to uninterrupted creator ownership. The rehearsal uses the actual central registry with a synthetic hold. It cannot prove database locks, historical approval provenance or installed behavior.

## Verification

Use the same Node 24 and isolated Playwright setup as the [candidate audit](12-technical-audit.md). Run `pnpm typecheck` and `node --test apps/server/browser/seo-comparison.rehearsal.ts`. The [fixture](../../apps/server/browser/seo-comparison.rehearsal.ts) has six source checks and an additional registry check when combined with central `7ca31956`. The comparison fingerprint is `42d4504ba3faa5dc9a19869eb8326a882240172d61fb23c5e28b6643e9875ae5`. Recheck the integration whenever either contract changes.
