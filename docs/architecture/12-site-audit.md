# Find and fix issues across a private Test release

Use the [Test review screen](12-test-seo.md) with a trusted owner session and the installed SEO provider. Choose **Check whole site**. The report covers the approved HTML for every page in this release, including pages outside the inventory window and pages with no incoming links. Search stays disabled on private Test.

1. Start with high priority. Filter by issue or path prefix, then check again. A prefix of `/shop` matches both `/shop` and `/shopping`. Use `/shop/` for descendants. Counts cover the release. The matching count and **Next findings** reflect the filters.
2. Inspect the page behind a finding. For a broken link or image, count the indicated elements from one in document order, including external targets. The report gives the first twelve positions and the total. It omits raw target strings and query parameters. For duplicates, compare the other approved path shown.
3. For a title or description, inspect its source and revision. If the field has an approved mapping and you have edit access, save a draft override, inherit the template value, or omit a description. A missing mapping leaves the report readable. Edit navigation, template or media issues in their owning source. The report has no bulk fix or publish action.
4. Use the normal Test preparation, independent approval and activation workflow. Reopen the new release and run the same filters again. To undo a metadata edit, restore its former value and mode at the latest draft revision and submit another candidate. A saved draft alone cannot clear a finding in approved HTML.

## How to read the evidence

Each finding represents a page and an issue type. A page can have several. High priority covers broken links, missing local image sources, missing titles, invalid or multiple preferred addresses and canonical cycles. Within a priority, pages linked from more distinct pages come first, then path and issue code. This order is a review aid. It estimates neither traffic nor ranking.

- The [approved page reader](12-approved-pages.md) supplies titles, descriptions, preferred addresses, HTML listing directives, local link destinations, JSON-LD syntax and image alternative text checks. The audit adds text-bearing h1 counts, missing document language and absence of a general HTML noindex directive. Inspect response headers separately. HTML noindex cannot enforce access. Text checks cannot determine an accessible name, the correct language or WCAG conformance.
- The graph follows local anchors and image map areas from Home using the approved origin. Repeated links from one source to one destination count once in the graph. Broken occurrences count individually. Self-links contribute to the overall edge count but do not count as incoming or onward navigation. A non-Home page with no other linking pages is an orphan. An isolated cycle can be unreachable without containing any orphans. Without Home, reachability and depth are unknown. Four or more clicks prompts review. A dead end has no onward page on a multi-page site.
- An indirect preferred address points to a page that prefers another page. The report distinguishes pages inside a canonical cycle from pages leading into it. Self-canonical pages end a chain. The checker follows only unambiguous, approved local preferred addresses. HTTP redirects require separate verification.
- Image checks compare local `img[src]` paths with approved media paths. They do not test media decoding, CSS, responsive candidates, dynamic markup or external resources. Reserved internal routes are ignored. No scripts run on behalf of the site. The parser makes no network requests.

## Same operation for Workbench and agents

The [owner service and installed dispatcher](../../apps/server/src/seo/installed-seo.ts) use the [same read](../../apps/server/src/seo/site-audit.ts). Workbench calls `siteAudit`. MCP calls `seo_release_audit_v1` with the same closed input. The installed selector is `/api/agent/seo/audit`. Use the release ID from the authorized Test context.

```json
{"installation":"example","site":"gallery","workspace":"main","stage":"test","destination":"test","release":"t-1","issue":"all","priority":"high","prefix":"/","limit":20,"cursor":null}
```

Choose `all` or an issue code from the tool schema. Priority accepts `all`, `high` or `review`. Limits are 1–20. Check dispatcher status and output status. Success returns a receipt, release, bundle, policy, stage, counts, rows and next cursor. Each [row](../../apps/admin/connected/site-audit.ts) gives a path, issue, priority, reason, action, graph evidence and any relevant comparison path, source positions or metadata field hint. The hint grants no permission. Use the returned cursor unchanged with identical filters and authority. Start again after a release or grant change. Denied, incomplete and invalid results give no findings. Discard the entire display when its session or release changes.

