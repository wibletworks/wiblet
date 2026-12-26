# 28 · Search, indexing and discovery

## What is built

**A visitor can search a site on this computer, with synthetic data.** [How to add it, what is found and its limits](../../internal/publishing/search.md). Everything below is the G0 proposal. Private search and command discovery are separate work and share nothing with this.

**This is an optional way for a site that Wiblet’s site program serves.** It doesn’t replace the static search proposed below. A site has to work on other servers too, so search in files alone is still required and still to be built.

This way has no Pagefind bundle and no script in the browser, because the pages of a site allow no scripts today. The site program makes the index from the pages of the live release and writes the results into the site’s own page.

| | Built, served | Static, still to build |
| --- | --- | --- |
| Without a script | Works | Needs a script for typing a question, and a list of pages without one |
| Belongs to one release | Always, as it comes from the bytes that are served. Nothing is stored that could go stale | Its files have to be named, checked and kept for each release |
| Private stage | The same check as any page | Each file of the index needs it too |
| New package | None | One, with its client |
| Static hosting or a CDN | **Doesn’t work.** It needs the site program | Works |
| Cost | Memory in the site program, and the first question waits for the index | More bytes for the visitor and a longer publish |

**Outstanding: search in an exported site.** Pagefind, or something equal to it, has to be made from the same approved pages, be pinned to that release by its digest, and go out and come back with it. What a developer writes, a form and a place for results, can serve both. It needs a script in the browser, so its content policy has to be decided for the page with results alone, never widened for every page. Until then an exported site has no working search.

**Also not built:** filters and facets, spelling mistakes, words that mean the same, a choice of which collections are searched, finding a page here that search engines are kept away from, a public API or a component, replaceable providers, and a list before publishing of what will be found. The visitor path of the first proof below was tried from import to answer with management stopped, but not with two languages in React pages, over static HTTP or with a cached client.

## The proposal

G0 proposal, not implementation. Builds on 01, 06–09, 13, 15, 20, 25–27. Goal: a visitor can find a show with management offline; a restricted editor cannot discover its private sponsor even through suggestions. An agent can find a permitted operation without receiving permission to execute it.

## Confirmed product decisions

- Support complete keyboard-driven command flows, including record selection, parameters and confirmation. Preserve all normal permission and approval checks.
- Reuse saved views in dashboards, website components, automations, APIs and agent workflows. Sharing grants no access. Public use requires a separately reviewed public projection; later private edits must not silently change a release.
- Provide optional, accessible, composable website SDK search components with full styling freedom and a lower-level API. No mandatory widget or script on sites that do not use search.

## Same vocabulary, separate audiences

| Surface | Authority | Default proposal |
| --- | --- | --- |
| Public site | Frozen eligible public release and locale | Opt-in static bundle, lazy browser search, no management calls |
| Admin | Current identity, site, space, scope and grants | PostgreSQL search with typed collection filters |
| Commands and installation manual | Permitted operation registry and installed versioned guides | Task aliases, object names, scoped descriptions and related actions |
| Live catalogue or member area | Approved public capability or authenticated endpoint | Optional provider; never put member-only fields in static files |

A bare install has private search and command discovery, no public widget, index, provider or analytics until chosen. Components, custom HTML and headless clients use the documented interface. Wiblet owns deployment bindings. A search box is optional, not a compulsory header. A public route can also be found via navigation without scripting. Static interactive search itself needs JS; offer a generated directory as a non-JS alternative. Server-backed forms can use GET when supported and appropriate.

## Public release pipeline

Declare searchable scopes at site or collection level. Specify eligible routes, field allowlist, extracted body, facets, language and result template. Default to canonical public pages in opted-in scopes, excluding redirects, errors, nonpublic variants and unlisted routes. Exclude SEO noindex by default but support deliberate independent local discovery for an otherwise public route. Neither rule is access control. Validate that the release itself contains no private data independent of search settings.

Generate an isolated staging tree of eligible documents from the approved candidate, not a crawl of management, the output root or live URLs. Include only approved public text, stable result IDs, route, title and selected metadata. Exclude navigation, repeated furniture, hidden values, scripts and unrelated variants. Extract semantic sections from bespoke HTML or explicit search regions; expose missing coverage for review. Never copy all CMS fields or trust a plugin assertion that a field is public. Treat terms, facet dictionaries, snippets and every downloadable shard as public. Keep previews authenticated, separate and never included in a public build. Verify with unique canaries, including a negative fixture with no marked pages.

