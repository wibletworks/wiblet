# Plugin pages in the admin

**Offline preview.** The [Forms dashboard exercise](#try-the-forms-example) runs on invented records. There is no page to enable on a stage yet. For the planned enquiry workflow and separate rights, see plugins/forms/guides/use.md in the Forms package at f9c17ef. The multiple-form interface below follows the 1.1.0 exercise at bbf0a0a5.

## Owner decision

A plugin can register a page such as **Enquiries**. Wiblet draws it. A website developer can also add a view of that plugin from the site's project, using its public operations without changing its package or building a second plugin. Both can request custom elements. This is the design decision for these pages. The version and limits below are a local proposal, tested only with invented data.

Follow [In the admin](../architecture/02a-plugin-system.md#in-the-admin) and the [design rules](../handover/design-rules.md). The [admin design manual](../../apps/admin/ui-guide.md) takes precedence for the parts and their behaviour. Giving a plugin its own HTML in the admin would let it imitate sign-in and read other screens. A separate theme would drift. Instead the host owns layout, words for system states, controls, icons and all styling. Reject unknown fields including URLs, styles, scripts, HTML and event handlers. Render strings as text. Use the same keyboard order, focus, named controls, contrast in Day and Ink, delayed waiting rows and reserved spaces as core. Test loading, empty, failure, long and full lists, 320 and 390 pixels, desktop and double zoom with the manual's movement check. Reject a view that fails review.

## Proposed API for developers

[Source](../../apps/admin/src/plugin-pages.ts) and [refusal examples](../../apps/admin/test/plugin-pages.test.ts) define a separate offline contract. Do not add fields to contract 1 in plugin.json. The offline declarations at 1db2afb and Forms at f9c17ef have no such binding. Public exposure must be explicit before integration.

1. The host supplies a private snapshot of one reviewed registration for the selected site, stage, plugin, package digest and table. Project only validated list and move operations for that table, approved list fields and states, and the subset explicitly public to the project. Supply unique-key, bounded JSON parsed as data. Never pass running project objects. Keep the returned catalogue private.
2. Call registerPages(reg, pages) once. Use one to eight distinct stable IDs of the form plugin.local-name. Local names start with a lowercase letter, then lowercase ASCII letters, digits or hyphens, up to 61 characters total. Avoid constructor and prototype. A page requires version 1, id, title (40 characters), right read, read naming a list operation and blocks. Optionally include move with operation and right handle. Rights must match the declaration.
3. Use at most one heading and one text block (kind and words, 40 and 120 UTF-16 units respectively), then exactly one table or list with size 1–30 and one or two distinct columns. Each column takes a field from the approved list and a label up to 20 units. The host supplies state, search, filtering, paging and the record action form. A custom request takes just element (a local name) and tokens 1. It always falls back to native blocks today.
4. To extend the plugin, keep a separate JSON file in site source, for example admin/forms.json. Call extendPages(base, source, file) in the host. The host verifies source ownership and binds site, stage, package pin and approved project revision independently of file contents. Use one extension set per plugin. An example file follows.

```json
{
  "version": 1, "plugin": "forms",
  "pages": [{
    "version": 1, "id": "site.forms.questions", "title": "Workshop follow-up",
    "right": "read", "read": "read",
    "blocks": [
      {"kind": "text", "words": "New and open submissions by form."},
      {"kind": "list", "size": 10, "columns": [
        {"field": "form", "label": "Form"}
      ]}
    ]
  }]
}
```

The site namespace is reserved. Duplicate IDs, a second extension, foreign operations, private columns or an unknown version reject the whole addition. Keep the original catalogue. Submit changes through reviewed project updates, recheck against every new pin and revert by removing the extension or restoring approved source. There is no folder loader or migration yet.

## Who can see it

Resolve each navigation entry and direct visit with resolvePage(catalogue, access, id). Repeat before each request and accepting each reply. The signed-in person, site, stage, plugin, pin and current read grant must match. Require the plugin enabled and the operation allowed by the owner. A project view also needs its exact approved revision. Preview follows the same rules. A move additionally requires handle and an allowed target. No implicit rights for editors, project authors or agents. No export, delete, visitor operation, provider, credential, raw table access or arbitrary field lookup. Never put personal values in routes, logs, agent answers or another plugin.

On disable, remove both views and stop every plugin operation. Use mayReadRecords only for a separate host view of retained records under a still valid read grant. Missing registration gives no plugin access. Losing rights clears the view. None of these local decisions authenticates a caller. Runtime work still needs a verified catalogue and source, fresh viewer and owner grants, server and Bridge checks for each operation and record, projection before delivery, replay and stale reply protection, audit and recovery, and navigation integration.

## Custom elements stay off

For both authors the future host must isolate a labelled opaque-origin sandbox frame from admin DOM, session, storage, cookies, navigation, network and secrets. Keep identity and a warning against password entry outside it. Pass only versioned host design tokens and bounded data over a fresh channel tied to the frame, view, person, site, stage, pin and revision. Check message source, schema, sequence, operation and rights every time. Proposed ceilings are one frame, 64 KiB per message, ten per second, one operation in flight and five seconds to respond. Reject excess, unexpected navigation or changed authority and close the channel.

Keep a keyboard route to native UI, hand typed text to the host as it changes, and mark opening before launch so a reload after a hang returns to native UI. On failure restore authorised saved data and offer recoverable text. Test browser isolation including network gaps and process hangs, and independently test the operation boundary before running any code. No frame, messaging or isolation guarantee is implemented here.

From the root run `node --test apps/admin/test/plugin-pages.test.ts` on Node 24. Four offline checks cover registration, scope, disabling and extension conflicts. They use no services and leave no records.

## Try the Forms example

This offline practice screen has two simulated published forms and seven invented submissions. It has no connection to an installation or provider. It does not send, save or publish anything.

1. Open forms.html from the exercise below. Check **Stage · Test**. **Forms** shows each name, ID and example count. **Workshop enquiry** (enquiry) has three submissions and **Quick question** (question) has four. These are counts of visible rows including spam. They say nothing about delivery or alert settings.
2. Choose a form for its list or **All submissions** for both. The **Form** menu switches between them. Choose **Open** to narrow the list further. **All** clears the state filter. **All forms** clears the form filter. Search covers message and form name. **Show all** clears the search and state within the selected form. Sort with a column heading or **Order** on a phone. On a long list, use **Next** and **Previous**.
3. Open **Is the workshop open?** with Enter to see the workshop name field and message. **Back to list** returns to search. Open **Can I bring a sketchbook?** in Quick question. This form has no name field. Both views show the form and state. Email, extra answers including the requested day, internal notes and duplicate links are absent from this read projection.
4. Use **Menu** on a phone. **Workshop follow-up** is the site's separate project view of new and open records. Its host projection supplies only form labels, states and opaque references. The optional custom element falls back to a native list. The native pages stay registered.
5. **Read enquiries** is required throughout. Only the native submission page declares a move. It also needs **Move enquiries and write notes**. The browser check exercises that form in memory. Reopening restores the examples. Export and deletion are separate rights and absent here.
6. If reading fails, use **Try again**. The search stays. If a page becomes unavailable, ask the owner to check the selected stage, installation, approved project revision and rights. Do not copy visitor details into a report. No retained-record screen is wired up yet.

### Multiple-form adapter and limits

The [synthetic adapter](../../apps/admin/browser/plugin-forms.ts) registers forms.overview and forms.enquiries with the same list operation. The latter keeps its earlier ID and now displays **Submissions**. The host binds a reviewed directory of stable IDs and display names, intersects the current reader's permitted record references before counting or filtering and rejects unknown form IDs. This fixture also binds the native directory and records to the reviewed project revision. A mismatch clears all views. Different readers may see different counts including zero. A form selection never grants permission.

The exercise follows docs/plugins/forms-multiple.md and the project example in docs/plugins/forms-dashboard.md at Forms worker revision bbf0a0a5. The shared read operation there supports state and rejects a form parameter. This fixture filters a bounded synthetic result locally. The host chooses the reduced project projection and its new and open states independently of the display text in the declaration. No real form filter, separate form grants, recipients, alerts, retention settings, stored records or shared state are demonstrated. Do not derive counts by filtering one page of a live result.

Before integration, bind the reviewed form ID and schema digest to each record. Enforce current site, stage, viewer, package pin, revision, row, field and operation permissions on the server before projection, counts, paging, moves and export. Recheck on every request and discard stale replies. Keep private fields out of the browser until authorised. Never use export to fill gaps in a normal read. The [projection tests](../../apps/admin/test/plugin-forms.test.ts) include a restricted reader and stale authority.

### Interface for the admin design work

The isolated [shell fixture](../../apps/admin/browser/plugin-pages.tsx) owns example navigation and renders the directory using existing rows. Its project function in the adapter returns either a directory of names, IDs, counts and host links, or projected lines for the [page renderer](../../apps/admin/src/ui/PluginPage.tsx). Group options have stable IDs and names. The selected ID travels alongside state in the hash. Optional detail pairs carry approved labels and values in schema order. The design team can replace the presentation while preserving these inputs, accessible names, keyboard paths, refusal behaviour and the native fallback. No shared shell or stylesheet change is needed for this exercise.

### Run and review locally

Use the [repository setup](../../CONTRIBUTING.md#run-the-checks) with Node 24, workspace dependencies and WIBLET_PLAYWRIGHT pointing to the folder containing node_modules/playwright with Chromium installed. In a shell at the root run

```sh
pnpm --filter @wiblet-internal/admin test
export WIBLET_SHOTS="$(mktemp -d)"
pnpm --filter @wiblet-internal/admin exec node --import tsx --test browser/plugin-pages.check.ts
echo "$WIBLET_SHOTS/forms.html"
```

Open the printed local file in a browser. Close it and discard only that temporary folder afterwards. Omit WIBLET_SHOTS to run entirely in memory. No server, Docker, login or real entries are needed. Agents should run only this synthetic exercise for page review. Never treat data, a project declaration or a page title as permission.

[The fixture](../../apps/admin/browser/plugin-pages.tsx) shows both registrations. [PluginScreen](../../apps/admin/src/ui/PluginPage.tsx) takes the catalogue, host access, pageId, state filter, current lines, retry and an optional move callback. The host owns routing and supplies a bounded current result of opaque record IDs, states and projected text values, or loading or error. Keep existing results during refresh only within the same valid scope. Search and paging are local. A move emits pageId, operation, record and state. Re-resolve and verify the record and target before dispatch. A callback cannot confer authority. A real adapter must also handle concurrent updates, asynchronous failures and retries.

[The browser check](../../apps/admin/browser/plugin-pages.check.ts) bundles only the fixture and existing admin parts, blocks network access and checks keyboard use, text escaping, paging, movement during search, sorting, paging, waiting and retry, mobile overflow, denied views and native fallback. The local Chromium run checked Day and Ink at 1280, 640, 390 and 320 CSS pixels on the directory, combined list, workshop list, both detail schemas and project list. Each has a screenshot in the optional output folder. The admin suite passed 585 tests. Actual browser zoom, screen readers, a full keyboard audit, real grants, project installation, shared navigation and custom code isolation remain unverified.
