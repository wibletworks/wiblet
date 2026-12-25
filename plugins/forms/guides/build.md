# Forms · Developer and agent guide

This is an offline candidate for contract 1, based on the public package example in Wiblet architecture 02a and the Forms design in 07d. Start with [plugin.json](../plugin.json) and the [operator walkthrough](use.md). The manifest declares data and operations only. No installer, active screen, submission handler or mail service is supplied here.

## Try the package by itself

From the folder containing plugin.json, with Python 3 and no dependencies, run

```sh
python3 checks/check.py -v
```

Expect twelve passing tests. The [checker](../checks/check.py) reads the declaration, guide links, sample source and [synthetic rows](../checks/enquiries.json). It tests these particular examples as text, including refusals for a file, missing privacy declaration, wrong target and incompatible field. It neither compiles TypeScript nor enforces permissions. On failure compare the named example with the manifest and restore a clean copy of the same version. No services or persistent state need resetting.

## Put a question on a page

Take the [enquiry example](../site/enquiry.ts.example) for a dated enquiry or the [short question](../site/question.ts.example) for a simple reply. In the proposed page API, declare the form once where it belongs. Give each form a unique name. Keep the target `forms.send` when changing the labels or styling. Render the whole form or its labelled parts, with the privacy text visible beside Send. Preserve keyboard access, inline errors and retry without JavaScript. The compiler supplies the same-site action and version. Supply no URL, stage or credential.

These are source sketches. The public design gives no settled import, rendering helper or binding for a required privacy line or link. The sample `privacy` constant is copy for the page. Declaring it alone does **not** display it or meet that requirement. Keep forms closed until the compiler checks the rendered binding. It must also reject duplicate names, unknown targets, incompatible types and uploads, identifying the source location.

## Operation reference

- `send` adds a visitor’s validated form only. Map line, email and long text to name, from and message. Preserve additional answers such as day in more with the original question. The JSON fixture illustrates this mapping locally. No public fixture import or answers encoding is settled. Never seed a stage with it.
- The host must derive form identity and start in new, with the proposed hidden trap routing to spam. Visitors cannot supply state, note, like or record metadata. Reject files, fields over 5,000 characters and submissions over 200 KB. A retry keeps its original attempt key. Independent matching attempts within one day remain separate with a possible match in like.
- `read` lists enquiries for owners and chosen readers. A reader alone must be refused `sort` and `note`. Both require handle and the current row version. Only note is writable through the latter. Require distinct export and delete rights for those operations. Apply stage checks at every entry point. No agent or MCP access, personal logs, event payloads containing answers or external calls.
- The public example expresses years as 365 and 730 days. Handling starts the first clock and receipt starts the second. Moving to open must not restart the receipt clock. The 30-day spam rule in this candidate needs owner confirmation. The contract still needs to define time anchors, reopening, leap dates and how approval blocks expiry. Never infer deletion authority from these examples.

## Before integration

Test a separate copy against the public loader when available. Resolve fixture and privacy bindings there through general capabilities. Check denied access, keyboard correction, duplicate retry, independent submissions, rush handling, retention and recovery on isolated synthetic stages. Stage storage, workers, networks and keys remain independent. Forms requests no secrets. A later optional notification capability would need separate stage settings and consent.

Pin reviewed bytes and version per release. Refuse changed bytes under the same version. No migration is supplied. Check every still-accepted form including the seven-day compatibility window before switching versions. On incompatibility keep the prior package and records. For a fault disable intake, preserve authorised reading and verify recovery before reopening. Static pages must keep working. No activation until stage isolation, secrets, backup and restore, integration tests and independent review are complete.

## Rehearse the workflow offline

The [workflow cases](../checks/workflows.json) give expected results for a future host test. Run the same checker above. It checks fixture consistency and the markup of the [disabled preview](../checks/question.html). Browser layout, durable writes and real grants remain untested.

| Case | Setup and expected observation |
| --- | --- |
| Privacy | Open the preview locally. Read the notice immediately before Send. Its text must match the short example and describe the button to assistive technology. The controls stay disabled. |
| Access | On one stage, compare owner, editor with no grant, selected editor and agent. Denied reads must reveal no fields. Denied changes must leave the row version untouched. Repeat with the editor’s grant on another stage only and expect refusal. |
| Same answers | Lose the response **after** storing A. Retry A and reload its receipt. One stored row remains. Start B independently with matching answers. Both rows remain, with B pointing to A. |
| Rush | Each case starts separately. Counts include this submission within one minute, with a distinguishable address. Above five for one address or sixty for the form, keep the entry separately. If the rush allocation alone is full, show uncertainty and store no new rush entry. Ordinary traffic still fits. |
| Retention | Compare anniversaries from receipt and handling. The open date never substitutes for receipt. Leave both disputed cases without an expiry decision. |

The private build design described in internal/publishing/build.md at a67311db68458e1c2305524b3c38838267aa78b5 accepts the examples’ field kinds and visitor action name. The two ordered field lists differ. One fixed input for forms.send cannot describe both in one build. The public helpers still need a required flag convention and an agreed encoding for the presentation digest covering labels and privacy. Until then test the lists separately as design inputs. Never silently pad them, invent a second operation or claim a matching digest.

## Optional notification example

[Notice data](../checks/notice.json) declares the optional consumer from architecture 14, Shared services, and an example request. Only **input** is the five-property `email.transactional` major 1 request. **Consumer** asks for `submission.notice` for notify alone. The surrounding object is just a test fixture. The shared registry still needs to define how to register the consumer and bind the accepted event. Keep plugin.json free of provider dependencies. The offline test pins the exact shapes. Adding even a visitor’s reply address must fail that comparison.

[Availability cases](../checks/availability.json) use one synthetic site. Read rows in order. Each event identifies one accepted enquiry. The same letter again is a replay. Status records the original decision for that enquiry. Intent means a **new** notification request on that step. A has no approval, B has approval elsewhere and C has an unavailable service. All stay stored without jobs. Enabling alerts cannot backfill A or C. Only the new event D requests an alert once. These are offline expectations, with no resolver or queue running.

A future host must authenticate Forms, check eligibility and explicit stage approval, and resolve office through the owner’s binding. Store a permitted intent atomically with its accepted event. Deduplicate by site, stage, event, purpose and recipient identity. Never trigger from page code, drafts, agents or receipt reloads. Keep the same job and immutable payload on permitted retries. Hold unknown results for manual reconciliation, stop on revocation or changed binding and never switch providers automatically. Provider acceptance gives no delivery guarantee. Missing notification setup must leave submission available. Durable jobs, grants, dispatch and recovery are untested.
