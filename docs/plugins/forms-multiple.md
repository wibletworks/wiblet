# Put two different forms on one site

**Offline exercise for Forms 1.1.0.** A single package can describe both forms. The compiler, attempt helpers and in-memory operations support the examples below. No live page, settings screen or database was exercised here.

**Correction to the archived [1.0.4 build notes](../../plugins/forms/guides/build.md).** The fixed-input warning describes a67311db. At 4c23e35c one operation with `input: 'form'` accepts both reviewed field lists in one build. Declare each ID once. See the [separate PostgreSQL result](forms-composed.md) for both definitions stored together and independent alert decisions. That exercise used different IDs on different pages. For two placements of a single ID see the [offline instance model](plugin-instances.md).

## Choose a form for each task

Use the [workshop enquiry](../../plugins/forms-1.1.0/site/enquiry.ts.example) for a date request and the [short question](../../plugins/forms-1.1.0/site/question.ts.example) for general questions. Give them different IDs even on different pages. Both use forms.send. Neither needs a service address. Explain how each answer is used beside Send.

| Form ID | Questions | Where to look |
| --- | --- | --- |
| enquiry | Name, email, message and day | The original date question and its answer belong in more. |
| question | Email and message | No date or name is required. |

All fields in these examples are required. In the proposed page API, change just the dated form to `day: date('Which day?', false)` to make that answer optional. The browser still posts the day key with an empty value. Keep the short form free of that field. A change to the dated form’s required flag changes its reviewed digest. The short form keeps its digest in this exercise.

For staff, check the stage and form before following up. A repeated attempt on one form should produce one entry. A visitor asking the same thing on another form has made a separate enquiry. Do not merge those entries. **Independent inbox permissions, retention and alert settings by form are not available in this exercise.** Do not enable shared alerts on the assumption that only one form will trigger them.

## Reproduce the checks

Follow the local Git prerequisites in the [upgrade guide](forms-upgrade.md). From the root with Node 24 run

```sh
node --test tools/check-forms-upgrade.mjs
```

All seven checks passed on Node 24.22.1. The last three use the reviewed package bytes, the compiler and attempt helpers at 4c23e35c and the synthetic operation engine at 62505d55. The test joins these components explicitly. This is not evidence that a request handler connects them.

- Submit each form and retry in reverse order. A token from the other form fails even before first use. Missing, unknown, blank required and incorrectly typed answers fail. A changed submission under a used key fails. Two accepted attempts leave two rows.
- Make day optional. Duplicate IDs fail compilation. Verify the prior token against the prior digest only. Never relabel an old submission with the latest schema.
- Give a second form exactly the short form’s fields. Identical answers under different IDs stay unrelated. A new matching attempt links only to the earlier entry on that same form. A hidden target’s link becomes null. Only the synthetic export check reads those links and extra answers. A normal list rejects more and exposes only the requested allowed columns.

## What the host still has to do

**Stage and recovery.** At 49562e10 the versioned PostgreSQL fixture builds both forms but passes only question into the storage adapter. Pass both checked forms in stable reviewed order. Preserve the original ID, digest, question labels, required flags and answer mapping. At 62505d55 the storage binding includes the entire ordered form set. Adding or reordering a form can change the binding even when the other form’s digest is stable. Rehearse migration, rollback and restoration with both schemas and previous receipts before switching. Never overwrite an existing binding in place.

The stage visit path looks up receipts by form and key and compares the form, digest and answers. Its per-minute form count is separate, while its address count spans forms. The operation adapter stores form in the enquiry and digest in the record mapping. Duplicate comparison includes ID, digest and ordered answers. The operation attempt key alone is not proof of form identity. Verify the token against site, stage, form ID and digest before any receipt lookup, then use the reviewed scope and current policy. Recheck both forms concurrently in PostgreSQL, including lost replies and the same token presented to another form.

**Admin and access.** The shared list accepts a state filter but rejects a form filter. The exercised projection uses host-issued row references and allowed columns. A form column is a label, never permission. Add a host-side form filter intersected with current grants before counting, paging, editing or exporting. Keep answer permissions tied to digest, column and question. Test two restricted readers, denied changes and revocation with the [dashboard](forms-dashboard.md). Never send a combined list to project code for it to hide unauthorised rows.

**Settings and notices.** A stage can list individual open form IDs. The package has one office setting and one optional email.transactional use. Registry 90549fb4 selects by site and stage. The notice policy at ba614250 has one external switch. Neither declaration gives each form an independent recipient, retention clock or alert decision.

The proposed host change would bind owner-approved settings to site, stage, exact consumer and stable form ID, with the reviewed digest and policy generation checked at acceptance. Default each new form to alerts off. Test enquiry on and question off, then reverse the choices. Persist the original decision with the winning receipt and never backfill, reroute or borrow another form’s settings. Keep visitor answers out of the notice. Hold outstanding work for review when a binding changes. Verify per-form retention separately before scheduling expiry.

No new package version is needed for distinct field sets. If independent mailbox settings require a different declaration, agree the generic contract first and review a new package version. Keep both existing snapshots immutable.
