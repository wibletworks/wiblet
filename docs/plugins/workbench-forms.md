# Read submissions from several forms

On a supervised Test installation, the Workbench lists **Forms** only when the signed-in person has a [current menu grant](#what-the-server-offers). The first grant covers one witnessed form. Claiming the site, installing the package or enabling submissions alone leaves the menu hidden. This grant gives no MCP access.

## For the reader

Choose **Forms**, under **Visitors** in the sidebar. It is about **Test** only. The current first grant requires the enrolled owner session. The menu lists only the forms you may read. Choose a form, then a state such as **New** or **Open**. The first permitted tab opens by default. On a narrow screen use the menu button named for the current page. A missing count means the number is unknown. The same person may have different access on another stage.

Choose a submission to request its message. The list shows a local line number, form name, state and record version. Use the previous and next buttons within the selected tab or close the detail pane. A line number can change. Never use it to identify a submission in another list.

These are example addresses under the [Workbench entry](../../apps/server/src/serve.ts).

- `/workbench/#/plugins/forms?stage=test` opens the first permitted form.
- `/workbench/#/plugins/forms/one/enquiry?stage=test` opens Workshop enquiry.
- `/workbench/#/plugins/forms/one/question?tab=open&stage=test` opens the Open tab of Quick question.

Use the generated links. An address grants nothing. **Submissions unavailable** can mean that a record changed, the request failed or access ended. Return to Forms and open a fresh list. If it persists, ask the owner to check the form and Test rights without sending the visitor’s message. This view makes no changes.

**Forms isn’t available to you now** means that you have no access on Test at the moment, that the server couldn’t be reached, or that Forms didn’t answer. What was on screen is gone, and nothing was changed. With **Try again** you can ask at once. The Workbench also asks again by itself after 15 seconds, then one minute, then every five.

## For host and MCP implementers

The Form column and submission facts follow the smaller 3fd37edd prototype. The reader follows 93a12b68 for state tabs and separately checked messages. Use the [standard plugin parts](../../apps/admin/plugin-parts.md) and [navigation contract](../architecture/02b-plugin-navigation.md#people-and-agents). Keep the existing project dashboard separate. An unavailable native page must never fall back to a broader project query.

The [reader](../../apps/admin/connected/installed-forms-reader.ts) accepts the hash alone. Supply a stable host per signed-in person, site, Test stage, approved plugin pin, project revision and grant generation. Replace its revision and abort its withdrawal signal on change, sign-out, expiry or lost authority feed. The host must verify current authority before sending and before delivery. Its read function takes compact JSON and an abort signal. Limit bytes before decoding, reject redirects and caching, and never log answers or raw references. The component receives its transport from the host. Authentication stays with the ordinary Workbench session.

| Step | Human host request | MCP counterpart proposed in prototype 93a12b68 |
| --- | --- | --- |
| Discover | `{"v":1,"action":"menu","stage":"test"}` | Discover `plugin_forms_read_v1`, major 1, for the authorised form and verify its descriptor fingerprint. No discovery means no call. |
| List | `{"v":1,"stage":"test","action":"records","page":"one","thing":"question"}` | Same records request under that exact selection. |
| Open | Replace records with detail and append the selected opaque ref. | Require separate current detail authority, advertised detail support and the exact ref and positive version from the summary. Append both ref and version to the detail request. |

The menu must offer available `forms.read` version 1 with right `read` on each named form. The server checks each form, row and field before disclosing names, counts or records. A state tab narrows an already authorised result. Never combine other forms to filter after delivery. No all-forms page, settings, actions, export, visitor address, notes or extra answers are accepted.

Both interfaces require the same visibility checks. Follow [Full Owner and Never expires](../specification.md#full-owner-and-never-expires). Full Owner follows current owner permissions including installed plugins. Granular access stays within its scope. Neither lifetime nor discovery expands permissions. Bind agent and sponsor, site, stage, form, current descriptor and grants independently of human sessions. Recheck at delivery. Never turn a summary grant into detail access. Treat returned text as untrusted content. The scoped alpha has no callable Forms MCP read. This table documents the proposed pairing only.

A summary carries at most 25 distinct references with positive versions and state only. A detail adds just the message to one matching reference, version and state. Refuse a changed target, partial page, unknown tab, extra fields or a reply above 128 KiB. The reader does not page or truncate. A larger inbox requires a reviewed cursor contract.

## Offline evidence

With workspace dependencies and Node 24, from the root run

```sh
pnpm --filter @wiblet-internal/admin exec node --import tsx --test test/installed-forms-reader.test.ts test/installed-forms-view.test.tsx
```

Ten original reader and static rendering checks passed. The [reader tests](../../apps/admin/test/installed-forms-reader.test.ts) exercise two forms, tab selection, exact replies, crossed scopes and withdrawal. The [render test](../../apps/admin/test/installed-forms-view.test.tsx) checks links and escaped detail text outside the table. No persistent state needs cleanup. [Below](#check-it-in-a-browser) is the check of the mounted view. These checks alone do not exercise an installed server.

## Central owner integration contract

The [management adapter](../../apps/server/src/installed-forms-read.ts) accepts only same-origin cookie POST requests to `/api/plugins/forms/read`. The central router must supply its configured origin, the original request and its own bounded, strictly decoded JSON body (2048 bytes maximum), the ordinary identity service and drafts pool, and a trusted Test Bridge authority. Use formsDelivery with the real Node response. The installation inventory returns 401 for a missing session. The Forms read endpoint returns a generic 403 for refused access. Neither response is cached. Never return internal errors, retry a failed delivery, or write a second response after headers.

Bind the session using the existing management transaction and the opaque revision from `x-forms-revision` (64 lowercase hexadecimal digits). Independently resolve that revision against the session binding, actor, installation site, reviewed release, registration and live grants. Never echo the requested scope as proof. The exact package is wiblet-works/forms 1.1.1, digest `3fea2e6d39ebb402118eec70571c41c335d0af7847977817334847992f3d9a01`, recorded in the separate queue candidate at e529a069. Recheck the actual installed bytes and reviewed form definitions. Installation alone grants nothing.

The Bridge implementation of InstalledFormsAuthority.hold must keep the current Test registration, readable forms, allowed rows and fields locked through accept, response finish and audit. Return a one-use withdrawal signal. Resolve each form ID to its approved digest before selecting rows. Supply only complete, already authorised summaries for that form. A detail grant is separate and binds form, reference and version to a held selection. Filter before counting. No hidden counts, provider access, alerts, export or writes. At delivery recheck the actor and scope. If audit or commit fails after finish, bytes may already have reached the reader. Record uncertainty without replay.

For MCP, apply the same pin, selection, revision, field limits, audit and withdrawal checks to the independently authenticated agent and its delegation chain. Do not reuse a browser cookie or issue a browser revision to an agent. The MCP contract above remains proposed.

Run `node --test apps/server/test/installed-forms-read.test.ts` for the [offline checks](../../apps/server/test/installed-forms-read.test.ts). The [Bridge reader](../../apps/bridge/src/test-forms-reader.ts) and [restricted store](../../apps/bridge/src/test-read-store.ts) check the current session, grant, stage and permitted fields on every read.

### First supervised grant

After the Test switch, the [claimed Test supervisor](../../apps/server/src/claimed-test.ts) can request a separate, time-limited read decision. It binds the enrolled owner session and credential epoch to the selected package, current release, witnessed form and permitted menu, summary and detail projections. Its expiry must fit the live intake and plan and cannot exceed ten minutes. The [reader login](../../apps/bridge/src/first-reader.ts) uses a separate restricted connection. Withdrawal removes local access before the stored decision and login are retired. The first-install path refuses existing reader objects. Automatic reissue and renewal are unavailable.

A supervised PostgreSQL 17 rehearsal on an isolated Test site used the Workbench decoder with the actual HTTP routes. It returned one question summary without the private message and the selected detail through a separate request. Three committed delivery audits were observed. Another session for the same owner, extra site or private-field inputs and a withdrawn revision were refused. The extra site input checked request validation only. This run did not exercise a second authenticated site, browser rendering, email, MCP reads or the combined release build.

## Connect the Workbench client

The [Workbench’s own mount](../../apps/admin/connected/installed-tools.tsx) follows this contract, and any other has to as well. Create one [Forms slot](../../apps/admin/connected/installed-forms-slot.ts) for a trusted signed-in inventory entry with actor, revision, withdrawal signal, current predicate and lost-session callback. Use a new slot whenever the session, actor, site, approved Forms pin, Test release or grant changes. A missing revision leaves the item hidden. Abort on expiry, revocation or loss of the authority feed and close the old slot on disposal. The current predicate must reflect the same binding throughout.

Subscribe to the slot and read its snapshot with get. Show **Forms** at formsRoot only for a non-null snapshot. For a hash accepted by formsAt, pass that snapshot as host to InstalledFormsView with the current hash and Workbench navigation callback. Remove the item and view when the snapshot disappears. Refuse a direct link with no snapshot. The Workbench then says that Forms isn’t available, so that the address never opens another screen. Never retain previous rows during reauthorisation.

The [transport](../../apps/admin/connected/installed-forms-transport.ts) posts compact JSON with the ordinary same-origin session cookie and the opaque revision header. It refuses redirects, cacheable replies, invalid UTF-8, duplicate keys, non-success status and bodies above 128 KiB. Requests time out after eight seconds. A current 401 also invokes the host's signed-out path. A refusal or failed transport closes the slot. Cancelling just a previous route leaves a valid session usable. If access returns, obtain a new inventory and open the form again.

From the root run

```sh
pnpm --filter @wiblet-internal/admin exec node --import tsx --test test/installed-forms-reader.test.ts test/installed-forms-slot.test.ts test/installed-forms-transport.test.ts test/installed-forms-view.test.tsx test/plugin-navigation.test.ts
```

The 31 offline checks include [slot withdrawal](../../apps/admin/test/installed-forms-slot.test.ts), [bounded response handling](../../apps/admin/test/installed-forms-transport.test.ts) and a two-form static rendering exercise with denied and withdrawn detail access. Synthetic responses never leave the test process. The client has no authority to choose another stage or grant itself a field. No database, production service or actual endpoint was exercised.

### What the server offers

`GET /api/installation` may have one more field, `testTools`. The [router](../../apps/server/src/serve.ts) adds Forms only after validating the current held menu. A revision is a view identifier. It grants no permission by itself.

```json
{"v": 1, "actor": "<this session’s actor>", "forms": {"revision": "<64 lowercase hexadecimal digits>"}}
```

- Send it only when this session can use `POST /api/plugins/forms/read` with that revision now. Leave out `forms`, or all of `testTools`, for everyone else. It decides what is listed and proves nothing: the route checks every request by itself.
- `actor` has to be who is signed in. The Workbench ignores all of `testTools` for another actor, another `v` or a field it doesn’t know, and `forms` alone if it isn’t exactly as above. [The reader of it](../../apps/admin/connected/test-tools.ts) has the rules.
- The Bridge authority gives the revision through its optional `offer`, beside `hold` in [its contract](../../apps/server/src/installed-forms-read.ts). It gets the same subject as `hold` except for the revision, in a transaction that holds the session, while the reviewed package is held. It returns the revision that `hold` would accept now, or nothing. Without it Forms is never offered. It is asked about every four seconds for each open Workbench, so it has to be quick. A supervisor that wraps `hold` has to pass `offer` on as well.
- One tool that can’t say is left out, and the rest of the reply still comes. A session that is over ends the whole request.
- Give a new revision whenever the session, site, pin, release or grant changes. The Workbench reads the installation every four seconds while it is in view, and when someone comes back to the window. A changed or missing revision closes the old view before the next is drawn. So does a read without an answer, until one succeeds.
- An agent gets nothing from this field. Its own discovery is described [above](#for-host-and-mcp-implementers).

### Check it in a browser

With `WIBLET_PLAYWRIGHT` set as in [Run the checks](../../CONTRIBUTING.md#run-the-checks), from the root run

```sh
pnpm --filter @wiblet-internal/admin exec node --import tsx --test test/test-tools.test.ts browser/installed-tools.check.ts
```

[The check](../../apps/admin/browser/installed-tools.check.ts) opens the installation’s real Workbench over a stand-in server. It goes from the sidebar to a message by keyboard, reloads a submission’s address, takes the offer away, loses the server, refuses a session and looks at 320 pixels. Opening the form that Forms already shows replaces its list with one that looks the same, so the check waits for the first list to go before it presses a key in the next. Reverting the mount takes Forms out of the sidebar and changes nothing that is stored. `node --test apps/server/test/test-tools.test.ts` checks what the server says, with an invented authority.

## Find submissions and add a site view

**Offline source only.** In a connected host, choose a form and a state tab. **Search submissions** matches the form label, the displayed submission number or a version such as **Version 2**. Search runs locally on the visible tab. It never searches messages, names, email addresses or opaque references. Use **Clear the search** to restore the list. Changing address clears the search. No search text goes into the address or an operation.

A site developer can place a separate declaration in reviewed project source, for example `admin/forms.json`. Leave the installed plugin and its pin unchanged. This file needs a host binding. There is no automatic file loader.

```json
{
  "version": 1,
  "plugin": "forms",
  "pages": [{
    "version": 1,
    "id": "site.forms.followup",
    "title": "Follow-up",
    "right": "read",
    "read": "read",
    "blocks": [
      {"kind": "heading", "words": "Workshop requests"},
      {"kind": "table", "size": 10, "columns": [{"field": "form", "label": "Source form"}]}
    ]
  }]
}
```

Once bound, open **Follow-up** under the site's name or use `/workbench/#/plugins/forms/site.forms.followup?stage=test`. For example, the host may select enquiry and question. Only permitted forms appear. Use the state tabs, search and **Show more** to narrow or expand the combined list. Opening a row goes to its original form and requests a fresh authorised detail. A summary alone never supplies a message. If a read fails, discard the entire combined result. Check access again before reopening it.

### Binding the view

1. The central owner verifies project ownership and approved source against the site, package digest and Test release. Call [extendPages](../../apps/admin/src/plugin-pages.ts) on a private snapshot with a registration that explicitly exposes read. An invalid addition must leave the original catalogue intact.
2. Supply the optional project prop on [InstalledFormsView](../../apps/admin/connected/installed-forms-view.tsx). [FormsProject](../../apps/admin/connected/forms-project.ts) takes the extended catalogue, current viewer access, siteName, revision from the authenticated host and one to eight approved form IDs in forms. Access must independently match the approved project revision. Keep this snapshot immutable. Withdraw the host on any change and replace it before showing new data.
3. The central route guard can accept either the native formsAt result or projectRoute(hash, project, host.revision) while the slot is current. A project route never carries a selected record. The standard menu receives a final site group derived from the native menu. Unknown or withdrawn views receive no data. Removing the addition restores native navigation.
4. The supported profile ends with a table containing just the form field, with optional text and heading. Wiblet adds state, submission number and version. Actions and private columns are excluded. Custom requests use their native fallback only. No project code runs. Each selected authorised form has a separate bounded summary request. Show more uses already authorised lines and cannot bypass the 25-row limit per form.
5. For MCP use the same authorised per-form summaries and separate detail checks described above. Search and display limits are local presentation choices. This extension adds no MCP tool or permission. No stored records or settings change and there is no migration.

Run `pnpm --filter @wiblet-internal/admin exec node --import tsx --test test/forms-project.test.tsx`. The [three offline checks](../../apps/admin/test/forms-project.test.tsx) verify summary-only composition, filtering and native links, refusal on withdrawal or hidden fields, and native fallback for stale or invalid extensions. No browser, mounted Workbench or real project approval was tested.
