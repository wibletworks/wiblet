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

The [reader](../../apps/admin/connected/installed-forms-reader.ts) accepts the hash alone. Supply a stable host per signed-in person, site, Test stage, approved plugin pin, project revision and grant generation. Replace its revision and abort its withdrawal signal on change, sign-out, expiry or lost authority feed. The host must verify current authority before sending and before delivery. Its read function takes compact JSON and an abort signal. Limit bytes before decoding, reject redirects and caching, and never log answers or raw references. The component supplies no transport or authentication.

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

Ten checks passed. The [reader tests](../../apps/admin/test/installed-forms-reader.test.ts) exercise two forms, tab selection, exact replies, crossed scopes and withdrawal. The [render test](../../apps/admin/test/installed-forms-view.test.tsx) checks links and escaped detail text outside the table. No persistent state needs cleanup. Mounted keyboard and browser behaviour, real grants, the server, MCP discovery and delivery remain unverified.
