# Try plugin operations with synthetic records

**Offline exercise for developers and operators.** No screen, endpoint, grant, database or receipt is active. Nothing sends mail. Use invented data only. The [declarations](declarations.md) name the available operations. The [synthetic host](../../internal/plugin/operations.mts) exercises their rules in memory. This is a provisional example for contract 1. Keep project views unregistered.

From the repository root with Node 24 run

```sh
node --test internal/plugin/operations.test.mts
```

All six [examples](../../internal/plugin/operations.test.mts) passed with Node 24.22.1. They build a package from the documented manifest and exercise a second package with different operation names. A separate local check with Forms 1.0.4 at `f9c17ef` added an invented question and read back only its form and state alongside the row reference and version. Restart the exercise for an empty store. No cleanup or migration is needed.

## A project dashboard

An owner picks a reader on Test. The host approves the project page for `forms.read` and only the form and state. The project can ask the host for one page with this string.

```json
{"operation":"forms.read","input":{"columns":["form","state"],"offset":0,"limit":10}}
```

Expect `result` equal to `page` and a `rows` array. Each item has an opaque `ref`, positive `version` and `values` such as `{"form":"question","state":"new"}`. Asking for name, filtering on a hidden state or changing a note without handle throws. Show an unavailable list on failure and clear old results on a stage or grant change. Keep the ordinary list available if the project page is removed.

## What the host supplies

Call `syntheticOperations(scope, packages, checked)` once per site, stage and exact package. Use private stationary file maps as for `validatePlugins`. The host checks fresh copies against the expected publisher, ID, version and digest. Supply reviewed form definitions for that pin only. The package and form snapshots are private. Changing a pin requires a fresh review and instance. Moving existing records, retained forms and attempts across upgrades remains unresolved.

Call the returned function with **fresh trusted access** and the request string. Keep this function, access and all package bytes outside project and plugin code. Only the string may come from the page. Use compact `JSON.stringify` output up to 200,000 UTF-8 bytes with exactly `operation` and `input`. No duplicate keys, actor, stage, table, rights, queries or executable code.

- Bind each authorised call to the enabled pin, site, stage and qualified operation. The mock trusts these host decisions. It cannot authenticate or detect a stale grant supplied by its own host.
- For a person supply the authenticated actor, current plugin rights, target table, permitted row references or explicit `all`, and permitted columns for this operation. Ownership, membership and editing confer nothing by themselves. Agents have no access.
- For a project supply the approved public operations and columns for the current view instead of `standard`. These narrow the person's grant. Project calls also require read in this example. The host must already have checked registration, public export, row restrictions and any confirmation or download policy. Never let the caller select the view or ask for a table directly.

| Declared action | Input and effect |
| --- | --- |
| list · read | 1–32 distinct allowed list columns including optional state metadata, offset 0–100000 and limit 1–50. Optional exact state filter. Apply visibility and filter before paging in insertion order. No counts. |
| export · export | Same paging and filter. Only explicitly permitted table columns. Hidden or deleted links become null. Returns projected rows only. No file generation. |
| move · handle | Current ref, version and key plus state. Only a different declared destination with state access. |
| set · handle | Current ref, version and key plus column and value. One declared writable text field. Submitted fields cannot overlap writable fields. |
| delete · delete | Current ref, version and key. Removes one permitted row. |
| add · visitor | Form ID in `form`, exact `digest` and named string `fields` only. An approved visitor call cannot read back any record. |

Changes return `changed`. Reload after a conflict and review the saved version. The mock refuses a reused change key per actor, even for another action. It has no reconciliation service. Never retry an uncertain destructive action with a new key. Keys follow the [attempt grammar](../../internal/bridge/visit.ts).

## Checked submissions

Supply the approved digest, stable attempt key and trap decision through visitor access. The mock matches a private `CheckedForm` by digest and checks ID and target. It assumes the compiler has already authenticated the digest and bound questions, required flags and privacy text. It cannot derive that binding from the declaration.

Use 1–50 distinct questions. Each value has at most 5,000 UTF-16 units. Required values must contain at least one character outside the Unicode separator, control and format categories. A zero-width space or escape character alone fails. Embedded joiners in words and emoji stay intact. Optional omissions count as empty strings. Line, long and email map by exact column name and type. This example accepts a limited ASCII email syntax. Additional questions, including calendar dates in `YYYY-MM-DD`, need an explicit answers column and keep their original labels. No files. The host supplies a reviewed initial state. Trapped submissions take the declared spam state.

A new attempt returns `added`. The same operation, form, digest and ordered answers with the same key return `replay`, even after deletion. Changed answers with that key fail. Independent matches within the declared window keep both records and link to the earlier one. Only a private keyed comparison survives deletion in the attempt map alongside the key. These decisions last only in this instance. They never confirm receipt.

The [Bridge design](../architecture/07a-bridge-runtime.md#something-is-taken-once) still requires durable attempts, records, journal and eligible job intents in one transaction. Optional `email.transactional` needs separate stage approval and a single accepted event. No provider, credential or destination enters the call. Missing notification setup leaves intake independent. Runtime authentication, transaction-time rechecks, origin and wire limits, flood handling, retention, audit, recovery and independent isolation tests remain open.
