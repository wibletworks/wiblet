# Read all pages in an approved stage release

**Offline build scope.** This read-only module projects an approved release into a page inventory. No HTTP route or MCP operation is installed. It does not start a service, fetch links, change a stage or write content. Follow [SEO and discoverability](12-seo.md) and [stage access](08a-stages.md) for the broader product requirements.

## Reading the inventory

Choose an authorized site, stage and exact release. Start with a null cursor. Show the serving release ID and generation alongside the results. Keep the selection fixed as you follow each next cursor. A null next cursor means the inventory is complete. Restart on an invalid cursor. Never display a partial report as clean. Discard cached results on denial.

- Each page has a path, label, absolute address, title, description and preferred canonical. The title and description preserve letter case and normalize whitespace. Missing or ambiguous values are null. A preferred address appears only when it exactly matches a known absolute page URL at the approved origin. Inspect the corresponding findings for omissions, alternate targets and unsupported canonicals. Render strings as untrusted text.
- The stage field `listed` reports `private`, `off` or `yes`. A page's `hidden` flag records an HTML noindex or none signal. Its `listing` distinguishes stage restrictions, general exclusion, Googlebot or Bingbot restrictions and `no-block-observed`. That last value cannot establish actual indexing. This read has no external crawler, response header, robots.txt, ranking or traffic observations.
- `links` counts distinct other pages linking in. `outgoing` lists distinct known local page destinations, including self-links. Depth counts minimum page hops from Home. Null means no observed route, or no Home. If Home is absent, the unreachable total is null. `broken` counts malformed addresses and missing local link occurrences. Unknown targets, fragments, query parts and external destinations are withheld.
- Check missing or duplicate metadata against the page and template. Verify preferred addresses before changing links. Inspect invalid JSON-LD syntax and missing image alternatives in context. The parser checks initial HTML only. Verify keyboard navigation, accessible names and screen reader behavior separately.
- Counts cover the entire approved inventory on every page of results. Findings count affected check codes per page. Affected counts distinct pages. Link totals count distinct directed page pairs. No aggregate search score is inferred.

## Typed read for the integration owner

[The contracts](../../apps/server/src/seo/approved-pages-contract.ts) propose `POST /api/release/seo-pages` with private, no-store responses and MCP `seo_release_pages_v1` for the same `seo.release.pages` major 1 read. Both projections call one authenticated bound service. The older first-slice `POST /api/release/seo` request takes only destinationId and returns a different report. It remains separate. Example synthetic selection follows.

```json
{"installation":"local","site":"gallery","workspace":"main","stage":"test","destination":"test","release":"t-4","limit":20,"cursor":null}
```

The success body contains status, receipt, serving, stage, listed, bundle, policy, counts, pages and next. Use a limit from 1 to 20. Each batch also caps encoded page rows at 384 KiB. A cursor binds the reader, sponsor, release restrictions, selection, revision and report. Errors return only status. A denied or unavailable response gives no page data. The MCP success uses the same structured object. The calling dispatcher must handle discovery, authentication and generic refusals for unavailable tools.

The repository must authenticate the current principal and sponsor, verify stage involvement, active grant, complete access to page labels and all metadata, approved history and every stored file. Resolve the reviewed origin from the destination. Keep authority, scope, immutable bytes and epoch stable through final checks, receipt and output. Roll back on withdrawal. The [projection](../../apps/server/src/seo/approved-pages.ts) rechecks the candidate, approval reference, policy, generation, manifest digest, stage and metadata access. These checks cannot prove provenance without the repository. Use the exact release ID as the stage resource and approvedPagesBinding as its restrictions digest. No client may supply a host, source, actor, grant or approval.

This read exposes more than the older audit. Existing granular and frozen grants gain no authority. The installed [Full Owner](../specification.md#full-owner-and-never-expires) target follows current ordinary owner rights and uninterrupted creator ownership when mounted. The earlier private Test mapping cannot be generalized without explicit review. The central registry fingerprint is `67ef3a141672ea32414027248734e03d13a5db7934ad74c078a2bc39cba03367`.

## Limits and verification

The [detached parser](../../apps/server/src/seo/approved-page-html.ts) runs in a disposable offline browser with requests blocked. Never attach a parsed document or run page scripts. The supported profile is the current format 1 manifest without redirect rules, exact ASCII paths up to 512 characters, one verified HTTPS origin or explicit nonproduction HTTP loopback at 127.0.0.1 with a port. Limits are 1,000 pages, 2,000 media paths, 256 KiB per page, 4 MiB total page bytes, 12,000 elements per page, 500 links per page and 20,000 links total. Unsupported base elements, oversized inputs, ambiguous routes or damaged files suppress the result.

With Node 24 and the locked dependencies, run `pnpm typecheck`. Set `WIBLET_PLAYWRIGHT` to an isolated directory containing node_modules/playwright and optionally set `WIBLET_AUDIT_CHROMIUM` to an existing compatible Chromium executable. Run `node --test apps/server/browser/approved-pages.rehearsal.ts`.

The [synthetic rehearsal](../../apps/server/browser/approved-pages.rehearsal.ts) exercises pagination across 601 pages, scope and policy mismatch, withdrawal and malformed material. Two compatibility checks require separate review projections. The first uses the unmodified eight-file Claude patch (SHA-256 `1d4daa74903cccf014b893411f4c8bd99466c95ba771aab32a1ad86950018b58`) and compares the shared SeoPage fields. The second uses the catalogue, registration and technical audit descriptor dependencies from `04dbec99` with a synthetic hold. The older gateway, agent helper, database locks and actual HTTP access remain unverified. Keep them unmounted pending owner review.
