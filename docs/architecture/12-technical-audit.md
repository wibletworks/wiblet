# Read a technical audit of a frozen candidate

This offline rehearsal extends the [SEO contract](12-seo.md) and [rendering checks](06-rendering.md). It runs on synthetic HTML with no search account. Installed products do not expose the tool. It makes no changes to drafts, approvals, redirects, indexing settings or publication.

## Read the report

Start with the `finding` filter. Address high priority issues such as redirect loops, missing local links or malformed JSON-LD first. Medium priority covers problems such as duplicate titles and absent text alternatives. Review items call for judgement. A page may intentionally omit a summary or exclude crawlers. Every finding gives an action in `advice`. Inspect the relevant template or page, use the existing draft and review workflow, then rerun on the new frozen candidate. Never relax a private stage to clear a warning.

| Filter | Evidence |
| --- | --- |
| `page` | One status per page. Private access takes precedence over stage exclusion, generic noindex, specific Googlebot or Bingbot restrictions and finally `no-block-observed`. Depth counts minimum page links from Home after resolving redirects. Null means no observed path or no Home. |
| `structured` | Number of inline JSON-LD blocks per page with any blocks. Findings distinguish invalid JSON and an unexpected top-level type or graph shape. |
| `link` | Direct and redirected same-origin page links. `related` is the known immediate target. Unknown targets produce aggregated findings only. |
| `redirect` | Proposed 301, 302, 307 or 308, known next hop and number of distinct rules followed in `depth`. Review collisions, missing final pages, cycles and chains even if no page currently links to them. |
| `finding` | Priority, code, source path, related route where safe, occurrence count and advice. Duplicate text comparisons fold case and whitespace and compare with the first matching route. |
| `all` | All rows sorted by priority, then encounter order within the immutable inventory. |

The [scanner](../../apps/server/src/seo/technical.ts) examines the stored HTML with an [inert browser parser](../../apps/server/src/seo/technical-dom.ts). It excludes template contents and does not run page JavaScript. Use a fresh, offline browser context, deny requests, block service workers and dispose of the context. Verify the origin and the candidate digest independently in the repository. Proposed redirects are a separate reviewed list. This implementation accepts a format 1 manifest without embedded redirects. It checks exact ASCII route paths and page file digests. It excludes media and reserved service paths from link reachability. It does not retrieve external links, resolve anchors, simulate crawler policies or inspect response headers, robots.txt, rendered JavaScript, search results or field performance.

The status describes observed access policy and head directives only. It cannot establish actual indexing. A different preferred URL can be deliberate. JSON-LD checks do not establish rich result eligibility. Language, heading sequence, image alt and candidate link names are prompts for manual review. Check keyboard operation, the accessibility tree and a screen reader separately. No WCAG compliance or ranking claim follows.

## Shared read and MCP contract

The [service and schemas](../../apps/server/src/seo/technical-service.ts) define `seo.technical.audit` major 1, MCP `seo_technical_audit_v1`. The offline session exposes only this read. Human calls and MCP tools/call enter the same bound service. The closed input requires installation, site, workspace, stage, destination, candidateId, digest, filter, limit (1–50) and cursor (null initially). Example synthetic selection follows.

```json
{"installation":"local","site":"gallery","workspace":"main","stage":"test","destination":"test","candidateId":"c-1","digest":"sha256:0000000000000000000000000000000000000000000000000000000000000000","filter":"finding","limit":20,"cursor":null}
```

Replace the example digest with the exact authorized candidate digest. Each successful read returns `status`, a scoped receipt ID, total filtered rows, rows and the next cursor or null. Row fields are `kind, path, related, code, priority, count, depth, advice`. Continue with unchanged selection. Cursors bind the reader, sponsor, restrictions, revision, filtered report and limit. Restart after `invalid-cursor`. For `incomplete`, check coverage and limits. On denial stop and check current permission. No HTML, text values, external URLs, query strings, missing destinations, storage paths or approval internals are returned.

The future host must bind `registeredService(technicalOperation, technicalService)` under one authenticated hold and supply its discover and call methods to `technicalSession`. Resolve current principal and sponsor, explicit operation pin, scope, expiry and complete rights over all pages, metadata, media and rules on every request. The resource is the candidate ID. The core revision is the descriptor revision. The restrictions digest is `binding(inventory)`, including exact target, origin, stage terms, policy version, manifest digest and rules. A single-page move grant cannot authorize this read. Legacy keys, granular permissions and the synthetic registry’s frozen full selections retain only their reviewed operations. The installed target follows [Full Owner](../specification.md#full-owner-and-never-expires). Once mounted and available to ordinary owners, this read becomes available automatically to an explicitly issued Full Owner agent under current owner authority without reissue. Check the creator’s uninterrupted ownership at discovery, call and delivery. Loss terminates that authority permanently even if ownership later returns. Never infer it from old grants.

The offline session returns the same denial for hidden and unknown tool names. Discovery does not authorize a call. The bound service must recheck rights within the transaction, including after an incomplete scan. The ordinary installed path must use the central dispatcher. This adapter is for the isolated rehearsal only.

Hold authoritative state and immutable bytes from initial authorization through the second snapshot, receipt, final checks and result handoff. Roll back on withdrawal or failure. Keep the parser trusted and time-bound. The rehearsal uses the central registry with a synthetic transaction. No installed registration, real database locks, persistent receipts or delivery authorization have been proven. A future single-page effective metadata projection requires its own scoped read. Do not substitute a proposed destination for the current canonical.

Maximums are 200 pages, 2,000 media paths, 200 redirect rules, 512 characters per route, 256 KiB per page, 4 MiB total HTML, 12,000 elements and 500 links per page, 20,000 links overall, 2,048 characters per link and 10,000 distinct rows. Unsupported base URLs, ambiguous routes and exceeded limits suppress the entire report. Each page of results recomputes the bounded audit.

## Reproduce

Use Node 24, the locked workspace dependencies and the existing browser test setup. Set `WIBLET_PLAYWRIGHT` to a directory containing node_modules/playwright. Optionally point `WIBLET_AUDIT_CHROMIUM` to an existing compatible Chromium executable. Run `pnpm typecheck` and `node --test apps/server/browser/seo-technical.rehearsal.ts`. The [fixture](../../apps/server/browser/seo-technical.rehearsal.ts) reads disposable content-addressed files, checks browser results, exercises stale inputs and verifies no outgoing requests.

On baseline `08792a79` the central registry is absent and the central registry check reports that dependency explicitly. Overlay these audit files on central `7ca31956` to run all nine checks, including MCP initialization, discovery, scoped calls, receipt rollback on withdrawal, expiry and parity. The expected central operation fingerprint is `1424770d4e0ae9f71bba55aa38060e897b45ce43542b52cf2bde79031962d115`. Re-review any contract change before enabling selection.
