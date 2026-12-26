# Review technical fixes for an approved release

Use this offline rehearsal to locate an issue on one approved release. The [candidate audit](12-technical-audit.md) shows the site graph. The [release comparison](12-audit-comparison.md) shows what changed. This separate read returns the affected route, field, priority, impact and proposed next step. It has no installed screen or enabled tool.

## From finding to verification

1. Read the high priority rows first. Use the route and field to find the affected generated output, then identify its owning template or content record. Output locations are diagnostic references. They confer no edit rights.
2. Verify the approved source. For images, inspect the image in context and check its purpose with a screen reader. For links, follow the intended route and review the link name, focus and keyboard operation. For structured data, compare every claim with visible approved content. Remove unsupported claims. Never invent a date, address, rating or review.
3. Make authorized changes in a draft and follow normal release review. The separate private Test move workflow uses `seo.move.propose`, `seo.move.freeze`, `seo.move.inspect` and `seo.move.approve` for its own paired metadata and redirect scope. This read cannot call those actions. It supplies no write permission, proof of inspection, approval or publication. A one-page proposal grant cannot expose a whole site.
4. Rerun with the newly approved release and review the comparison separately. A clean static result cannot establish live crawlability, indexing, ranking, rich result eligibility or WCAG compliance.

## Reading field references

| Field example | Meaning |
| --- | --- |
| `jsonld[2]#/@graph/0/startDate` | Second inline JSON-LD script, then a JSON Pointer into the first graph entity. |
| `img[2]/@alt` | Alternative text of the second image in document order. An intentional empty alternative differs from a missing attribute. |
| `link[2]/@href` | Second anchor or area with an href. Unknown URLs, query strings and fragments are withheld. |
| `head/title`, `body/headings`, `navigation.incoming` | Page-level element or group to review. These are not source code line numbers. |
| `urlset/url[3]/loc` | Third generated sitemap entry. A missing route names the expected path. An unknown entry names the file only. |
| `line[4]` | Fourth physical line in robots.txt, counting blank and comment lines. |

## What the checks cover

The [field reader](../../apps/server/src/seo/suggestion-fields.ts) works with the same detached, offline browser as the candidate audit. It reads JSON-LD syntax, arrays, objects, graph nesting, Schema.org context and entity types. The supported mappings are Event and BreadcrumbList. Event checks cover name, calendar dates, explicit offsets for times, date order and a simple named Place with an address or HTTPS VirtualLocation. Breadcrumb checks cover at least two ListItem entries, positions, names and absolute local page targets. The final target can be omitted. Other entity types receive structural checks only. Context aliases, full graph expansion, remote references, complex venues and substantive truth require manual review.

The [eligibility check](../../apps/server/src/seo/suggestions.ts) requires open Production, search enabled, status 200, one exact absolute self-canonical and no observed exclusion, refresh or overlapping redirect. It checks generic, Googlebot and Bingbot HTML directives and simple stored X-Robots-Tag restrictions. A body exclusion calls for review. A private or nonproduction route never qualifies. Missing generic noindex on an excluded stage is flagged separately from access control. Missing evidence stops the read. No response is fetched.

The [generated output checks](../../apps/server/src/seo/suggestion-outputs.ts) compare a supplied XML urlset with the expected routes and identify missing, duplicate and ineligible entries. Only the standard sitemap namespace, loc and optional lastmod are accepted. Date provenance, extensions and sitemap indexes are outside this profile. DTDs and processing instructions are refused. A format warning means route coverage is unknown.

Robots checks support one wildcard user-agent group, literal path prefixes and sitemap references. The longest prefix wins and Allow wins ties. Other groups and wildcard path patterns produce a manual review warning. The eligible count is calculated before crawl rules. A crawler block is separate from an indexing exclusion and can prevent observation of noindex on public pages. Do not advertise private sitemaps or rely on robots.txt for privacy.

The candidate audit limits apply. Additional bounds are 32 JSON-LD blocks and 256 inspected nodes per page, graph depth eight, 256 KiB and 500 entries for XML, 64 KiB and 512 lines for robots.txt, 16 stored header values of up to 1,024 characters per route and 10,000 suggestion rows per release.

## Human and MCP read

The [shared operation](../../apps/server/src/seo/suggestion-service.ts) is `seo.technical.suggest` major 1, MCP `seo_technical_suggest_v1`. Use a single authorized approved release. Example synthetic input follows.

```json
{"installation":"local","site":"gallery","workspace":"main","stage":"production","destination":"production","release":"p-4","topic":"structured","limit":20,"cursor":null}
```

Use `all`, `structured`, `sitemap`, `robots`, `indexing`, `links`, `accessibility`, `metadata` or `redirects`. Limit is 1–50. Both clients receive status, receipt, release, eligible count, total filtered rows, rows and next cursor. Each row carries path, field, topic, priority, code, impact and action. Keep the selection fixed until next is null. Restart on invalid-cursor. Treat incomplete as unavailable coverage. On denial clear results and check authorization.

The host must verify the approval record, generated artifacts, historical policy, origin, headers, responses and immutable page files together. Require one fixed destination matching the stage, a response for every page, matching release ID and bundle and complete rights to every route. A null artifact means verified absence. Missing authority or unknown evidence must not be represented as an empty file. Bind the exact operation, release resource and restrictions digest to the authenticated hold. Keep authority through receipt and delivery, rolling back on withdrawal. Neither input nor output carries raw content, credentials or approval internals.

Granular and previously frozen grants receive no automatic expansion. The installed [Full Owner](../specification.md#full-owner-and-never-expires) target follows ordinary owner rights automatically once mounted, subject to continued creator ownership. Installed dispatch, database locks, real approval provenance and production delivery remain unverified.

## Reproduce offline

With the browser environment from the candidate audit, run `pnpm typecheck` and `node --test apps/server/browser/seo-suggestions.rehearsal.ts`. The [synthetic rehearsal](../../apps/server/browser/seo-suggestions.rehearsal.ts) runs eight baseline checks. Overlay the six new files on central `17b2cdb4` for the ninth check using its registry and a synthetic hold. The expected operation fingerprint is `8584f52e0dce1f9cd8372684d4b7774a4f38dae801b16d796eade01640f7a2a2`.