Evaluate Pagefind against this staged input using its JS API and a Wiblet adapter. Its default indexing behaviour depends on whether any body marker is present; enforce inclusion before invoking the provider. Start with a full index rebuild on eligible changes; reuse the compiled website source. Measure this cost independently. Pin the index, client, route map, locale and provider settings by release. Check all referenced files before activation. Activate them with the reviewed website, roll them back together and retain prior generations for cached clients. Missing required index blocks release. Never silently point an old client at another generation. Takedown requires purge/retirement across retained artefacts, hosts and caches; already downloaded copies cannot be recalled.

## Private search and shortcuts

Use PostgreSQL weighted full text with GIN and scoped exact/prefix lookups. Evaluate pg_trgm on selected names for misspellings, not every body. Resolve permissions before ranking, counts, highlighting, facets, pagination, autocomplete and spelling. Only authorised field fragments may contribute to matches. Apply current grants at query and open; ignore stale document versions and revoked providers immediately. No private browser-wide index. Keep user recents out of shared storage and recheck them. If indexing trails saves show status and offer exact-record lookup. Rebuild beside the active generation, catch up to a durable event watermark and switch after verification. Reconcile deletion and grant changes during rebuild. Index is derived; restore from primary records.

Command palette groups navigation, content, media, docs and actions. Show stage/workspace and distinguish live, draft and history. Search never performs a change. Selecting a write opens its normal review or confirmation path. On mobile provide a labelled search entry. CLI/API/MCP expose the same scoped IDs and task descriptions. A saved view stores a typed filter, not records or authority; re-evaluate as viewer. Scope sensitive contacts and submissions to dedicated opt-in views, not global results by default. No raw query logging, third-party forwarding or session replay of private searches by default.

## Contract and replacement

Request: authorised scope, query, locale, typed filters, permitted sort and opaque cursor. Bind context server-side or to the public bundle. Result: stable ID, kind, safe title, permitted path or action reference, plain-text excerpt with highlight ranges, optional facets and next cursor. Keep provider markup out. Limit sizes and operators. Resolve routing through canonical records, not arbitrary plugin links. Exact identifier/title outranks title prefix, then body; support reviewed aliases and scoped boosts. Prefer deterministic tie-breaks. Language-aware tokenisation, diacritics and typo behaviour require fixtures. Scores and result order are not portable promises.

Providers declare support for filters, ordering, suggestions, languages, offline delivery and access constraints. Refuse incompatible bindings rather than drop a required filter. Limit initial third-party engines to reviewed public scopes. A provider sees queries as well as records; enabling remote search is a data disclosure decision. Keep private search local until equivalent authorisation can be proved. Build replacement in parallel, compare representative queries and pin the switch. Show unavailable separately from no matches. Never substitute stale stock for a live answer; reservation checks the authoritative store. Embeddings optional through plugins, not a core requirement.

## Independent draft review

Adopt both of Claude Sonnet’s clarifications. Embed a release-specific search base in each page (e.g. `/_search/<release-id>/`). A missing, corrupt or mismatched shard must show Search unavailable with a directory or navigation fallback, never zero results. Assert this in the rollback test. For private discovery scope lag indicators to visible work, make hidden and missing lookups indistinguishable, and build suggestion vocabulary only from authorised terms. Include these signals in the negative visibility test.

## Proof before acceptance

1. Static gallery: React and HTML pages, two languages, hidden draft, excluded page, private field and a menu repeated everywhere. Stop management, cold-load via static HTTP, search and open a result. Record bytes before interaction, first query transfer/time, index size and publish duration. Test non-JS directory, corrupt shard and cached client across rollback.
2. Private: two roles and a scoped agent. Compare outputs with a hidden record absent vs present, including typos, counts, exports and shared filters. Revoke permission mid-session and during rebuild. No private disclosure or action via search.
3. Replace the provider, test unavailable facets and stale inventory, confirm no undeclared remote queries. Disable a plugin and verify commands disappear while authorised archived documentation remains identifiable. No external account required for the reference path.

References: [Pagefind](https://pagefind.app/docs/), [indexing](https://pagefind.app/docs/indexing/), [PostgreSQL indexes](https://www.postgresql.org/docs/current/textsearch-indexes.html), [pg_trgm](https://www.postgresql.org/docs/current/pgtrgm.html).
