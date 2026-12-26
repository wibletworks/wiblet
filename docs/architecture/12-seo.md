# 12 · SEO and discoverability

G0 · Accepted product direction, 22/12/2026. Implementation and proof pending. · [Publishing](08-publishing.md) · [Media](11-media.md) · [Rendering](06-rendering.md)

**Make the safe path automatic and the exceptions visible.** Core owns URL identity, HTML metadata, indexing policy, internal link checks, sitemaps, redirects and release comparisons. Optional providers supply search performance reports and specialist analysis. No analytics account, agent, browser JavaScript or Bridge required for baseline public SEO.

See the [offline technical audit](12-technical-audit.md) for the synthetic candidate report, limits and proposed MCP read.

## Editor experience

An editor opens Search & sharing on a bespoke page, a template-backed page or a routed entry. Show the resolved title, description, URL, canonical, indexing intent, social image and structured data alongside the source of each value. Let the editor reset a field to inheritance. Distinguish a missing value from an intentional omission. Search and social cards are illustrative previews, not guarantees of snippets or ranking. Provide textual equivalents.

| Setting | Default | Exception |
|---|---|---|
| Title | Page title formatted by the template or collection pattern, then site fallback | Explicit search title replaces the whole result. Never append the site name twice. |
| Description | Approved summary when available | Write an override or omit it. Do not manufacture filler or enforce a character quota. |
| Canonical | Absolute preferred URL from the released route and verified destination | Confirm a deliberate alternate target. Cross-domain needs explicit approval, not an arbitrary request host. |
| Sharing | Resolved title and description, contextual image then site fallback | Override Open Graph and card metadata separately; use public, release-pinned media with accessible descriptions. |
| Search visibility | Public canonical content eligible by default | Public but excluded, or access-controlled. These are different decisions. |

Site defaults → collection defaults → template or bespoke design declarations → explicit page values, with a single final renderer. Deployment privacy and access policy always win. Plugins contribute typed metadata, not duplicate head tags. Reject competing owners. Show affected pages before accepting a shared pattern change. A custom page with no CMS fields still has route and SEO settings. Headless clients receive the same resolved contract but must verify their delivered HTML separately.

## Worked release: moving an exhibition

The editor changes `/shows/after-hours/` to `/exhibitions/after-hours/`. The stable page ID is unchanged. Show affected links, prior aliases, social preview, sitemap differences and the old URL’s proposed destination. Include the redirect in the same candidate, never as an independent background change.

1. Apply the site’s host, path case, slash and query policy consistently. Preserve meaningful filters and pagination; remove only known tracking parameters from canonical identity. Reject ambiguous route ownership. Update ID-based links. Report literal links in custom HTML, CSS or plugin output for review.
2. For a permanent move, propose a single server-side 301 or 308 to the final public destination. Flatten earlier redirects. Use temporary redirects only for temporary moves. Keep redirect rules separate from API and form routes. Never redirect every missing page to Home.
3. Expect old URL → one redirect → new URL returning 200. Check the new canonical, internal links, social URL, breadcrumb and sitemap agree. Remove the old sitemap entry. Unknown URLs return 404; deliberate retirement can use 410 where supported. An attractive error page with status 200 is still a failure.
4. On restore compare the retained route set against the full current URL and redirect inventory. Require an explicit disposition for each lost path. If preserving a URL needs changed output, freeze a new repair candidate instead of mutating an approved bundle. Inspect newly shared paths and any cached permanent redirects before reversing a move. Never blindly reverse a permanent redirect: a cached forward redirect could create a loop. Offer a compatibility route serving the restored content with one preferred canonical, or require a reviewed repair.

For a migration, import an authorised inventory of old public URLs, combine it with known links and map each to retained, redirected, intentionally retired or unresolved. Report coverage and unresolved paths before cutover. Test on the intended hosting profile. Preserve the redirect inventory across future releases.

## Technical delivery

- Emit meaningful headings, links, language, title, canonical and relevant structured data in initial HTML. Keep essential facts available without hydrating an island. Do not serve a special search-engine version. Review responsive images, layout stability and script costs; distinguish lab checks from optional field measurements.
- Use approved, visible data for JSON-LD. Start with a small set of typed mappings such as BreadcrumbList and Event where the page qualifies. Escape output safely. Validate syntax and relationships separately from search feature eligibility. If stock or event status cannot be kept current, omit volatile claims rather than freezing misleading values. No rating or review fabrication.
- Generate XML sitemaps only for preferred, public, indexable successful routes. Omit alternate duplicates, redirects, private paths, errors and excluded pages. Use lastmod only for known significant changes, not every redeploy. Emit reciprocal locale alternates only for actual published equivalents.
- Keep preview and test behind authentication, including aliases and media. Apply noindex as defence in depth, never as access control. Public excluded pages must remain crawlable for a crawler to see noindex. Do not confuse robots.txt with removal or privacy. Inspect both HTML and HTTP headers.
- Static export includes HTML, public assets, sitemap, robots policy and a separate host rules manifest. Validate redirect, header and status support; a file in a ZIP does not configure a server. Block incompatible managed activation. For manual exports give the recipient installation steps and mark live checks unverified until observed.

