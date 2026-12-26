# The manual beside an installation

The [installation manual contract](../../docs/architecture/20a-installation-docs.md) calls for one local, version-aware manual. The native reader is intended to be **`SERVERURL.TLD/docs`, on the same origin and admin server as the Workbench**. It does not need its own service, port, Docusaurus rebuild, public deployment or outside search.

The installed admin launcher serves the seven core guides for signed-in users. The fixed example server does not mount them. [The route](src/installation-manual-reader.ts) accepts a read-only projection of an installation's verified catalogue. It takes no installation data from its own filesystem, makes no changes to an installation and gives nobody a new right.

## Read it

| Address (GET or HEAD) | What the reader returns |
| --- | --- |
| `/docs` | Semantic HTML with a search form and only the matching, permitted topic summaries |
| `/docs?q=quote` | Search the permitted current manual without knowing a provider name |
| `/docs/topic?id=example/forms/use/en` | A stable qualified topic, its approved version, context, readable blocks, attachments and related guides |
| `/docs/api/search?q=quote` | The same search results as JSON, including the permitted match count, not a downloadable index |
| `/docs/api/describe?id=example/forms/use/en` | Current visible topic metadata and guide digest |
| `/docs/api/read?id=example/forms/use/en` | One permitted topic's metadata, safe text blocks and stable references |
| `/docs/api/related?id=example/forms/use/en` | Its currently permitted related topics |
| `/docs/asset?id=example/forms/use/en&asset=notice-example` | A verified, approved local text attachment, downloaded rather than run or opened as HTML |

The IDs above are synthetic. Search groups the visible results by source. Try a topic ID, operation name, version or a phrase from the guide. Use the topic digest from search or describe as the optional `digest` query parameter on read or related. A changed permitted topic returns 409. An absent or hidden topic returns 404 even with an old digest. Omitting the digest keeps ordinary direct links on the current topic. The host may default to the current screen, stage and language, or choose another authorised reading preference. A link preserves the host's approved stage, language and audience. An opaque receipt handle can retain the exact older release guide; a prepared version is explicitly labelled, never shown as active. A request supplies only preferences: `stage`, `locale`, `audience`, `receipt` and `pending=1` if authorised. It cannot supply a site, grant, package digest or release digest. The reader displays the exact applicable version and state. It never falls back to a latest online guide, follows a remote link, or invokes a contract.

Rendering is intentionally unstyled so the reading contract can be compared with the existing design library separately. It emits semantic headings, paragraphs, lists, escaped code blocks and ordinary local links. There is no executable Markdown, raw HTML, script, remote resource or browser index. Contract IDs are text references, not buttons to act. Attachments come from the catalogue's verified bytes, are checked against the approved digest again, and are sent with `attachment` and `nosniff`. Query length is at most 160 characters, with 50 result hits, a 240-character snippet, a topic ID of at most 240 characters and a 65,536-byte text attachment. The reader also caps its own projection and response size.

## Mounting seam

[The admin server](src/serve.ts) already knows the configured origin and uses `identity.current(...)` to recheck the signed-in session. Its [session host](src/database.ts) holds the session while a transaction performs a permitted read. The reader is intended to be called from that same request dispatcher, **after the existing host check and before the Workbench fallback and the general non-GET origin check** (the reader handles GET and HEAD itself):

```ts
// In the existing admin server's request dispatcher, once the reviewed host is wired:
if (await installationManual(req, res, origin, manualHost)) return;
```

The host's `withManual(req, selection, read)` authenticates the current request, verifies present site/stage and audience access, resolves any receipt handle to its authorised exact release binding, and captures the one verified catalogue snapshot and its current grants. It calls the synchronous `read` callback with that catalogue and the **host-derived** context and canonical approved selection. The callback produces a response, not an action; the host returns it only when the authorised read has completed. This keeps the choice of active provider, local guide revision, pending version and receipt binding at the host, not in a query parameter. The production adapter still needs to use the actual identity/session transaction and registry, and deal with a claimed installation that has not imported a site yet (core guidance only). It must not retain an authorised context across requests.

The [route's public read projection](src/installation-manual-reader.ts) matches the catalogue's summary, safe block, search and asset shape without owning its storage/policy. Every GET or HEAD, including a stale direct link, related list or attachment, opens a fresh authorised read. The server refuses a foreign host/origin, duplicates and extra query keys, and all other verbs. Missing or forbidden topics return the same 404. A signed-out request gets 401 without a public manual shell. No 304 or validator may reuse private text, and every response has private no-store, no referrer, same-origin resource policy and a restrictive content policy. Revocation protects subsequent requests; it cannot erase material a reader already saw.

Search is disposable. Its failure shows neutral recovery instructions, not old snippets, and a permitted direct topic remains readable. Disabled and quarantined plugins rely on the catalogue's trusted core recovery selection; the reader never tries to recover their content itself. An unavailable or unverified snapshot returns a generic failure without revealing host errors or changing the installation.

## Synthetic rehearsal

From the repository root with Node 24:

```sh
pnpm install --offline --frozen-lockfile --ignore-scripts
node --test apps/server/test/installation-manual-reader.test.ts
pnpm typecheck
```

[The rehearsal](test/installation-manual-reader.test.ts) opens an ephemeral loopback listener and uses synthetic session and catalogue projections only. It checks current stage/provider switching at the same URL without restarting, retained receipt and prepared-version labels, access loss on direct reads/search/related/assets, search outage, bad attachment digest, host-safe disable/quarantine, and an unverified snapshot. It checks the actual HTTP responses, including signed-out pages, origin/method/query refusal, no-store, CSP, attachment disposition and escaped script-shaped code. It also verifies that extra host fields in a projection never enter the response. That transport rehearsal alone does not run the catalogue's activation or persistence rules.

A second [composition rehearsal](test/installation-manual-composition.test.ts) uses the actual private catalogue, verified package store, packaged manual manifests and trusted pointer changes. It copies invented Forms and email-provider guides into a disposable store, moves only Test, switches the selected provider, preserves the exact retained receipt and local revision, rolls back without restoring a revoked grant, refuses a revoked attachment and uses core recovery during closure. It shares the actual HTTP renderer, not a second manual implementation. Run it with `node --test apps/server/test/installation-manual-composition.test.ts`. No provider code or mail is run. Identity and provider selection remain synthetic host bindings; persistent activation/registry integration, actual login and revocation transactions, a phone session and the real admin mount still need evidence. Integrate those using the existing host and catalogue rather than adding another authentication mechanism.