For a row, call `seo_release_opportunities_v1` with the six release selectors and path. Use [metadata inspect and edit](12-release-opportunities.md) for authorized fields. Read `seo_metadata_inspect_v1` before `seo_metadata_edit_v1`, pass the expected revision and a fresh operation ID, and inspect again on conflict. Preserve the initial value and mode for undo. After activation repeat the audit with the new release and a null cursor. Use `seo_release_pages_v1` for the complete address inventory, including unaffected pages.

The host must supply the exact current owner or eligible enrolled Test grant, approved history, private stage policy and complete release visibility under one transaction. The report has its own read descriptor. An inventory pin alone cannot authorize it. Existing field and revision checks remain mandatory. The host records a scoped receipt and rechecks authority before disclosure.

## Limits and verification

This is a bounded static scan of one approved release. It accepts up to 1,000 pages, 256 KiB per page and 4 MiB total, with at most 500 link targets and 500 image sources per page and 20,000 of each across the release. Unsupported or incomplete input yields no partial report. The reader requires a redirect-free manifest. It does not fetch external pages, verify sitemap delivery, measure performance, query paid providers or claim search engine indexing.

With the [offline Chromium environment](12-approved-pages-store.md), run from the repository root using Node 24.

```sh
WIBLET_SEO_INSTALLED=1 node --test --test-concurrency=1 apps/server/browser/approved-pages.rehearsal.ts apps/server/browser/test-seo.rehearsal.ts
```

The rehearsals exercise the report, installed dispatcher, keyboard interaction and draft revision flow with synthetic authority and release switches. This feature needs a configured Test host and an owner action binding. The disposable database trial below used a separate supervisor.

## Observed whole-site audit on PostgreSQL

The independent operator reported exit code 0 for the synthetic private Test trial on tree `0fe82070a33e8228df371ca483a4b1c77d673867`. A disposable PostgreSQL 17 instance held the release history, approvals, grants, drafts and audit receipts. The supervisor used the [Test design](../../apps/server/browser/test-seo-design.ts) and a separate driver extending the [publication rehearsal](../../apps/server/browser/test-seo-postgres.ts). The supervisor SHA-256 was `96ec9f83c12c553b41c4ce62396cb5999545669be40c53cb56bd0f011a2fe444` and the extended driver SHA-256 was `ea71535f44ac70798dda1a99b4a6acfaacd147512c59b47b0321d0c5094799e1`.

The operator made four decisions. They approved the baseline candidate, authorized a one-hour private Test client enrollment, approved the override candidate and approved the undo candidate. An authenticated reviewer separate from the editor approved each candidate by ID and digest. The client received Test owner-equivalent authority, broader than the operations exercised. Installation-wide Full Owner stayed disabled.

| Snapshot | Approved release | Bundle SHA-256 prefix | Observation |
| --- | --- | --- | --- |
| Baseline | t-1 | `1336344a` | Home inherited its description. |
| After saving the override | t-1 | `1336344a` | The draft advanced to revision 2. The approved audit remained unchanged. |
| After override approval and activation | t-2 | `097c5b54` | The approved description matched the override. |
| After agent undo, approval and activation | t-3 | `1336344a` | Revision 3 restored inheritance. The full bundle digest matched the baseline. |

At each snapshot, the report covered Home and `/visit`, two reciprocal links, no unreachable pages and two missing canonical links. With a limit of one finding, the owner and agent received matching first-page evidence with different receipts and cursors. The agent could not use the owner's cursor. Its own next cursor returned the final finding for `/visit`. A Production selector was rejected. The supervisor counted **12 committed audit receipts**, one owner read and two agent reads per snapshot. It withdrew client approval and checked that the issuer no longer resolved the grant.

The agent called the installed dispatcher in process. Detached Chromium parsed stored HTML. This trial did not exercise Workbench navigation, network OAuth, ordinary startup, the later impact export or metadata plan, or any public search provider. The supervisor reported cleanup. Independent cleanup verification is separate.
