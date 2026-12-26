# Read submissions from several forms

**Source only.** The [Forms view](../../apps/admin/connected/installed-forms-view.tsx) is ready for an authenticated Workbench host to supply a reader. This checkout does not mount the view, register an MCP tool or read a site. The checks below use invented replies and static markup.

## For the reader

Once connected, choose **Forms** on **Test**. The menu lists only the forms you may read. Choose a form, then a state such as **New** or **Open**. The first permitted tab opens by default. On a narrow screen use the menu button named for the current page. A missing count means the number is unknown. The same person may have different access on another stage.

Choose a submission to request its message. The list shows a local line number, form name, state and record version. Use the previous and next buttons within the selected tab or close the detail pane. A line number can change. Never use it to identify a submission in another list.

These are example addresses under the [Workbench entry](../../apps/server/src/serve.ts) for testing an eventual mount.

- `/workbench/#/plugins/forms?stage=test` opens the first permitted form.
- `/workbench/#/plugins/forms/one/enquiry?stage=test` opens Workshop enquiry.
- `/workbench/#/plugins/forms/one/question?tab=open&stage=test` opens the Open tab of Quick question.

Use the generated links. An address grants nothing. **Submissions unavailable** can mean that a record changed, the request failed or access ended. Return to Forms and open a fresh list. If it persists, ask the owner to check the form and Test rights without sending the visitor’s message. This view makes no changes.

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

Ten original reader and static rendering checks passed. The [reader tests](../../apps/admin/test/installed-forms-reader.test.ts) exercise two forms, tab selection, exact replies, crossed scopes and withdrawal. The [render test](../../apps/admin/test/installed-forms-view.test.tsx) checks links and escaped detail text outside the table. No persistent state needs cleanup. Mounted keyboard and browser behaviour, real grants, the server, MCP discovery and delivery remain unverified.

## Central owner integration contract

The [unmounted management adapter](../../apps/server/src/installed-forms-read.ts) accepts only same-origin cookie POST requests to `/api/plugins/forms/read`. The central router must supply its configured origin, the original request and its own bounded, strictly decoded JSON body (2048 bytes maximum), the ordinary identity service and drafts pool, and a trusted Test Bridge authority. Use formsDelivery with the real Node response. Refuse missing sessions with 401 and unavailable access generically without caching. Never return internal errors, retry a failed delivery, or write a second response after headers.

Bind the session using the existing management transaction and the opaque revision from `x-forms-revision` (64 lowercase hexadecimal digits). Independently resolve that revision against the session binding, actor, installation site, reviewed release, registration and live grants. Never echo the requested scope as proof. The exact package is wiblet-works/forms 1.1.1, digest `3fea2e6d39ebb402118eec70571c41c335d0af7847977817334847992f3d9a01`, recorded in the separate queue candidate at e529a069. Recheck the actual installed bytes and reviewed form definitions. Installation alone grants nothing.

The Bridge implementation of InstalledFormsAuthority.hold must keep the current Test registration, readable forms, allowed rows and fields locked through accept, response finish and audit. Return a one-use withdrawal signal. Resolve each form ID to its approved digest before selecting rows. Supply only complete, already authorised summaries for that form. A detail grant is separate and binds form, reference and version to a held selection. Filter before counting. No hidden counts, provider access, alerts, export or writes. At delivery recheck the actor and scope. If audit or commit fails after finish, bytes may already have reached the reader. Record uncertainty without replay.

For MCP, apply the same pin, selection, revision, field limits, audit and withdrawal checks to the independently authenticated agent and its delegation chain. Do not reuse a browser cookie or issue a browser revision to an agent. The MCP contract above remains proposed.

Run `node --test apps/server/test/installed-forms-read.test.ts`. The [eleven offline checks](../../apps/server/test/installed-forms-read.test.ts) use a synthetic pool, Bridge and HTTP events. The endpoint, concrete Bridge authority and revision feed still require central integration and independent audit.

## Connect the Workbench client

The central owner controls the mount. Create one [Forms slot](../../apps/admin/connected/installed-forms-slot.ts) for a trusted signed-in inventory entry with actor, revision, withdrawal signal, current predicate and lost-session callback. Use a new slot whenever the session, actor, site, approved Forms pin, Test release or grant changes. A missing revision leaves the item hidden. Abort on expiry, revocation or loss of the authority feed and close the old slot on disposal. The current predicate must reflect the same binding throughout.

Subscribe to the slot and read its snapshot with get. Show **Forms** at formsRoot only for a non-null snapshot. For a hash accepted by formsAt, pass that snapshot as host to InstalledFormsView with the current hash and Workbench navigation callback. Remove the item and view when the snapshot disappears. Refuse a direct link with no snapshot. Never retain previous rows during reauthorisation.

The [transport](../../apps/admin/connected/installed-forms-transport.ts) posts compact JSON with the ordinary same-origin session cookie and the opaque revision header. It refuses redirects, cacheable replies, invalid UTF-8, duplicate keys, non-success status and bodies above 128 KiB. Requests time out after eight seconds. A current 401 also invokes the host's signed-out path. A refusal or failed transport closes the slot. Cancelling just a previous route leaves a valid session usable. If access returns, obtain a new inventory and open the form again.

From the root run

```sh
pnpm --filter @wiblet-internal/admin exec node --import tsx --test test/installed-forms-reader.test.ts test/installed-forms-slot.test.ts test/installed-forms-transport.test.ts test/installed-forms-view.test.tsx test/plugin-navigation.test.ts
```

The 31 offline checks include [slot withdrawal](../../apps/admin/test/installed-forms-slot.test.ts), [bounded response handling](../../apps/admin/test/installed-forms-transport.test.ts) and a two-form static rendering exercise with denied and withdrawn detail access. Synthetic responses never leave the test process. The client has no authority to choose another stage or grant itself a field. No browser, database, production service or actual mounted endpoint was exercised.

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
