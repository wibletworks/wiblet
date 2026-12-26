# Private Test page review

This is a synthetic rehearsal for the [page audit and metadata operations](12-release-opportunities.md). Normal startup still needs trusted project, session and browser bindings. No customer release or external provider is used.

1. Open a private Test release with search disabled. The inventory names the release and lists findings and pages. Choose **Review description** or **Review title** for a page. A page can have a report without an editable field.
2. Compare links, canonical and listing advice, duplicate metadata and JSON-LD syntax. A broken link needs inspection in its source. No external addresses are fetched. A private Test page stays outside the sitemap.
3. Choose **Write an override** and **Save draft**. Check the draft revision. Reopen on conflict. The approved HTML stays unchanged. Use the regular Test preparation, independent review and publication workflow for a real release. The rehearsal substitutes synthetic approval records and local delivery switches.
4. Reopen the new release and check the saved HTML. To undo, inspect again and restore the previous value and mode against the latest revision. Review and publish the resulting Test candidate separately. Drafts can be shared, so the fixture uses isolated synthetic records.

## Host integration

[Project mapping](../../apps/server/src/seo/test-project.ts) accepts trusted rules for dedicated record fields pinned to a reviewed design. Verify approved content hashes, address and unique manifest ownership. Bind currentSchema to a locked current schema and draft address check, including the exact route, value and mode columns. Do not infer ownership from HTML. Ambiguous or absent mappings must disable editing. The renderer must escape text and implement these exact fields. The fixture implements one description override.

Supply this source and an offline browser to the existing installed Test runtime. [Owner operations](../../apps/server/src/seo/installed-seo.ts) require a server-authenticated person with matching sponsor, a current locked session, owner and release involvement, complete visibility and writable draft fields. Bind testOwnerSeo only inside that session. The [screen](../../apps/admin/connected/test-seo.tsx) consumes pages, audit, inspect and edit. Replace its token on any authority or release change. Provide the current field permission for mayEdit and refetch inventory for cursor changes. Shared HTTP and Workbench navigation registration remain pending. The existing installed Full Owner route uses the same registered services. Legacy grants gain nothing.

Run the [rehearsal](../../apps/server/browser/test-seo.rehearsal.ts) using the offline Chromium variables in the [reader guide](12-approved-pages-store.md).

```sh
node --test apps/server/browser/test-seo.rehearsal.ts
WIBLET_SEO_INSTALLED=1 node --test apps/server/browser/test-seo.rehearsal.ts
```

The first run exercises the operations via the shared dispatcher, a real detached parser, Workbench and local delivery files. The second also exercises installedCall and its reviewed guide inventory. Both use SQL and authority doubles. Temporary Test files are removed at teardown. Database locking, real approval signatures, issuer and live HTTP authentication require separate verification.

Redirect rules, robots response verification and structured-data relationship validation remain outside this report. Search traffic and inspection need a verified property. Competitor rankings, links and keyword volumes need authorized data providers. No estimates stand in for these measurements.

## Allocated PostgreSQL verification

The [trusted Test provider](../../apps/server/src/seo/postgres-test.ts) accepts a Test publishing configuration, independent reviewed design hash, field rules, cancellation signal, current installation lease check and a scoped transactional read receipt writer. Pass the result of `privateTestRegistration(project).runtime(browser)` as the optional `seo` property of the stage driver’s start options. Use its `owner` method with the authenticated session, installation drafts pool and detached parser. These inputs belong to the supervisor. No request can register a project. Normal startup has no default registration.

This profile allows fixed project records with primitive values and no linked content, parts or collections. It checks site ownership, active agent lineage where applicable, the complete released field set against the reader and sponsor, and the Test destination. The rule’s route is the immutable physical ID from drafts.site_drafts, while draft is the site-local record name. The schema lock and physical draft lock precede address and mode checks. A move, replaced mapping or changed design requires a new review. A person’s immutable draft edit records the request key and digest in its operation ID. Agent receipts remain in seo_edits, whose actor must reference a delegation. No migration or permission widening is needed.

Only the coordinator’s disposable private Test installation may run the [verification driver](../../apps/server/browser/test-seo-postgres.ts). It has no executable startup. Provision the [synthetic design](../../apps/server/browser/test-seo-design.ts) with four text fields and a single approved home record. Set title to Gallery, address to /, choice to inherit and summary to null. Use the description rule for home at / with summary, choice and address as its columns. Start with an approved and activated Test release on a loopback destination, a current owner session and an issued Full Owner agent.

Call verifyTestSeo in process with the allocated pool, settings, active project lease, browser, identities and independent review port. The port must obtain actual approval through the normal workflow and return only after that approval is recorded. The driver checks the candidate again and calls the Test activation gateway. It verifies same-key replay, stale revision refusal, matching MCP and owner evidence, unchanged approved HTML before activation, changed description after activation, agent undo and a second approved release restoring the original description and link graph. Stop on any failure. Reconcile the live pointer, candidate, receipt and draft before a retry. Do not substitute the offline switch for review. Retain evidence and dispose of the allocated fixture through the stage driver.

The PostgreSQL run needs a separate allocation. The browser rehearsal uses doubles and cannot certify database permissions, concurrency or independent approval. No live search property, traffic or ranking provider is configured.

For integration, import `verifyTestSeo` and `TestSeoAllocation` from the verification driver. Pass a supervisor-held allocation with scope `disposable-private-test`, the project, drafts pool, owner session, browser, issued agent, installed settings, reviewer actor ID and review callback. The callback receives the frozen candidate. Present it to the named independent supervisor and wait for their approval via the ordinary Test gateway. Require an independent Test policy throughout. Before each activation the driver checks the latest PostgreSQL approval against the named reviewer, candidate digest, policy and contributors. After activation it checks the recorded approval ID. Missing approval stops the run.
