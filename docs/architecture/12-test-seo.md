# Private Test page review

This is a synthetic rehearsal for the [page audit and metadata operations](12-release-opportunities.md). Normal startup still needs trusted project, session and browser bindings. No customer release or external provider is used.

1. Open a private Test release with search disabled. The inventory names the release and lists findings and pages. Choose **Review description** or **Review title** for a page. A page can have a report without an editable field.
2. Compare links, canonical and listing advice, duplicate metadata and JSON-LD syntax. A broken link needs inspection in its source. No external addresses are fetched. A private Test page stays outside the sitemap.
3. Choose **Write an override** and **Save draft**. Check the draft revision. Reopen on conflict. The approved HTML stays unchanged. Use the regular Test preparation, independent review and publication workflow for a real release. The offline browser rehearsal substitutes synthetic approval records and local delivery switches.
4. Reopen the new release and check the saved HTML. To undo, inspect again and restore the previous value and mode against the latest revision. Review and publish the resulting Test candidate separately. Drafts can be shared, so the fixture uses isolated synthetic records.

## Host integration

[Project mapping](../../apps/server/src/seo/test-project.ts) accepts trusted rules for dedicated record fields pinned to a reviewed design. Verify approved content hashes, address and unique manifest ownership. Bind currentSchema to a locked current schema and draft address check, including the exact route, value and mode columns. Do not infer ownership from HTML. Ambiguous or absent mappings must disable editing. The renderer must escape text and implement these exact fields. The fixture implements one description override.

