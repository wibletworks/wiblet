# Review a released page and change draft metadata

Start with the [whole site audit](12-site-audit.md) to prioritize findings across all approved private Test pages. Use the page operations below for evidence and authorized edits.

This integration is available in the offline rehearsal. The Workbench shell, HTTP routes, OAuth issuer, persistent field mapping and publication renderer still need integration. No tool is installed by adding these files.

## Review a page

Start from one page in the [approved page list](12-approved-pages.md). In the [page review](../../apps/admin/connected/seo-page-review.tsx), confirm the stage, release and address. Open **Check first** findings for a missing title, invalid or competing preferred addresses and broken links. Each finding identifies the affected HTML element and a suggested check. **Review** includes duplicate descriptions, missing image alternatives, unreachable pages and JSON-LD syntax errors. A missing image alternative needs human judgment about the image’s purpose.

Use **Same title** or **Same description** to compare the other pages before writing an override. Comparisons ignore case in parsed text. **Links here** counts distinct other pages. **Links from here** includes self-links. Each list gives the total and up to twelve paths in traversal order. Home depth follows links in stored HTML. Unknown depth does not prove a page is unreachable when Home is missing.

The sitemap check excludes nonproduction stages, restricted pages and known alternate canonicals. Check a missing or invalid canonical before inclusion. Even an apparently eligible production page needs the actual public status and response headers checked. No sitemap is published or fetched. The report cannot confirm indexing, accessibility, ranking, rich result eligibility or JavaScript output. Script counts cover JSON-LD syntax only. Broken link counts omit raw missing targets. No third-party requests, credentials or search metrics are involved.

If the page review shows **Review unavailable**, reopen the approved page. The view checks that the selected stage, release, path and request token match the report before it shows findings or draft controls. A report from a previous selection cannot be used to edit the current page.

## Edit one draft field

A permitted draft field appears separately from the approved page. With edit access, select **Write an override** for a title or description, **Omit description** to intentionally leave a description out, or **Use inherited value** to remove the override. **Save draft** applies one revision-checked change. Reopen after saving. If the revision changed, compare it before resubmitting. If the outcome is uncertain, inspect the field and reconcile the original operation ID before attempting another edit. To undo an edit, inspect again and submit the prior mode and value against the current revision.

A draft may be shared across stages. The stage pins the approved evidence and grant, while the stable draft owner determines where the edit goes. No change publishes a page, changes stage policy or grants approval. Before enabling this for users, implement the [metadata renderer and review rules](12-seo.md), review the resulting candidate and repeat the audit against a new approved release.

## Integration for people and agents

The [typed actions](../../apps/admin/connected/seo-opportunities.ts) and [operation definitions](../../apps/server/src/seo/release-opportunities.ts) share the same decoder, service and output. Bind seoAdmin to a person session and seoOperations to the authenticated dispatcher. The parent must invalidate the whole review token on any session, authority, selection, release or revision change. Supply an editor only when granted, and a fresh operation ID for each new intent.

| Workbench action | MCP operation | Required authority |
| --- | --- | --- |
| audit | seo_release_opportunities_v1 | Complete metadata and history for the current approved release |
| inspect | seo_metadata_inspect_v1 | Approved release and read access to the one mapped draft field |
| edit | seo_metadata_edit_v1 | Approved release and read and edit access to that same field |

For example, audit this synthetic selection.

```json
{"installation":"example","site":"gallery","workspace":"main","stage":"test","destination":"test","release":"t-1","path":"/one"}
```

Inspect with the same selection plus `"field":"description"`. If the returned revision is `r1`, send this override request.

```json
{"installation":"example","site":"gallery","workspace":"main","stage":"test","destination":"test","release":"t-1","path":"/one","field":"description","expected":"r1","operationId":"change-1","mode":"override","value":"The current exhibition"}
```

Use null for inherit or omit. Overrides are plain text, nonblank, with a transport limit of 8,192 UTF-16 units. Escape them in the eventual renderer. Check both dispatcher status and output status. A conflict or denial carries no field value. An identical retry returns the saved state only while its revision remains current. Changing the request under the same key conflicts. No automatic grant migration applies to existing selections.

## Host requirements and checks

- Resolve exact schema fingerprints, issuer, sponsor, current scope and grant under [one hold](../../internal/operations/README.md). Set resource to the release ID and source revision to the selected binding revision. Use approvedPagesBinding for audit and fieldBinding over that pin plus draft ID, stable route ID, path and field for inspect and edit. Never accept those bindings from a caller.
- Reuse storedPagesTransaction from the [release reader](12-approved-pages-store.md) on that connection. Verify complete visibility, immutable approved history and stage policy. Refuse stale, missing, moved, ambiguous or template-only mappings. Resolve the field under current read and edit permissions. Never delegate a writable draft by URL alone.
- Implement previous and save in the same database transaction, with a unique scoped key, digest, expected revision, new revision, receipt and rollback. Serialize concurrent requests. Hold grants and visibility through commit and disclosure. Audit reads record scoped selections only. The rehearsal uses doubles for these repositories and proves no database migration or concurrency behavior.
- Run the [focused test](../../apps/server/browser/release-opportunities.rehearsal.ts) from the repository root using the Node 24 and offline Chromium setup in the release reader guide. Run `node --test apps/server/browser/release-opportunities.rehearsal.ts`. It exercises the actual dispatcher, Workbench, title and description changes, stale and replayed requests, policy drift, expiry and rollback. Closing the browser drops the synthetic fixture. Separately gate real database locks, authorization, routing, renderer escaping, release review and re-audit.