## Release review and monitoring

**Block** leaked drafts, unapproved loss of indexability, invalid required canonicals, redirect loops, target mismatch, missing mandatory host rules and broken required outputs. A page-level override cannot undo a private stage. A deliberate site-wide exclusion is a separate privileged, audited policy decision. **Warn** on orphan pages, duplicate descriptions, missing optional metadata, broken noncritical links, unresolved migration paths and performance regressions. Show evidence, affected URL, owner, corrective action and permitted exceptions. Avoid a single opaque SEO score.

Before approval compare the candidate with the active release, including site-wide rules and indirect changes. Inspect actual output with scripts disabled. A protected preview checks intended public metadata without exposing it. After activation probe the public target for the exact release, redirects, status, headers and asset reachability. A failed check means active but unverified, not success. A later rollback needs the normal approval and compatibility checks.

Under [Full Owner and Never expires](../specification.md#full-owner-and-never-expires) expose every owner read, proposal, application and review through API and MCP. Broad redirect or indexing changes need the same explicit review and any independent approval required by site policy for an owner. Keep proposal-only grants limited. Optional Search Console integrations can report observations separately from declared intent. Never claim an instant crawl, removal, ranking or guaranteed rich result.

**Claude review:** pin the verified public origin and indexing policy per target before approval. Recheck at activation and block drift. Verify canonical URLs, social assets, sitemap, robots.txt and response headers on the destination itself. Never copy a test host’s search restrictions into production. Restore review includes newer links and redirects.

## Sharing and machine-readable content

Sites can supply custom social image templates. Inherit from site to design, with a page override. Preview the actual generated card and its description. Pin fonts, design, public fields and media to the candidate and export the result as a static asset. A failed optional render uses the reviewed public fallback with a warning; never silently substitute after approval.

AI discoverability is opt-in. Offer crawler policy, public Markdown equivalents and an optional `llms.txt` index. Generate only from approved, public, indexable canonical content, never raw records or private fields. Link back to the HTML original. Remove stale representations and index entries on exclusion or withdrawal. Explain that crawler preferences cannot enforce access or guarantee inclusion, citation or training behaviour.

## Site health between releases

Core includes a native audit of the managed site. Run against the local release before publishing, then optionally schedule checks against its verified public origin. Enforce request and time limits, stay within approved routes and assets, send no credentials and never submit forms. Report off-site links separately; external link checks need an explicitly enabled provider. Check missing images, broken internal links, indexability drift, certificate expiry and comparable performance trends. Search performance data stays in optional plugins.

Show the affected page, last successful check, evidence and a link to the owning field or design. Group repeat alerts, report incomplete coverage as unknown and confirm recovery. Scheduled findings never edit or publish. Let administrators tighten advisory preflight checks or set warning thresholds; core safety blocks cannot be waived.

**Review outcome:** Adopted Claude’s cache and freshness safeguards. Pin alternative formats to the candidate. For Markdown, require a canonical `Link` header pointing to HTML and `X-Robots-Tag: noindex` to avoid a competing search result. Verify host support before enabling. Withdrawal stops future delivery from controlled endpoints, not copies already cached by others. Key findings by release and verified origin. Mark prior evidence stale when either changes.

## Proof before implementation sign-off

G1: inspect a bespoke fixture or coded gallery route with scripts off. Compare title, canonical, visible copy and status against the approved snapshot. Change the draft after freeze and verify no leakage. Later: test the move above, a redirect loop, a production noindex header, a private social image, an intentional exclusion and an unsupported static host. Verify rollback with a cached old redirect. Also simulate withdrawal of a page with a generated card and Markdown, a changed origin during a scheduled check and an interrupted audit. Confirm no stale output in the new export and no false healthy status. No live crawler or third-party account needed for these checks.

## Reference guidance

Google Search Central: [canonicalisation](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls), [redirects](https://developers.google.com/search/docs/crawling-indexing/301-redirects), [noindex](https://developers.google.com/search/docs/crawling-indexing/block-indexing), [sitemaps](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap), [structured data](https://developers.google.com/search/docs/appearance/structured-data/sd-policies). Release gates are Wiblet proposals, not search engine requirements.
