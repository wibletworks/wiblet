# Reading the pages a stage serves

This is an unmounted integration for the [approved pages contract](12-approved-pages.md). There is no navigation entry, registered tool or live endpoint in this change.

## Reading a report

The [Workbench view](../../apps/admin/connected/seo-pages.tsx) names the stage and release. Its totals cover the release. **To fix** shows pages with findings in the current set. Open a finding with Enter or click it for a suggested check. For example, an image without alternative text needs a decision about its purpose. A decorative image may need empty alternative text. No change is made here.

**Pages** shows saved titles and descriptions, approved local preferred addresses, links between pages and the number of steps from Home. Unknown depth can mean Home was absent. The listing filter describes observed restrictions. No block observed gives no assurance of indexing. A missing verified local address can mean an external or ambiguous canonical.

Search matches literal text in a path, label or title. Both filters apply to the set on screen. **Next set** needs a parent callback to request the next cursor. Each new answer starts with fresh filters. Empty results in this set say nothing about later sets. These checks cover saved HTML only. They do not measure ranking, rendered JavaScript, accessibility conformance or performance.

## Integration boundary

The [store](../../apps/server/src/seo/approved-pages-store.ts) runs the existing service in one Host transaction. Supply a trusted principal and registered scope separately from the body. The central owner must supply all of the following before mounting.

- Bind the installation, site and destination to the database and delivery reader. Use releaseStagePolicy with the trusted folder. Never accept a client folder or return stage credentials.
- Bind authorize to current session or OAuth authority for the exact revision of seo.release.pages, resource, stage, restrictions, sponsor, complete metadata and approved history. Return a stable grant epoch only while allowed. A person sponsors themselves. A delegated reader also needs a live whole-site delegation for this sponsor, private access on a private stage and current sponsor participation. A stage role alone is insufficient. No existing key or operation changes.
- Bind clear to the same transaction and approved bundle. Use the release gateway’s current visibility rules, including sponsor access to every hidden field and linked target and the actor’s complete delegated scope. Recompute on each check. A partial grant cannot yield a partial report.
- Hold authority, policy, delivery and the authenticated response boundary through commit and disclosure. The store locks the delegation and destination for reading and samples current state again. Sampling cannot prevent an independent writer or session expiry after the final check. A host without this hold must refuse. Bind record to the same transaction and existing scoped receipt mechanism. Do not store page text. Discard the answer if commit fails.
- Supply the detached, request-blocked parser described in the contract. The transaction and lock timeouts are seven and three seconds respectively. Enforce host cancellation and measure contention before enabling the reader. Large files held outside releases.files, legacy destinations without explicit terms, unknown terms and changes of policy since approval are unsupported.

The store compares the serving pointer with the latest recorded activation, approved candidate, digest, origin, policy and manifest. It checks stored file presence and verifies each distinct page’s bytes before parsing. Withdrawal during parsing suppresses the report. Withdrawal after a receipt aborts the transaction. This path cannot publish, reconcile a switch, repair history or write page content.

Bind both POST /api/release/seo-pages and seo_release_pages_v1 to the same authorized service through approvedPagesReaders. Keep responses private and uncached. The [display type](../../apps/admin/connected/seo-page-window.ts) consumes a subset of the success response. A trusted parent must bind each request to a unique local token, invalidate it on any session, site, stage, grant or window change and discard stale results immediately. Never derive authority from that token.

The first-slice /api/release/seo dispatcher accepts a destination and returns a different report. Its address and words fields can contain unverified text. Do not pass that report to the view, expose its raw findings through the tool or fetch it in a second transaction to establish authority. The compatibility rehearsal compares the shared fields through its real dispatcher with a synthetic people adapter when that patch is present. Shared routing and registration remain with the central owner.

## Evidence required before enabling

Run the [focused rehearsal](../../apps/server/browser/seo-pages-store.rehearsal.ts) from the repository root with Node 24, WIBLET_PLAYWRIGHT pointing to an installed Playwright package parent and WIBLET_AUDIT_CHROMIUM pointing to the local executable.

```sh
node --test apps/server/browser/seo-pages-store.rehearsal.ts apps/server/browser/approved-pages.rehearsal.ts
```

The SQL and delivery doubles exercise success, scope rejection, drift, withdrawal and simulated rollback. Offline Chromium exercises the detached parser, finding detail, filters, inert text and stale result handling. Optional projection tests require the corresponding sources. Before mounting, separately verify real PostgreSQL permissions, lock ordering, timeout, expiry and rollback, private visibility, delivery switches, registered OAuth and human parity, session invalidation, cursor navigation, responsive layout and assistive technology in the Workbench shell.