Supply this source and an offline browser to the existing installed Test runtime. [Owner operations](../../apps/server/src/seo/installed-seo.ts) require a server-authenticated person with matching sponsor, a current locked session, owner and release involvement, complete visibility and writable draft fields. Bind testOwnerSeo only inside that session. The [screen](../../apps/admin/connected/test-seo.tsx) consumes pages, audit, inspect, edit and siteAudit. Replace its token on any authority or release change. Provide the current field permission for mayEdit and refetch inventory for cursor changes. The Workbench lists **SEO** once the server [offers it](#what-the-server-offers). The [adapter](../../apps/server/src/seo/human-pages.ts) for that is here. The installed router mounts all five requests together when the supervisor supplies a private Test release and offline browser under strict sessions. The menu stays hidden without a current owner session and approved delivery. Forms checks its own menu independently. The installed dispatcher uses the same registered services for an eligible private Test agent. Legacy grants gain nothing.

Run the [rehearsal](../../apps/server/browser/test-seo.rehearsal.ts) using the offline Chromium variables in the [reader guide](12-approved-pages-store.md).

```sh
node --test apps/server/browser/test-seo.rehearsal.ts
WIBLET_SEO_INSTALLED=1 node --test apps/server/browser/test-seo.rehearsal.ts
```

The first run exercises the operations via the shared dispatcher, a real detached parser, Workbench and local delivery files. The second also exercises installedCall and its reviewed guide inventory. Both use SQL and authority doubles. Temporary Test files are removed at teardown. Database locking, real approval signatures, issuer and live HTTP authentication require separate verification.

Redirect rules, robots response verification and structured-data relationship validation remain outside this report. Search traffic and inspection need a verified property. Competitor rankings, links and keyword volumes need authorized data providers. No estimates stand in for these measurements.

## Open it from the Workbench

Choose **SEO**, under **Site** in the sidebar, once your server offers it. It opens the page checks of the release on Test. **Next set** and **Back to the first set** go through them. You can review a title or description on every page and save only where your access covers that field.

**The page checks aren’t available** means that the release or your access changed, or that there was no answer. The report is gone, and nothing on the site was changed. **Try again** starts with nothing from before. After a save without an answer, inspect the field again before you repeat it. **SEO isn’t available to you now** is what its address says to someone the server doesn’t offer it to.

### What the server offers

`GET /api/installation` may have a `testTools` field, whose [common rules](../plugins/workbench-forms.md#what-the-server-offers) are those of Forms. For the page checks it has

```json
{"v": 1, "actor": "<this session’s actor>", "seo": {"revision": "<64 lowercase hexadecimal digits>", "installation": "example", "release": "t-1", "fields": [{"path": "/", "field": "description"}]}}
```

- Send it only to a session that can use all five addresses now. `fields` names what this person may edit, at most 400. It may be empty. It only decides where an editor is shown.
- The revision is new with another release, approval, session or authority, and with each run of the server. **Saving a draft doesn’t change it**, or the report would close while someone is working in it. `fields` can change under the same one, and is looked up again after a minute.
- `POST /api/release/seo-pages`, `/api/seo/audit`, `/api/seo/inspect`, `/api/seo/edit` and `/api/seo/site-audit` have the input of the same action of the [owner operations](../../apps/server/src/seo/installed-seo.ts) as their JSON body, and its result as the reply. The `x-seo-revision` header has the revision.
- Reply 401 when the session is over, 403 when the revision or access isn’t current, and `cache-control: no-store` always. The [client](../../apps/admin/connected/seo-transport.ts) gives up after 20 seconds or 16 MiB, follows no redirect and never sends anything twice.
- `humanSeo` takes the installed Test stage’s own `SeoReview`, the drafts pool and the installation. `offer(session)` gives `seo` above. `humanSeoRequest` answers the five addresses from the request as it came, the router’s own origin and a body of at most `SEO_BODY` bytes. Mount both only for strict sessions. A session that is over is thrown as `SignedOut`.
- The person, scope and release come from the held session and the served release. The person is their own sponsor. What was sent is only ever compared with them. The pages use the same registered service and [store](12-approved-pages-store.md) as before, in one transaction, and an offer leaves no receipt.
- One failed look at the installation leaves the report open, because it is about a fixed release and each action is checked again. A changed or missing offer closes it.

With `WIBLET_PLAYWRIGHT` set as in [Run the checks](../../CONTRIBUTING.md#run-the-checks), from the root run

```sh
pnpm --filter @wiblet-internal/admin exec node --import tsx --test test/test-tools.test.ts test/seo-transport.test.ts browser/installed-tools.check.ts
```

[The check](../../apps/admin/browser/installed-tools.check.ts) opens the real Workbench over a stand-in server with invented replies. It reads a report, checks the whole site and saves a description by keyboard, changes the release, refuses a request and looks at 320 pixels. It says nothing about a real session, grant or database. The next check does. Reverting the mount takes SEO out of the sidebar and changes no draft.

With [the database image](../setup.md#start-it-with-node) loaded, `node --test apps/server/test/human-pages.test.ts` runs the [adapter](../../apps/server/test/human-pages.test.ts) over real PostgreSQL, sessions and approved releases. It covers someone who isn’t an owner, another session, a wrong origin or revision, a changed scope, a saved draft, the next release, a lost site and an ended session. Its page parser is a stand-in.

## Allocated PostgreSQL verification

The [trusted Test provider](../../apps/server/src/seo/postgres-test.ts) accepts a Test publishing configuration, independent reviewed design hash, field rules, cancellation signal, current installation lease check and a scoped transactional read receipt writer. Pass the result of `privateTestRegistration(project).runtime(browser)` as the optional `seo` property of the stage driver’s start options. Use its `owner` method with the authenticated session, installation drafts pool and detached parser. These inputs belong to the supervisor. No request can register a project. Normal startup has no default registration.

This profile allows fixed project records with primitive values and no linked content, parts or collections. It checks site ownership, active agent lineage where applicable, the complete released field set against the reader and sponsor, and the Test destination. The rule’s route is the immutable physical ID from drafts.site_drafts, while draft is the site-local record name. The schema lock and physical draft lock precede address and mode checks. A move, replaced mapping or changed design requires a new review. A person’s immutable draft edit records the request key and digest in its operation ID. Agent receipts remain in seo_edits, whose actor must reference a delegation. No migration or permission widening is needed.

Only the coordinator’s disposable private Test installation may run the [verification driver](../../apps/server/browser/test-seo-postgres.ts). It has no executable startup. Provision the [synthetic design](../../apps/server/browser/test-seo-design.ts) with four text fields and a single approved home record. Set title to Gallery, address to /, choice to inherit and summary to null. Use the description rule for home at / with summary, choice and address as its columns. Start with an approved and activated Test release on a loopback destination, a current owner session and an agent explicitly enrolled through the [private Test issuer](../../apps/server/src/mcp/owner-enrolment.md).

Call verifyTestSeo in process with the allocated pool, settings, active project lease, browser, identities and independent review port. The port must obtain actual approval through the normal workflow and return only after that approval is recorded. The driver checks the candidate again and calls the Test activation gateway. It verifies same-key replay, stale revision refusal, matching MCP and owner evidence, unchanged approved HTML before activation, changed description after activation, agent undo and a second approved release restoring the original description and link graph. Stop on any failure. Reconcile the live pointer, candidate, receipt and draft before a retry. Do not substitute the offline switch for review. Retain evidence and dispose of the allocated fixture through the stage driver.

The PostgreSQL run needs a separate allocation. The browser rehearsal uses doubles and cannot certify database permissions, concurrency or independent approval. No live search property, traffic or ranking provider is configured.

For integration, import `verifyTestSeo` and `TestSeoAllocation` from the verification driver. Pass a supervisor-held allocation with scope `disposable-private-test`, the project, drafts pool, owner session, browser, issued agent, installed settings, reviewer actor ID and review callback. The callback receives the frozen candidate. Present it to the named independent supervisor and wait for their approval via the ordinary Test gateway. Require an independent Test policy throughout. Before each activation the driver checks the latest PostgreSQL approval against the named reviewer, candidate digest, policy and contributors. After activation it checks the recorded approval ID. Missing approval stops the run.

## Observed private Test publication and undo

The supervisor reported exit code 0 for tree `6dfb8d7765925738edc1d359431ed07395a7e089` with a disposable PostgreSQL 17 instance. The separately supplied supervisor had SHA-256 `813f71cdd8754db31b539774ab206a65277c6af180386d07f6fdc170d2cd2c77`. The run used synthetic accounts, one mapped Home description and a private Test destination with search disabled.

The independent operator made four decisions in order. They approved the baseline candidate, authorized one hour of private Test client access, approved the override candidate and approved the undo candidate. Each publication required the displayed candidate ID and digest. A separately authenticated reviewer approved through the release gateway. The editor activated each approved candidate. The client grant carried owner-equivalent rights within this Test scope, broader than the three SEO operations exercised. Installation-wide Full Owner remained disabled.

| Test release | Approved Home description | Bundle SHA-256 prefix |
| --- | --- | --- |
| t1 | Inherited “Current exhibition” | `1336344a` |
| t2 | Synthetic override | `ac6fa93e` |
| t3 | Inherited “Current exhibition” again at draft revision 3 | `1336344a` |

The supervisor compared the full restored bundle digest with the baseline, `1336344a033c95ddae226d720c6e7798dd0e4ae41630eaae05da8efdb72f6d73`. Undo created a new approved release and preserved the revision history.

The owner service read the inventory and saved the override. Repeating the same save returned the same result. An agent edit against the old revision returned a conflict. The approved audit stayed unchanged until activation. The installed dispatcher matched owner results for `seo_release_opportunities_v1` and `seo_metadata_inspect_v1`. The agent used `seo_metadata_edit_v1` to restore inheritance. The final audit matched the original description, link graph and structured data. The supervisor withdrew the client approval, checked that the issuer no longer resolved the grant and reported container cleanup.

This run exercised the installed dispatcher in process. Network OAuth, normal startup, browser navigation, concurrent writers and later train revisions still need separate checks. No public deployment, external crawl, verified search property, paid data provider, ranking or traffic measurement was involved.
