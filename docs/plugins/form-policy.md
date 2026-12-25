# Choose alerts and visible fields for one form

**Isolated host proposal.** The [model](../../internal/plugin/form-policy.mts) and [tests](../../internal/plugin/form-policy.test.mjs) run in memory only. There is no connected settings page or mail delivery. Both [Forms packages](forms-upgrade.md) remain unchanged.

## What an owner would do

1. Check the site, stage and form name. Choose **Workshop enquiry**. Review the questions and choose the fields staff may see. Individual permissions can narrow that selection further.
2. **Alerts** starts off for each form. To turn it on, review the selected office mailbox, sender and template for this form and stage in the trusted settings screen. Keep Development and Test local. Save the change. If someone else saved first, reload and compare before saving again.
3. Leave **Short question** off. A new workshop enquiry can request an alert. A short question still gets stored without one. Turning alerts on later never sends older entries.
4. Check **Enquiries** even if no alert arrives. **Alerts off** means no request. **Alerts unavailable** means the approved route could not be used. **Alert requested** proves no delivery. If settings change with work pending, hold it for review. Never ask visitors to submit again because of a missing alert.

## UI and host contract

The admin preview at 489732d1 accepts a private registration with site, stage, plugin and pin. Use that scope after host validation. Stages here are `dev`, `test` and `production`. Pin is the exact lowercase 64-character package digest. Resolve the publisher, version, contract and declared capability against the reviewed inventory first. This model uses stable lowercase site IDs and a single current reviewed form set.

The owner screen is separate from project pages. A reader, handler, site developer or agent has no settings authority. The trusted host authenticates the current person and supplies `{site, stage, plugin, pin, person, owner}` on every settings call. Never accept the owner flag from a client. Bind the screen session to the selected scope, reviewed form, route confirmation and revision. Cancel outstanding requests and clear old results when any of these changes.

The proposed owner read response and entire editable request have the same five keys. This synthetic example leaves alerts off and selects one question.

```json
{"form":"question","digest":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","revision":0,"alerts":false,"fields":["message"]}
```

- Create `formPolicy(scope, reviewed)` from a validated snapshot. Each reviewed entry contains form ID in `form`, compiled form digest in `digest` and ordered question IDs in `fields`. Labels come from that reviewed schema. No visitor values enter the model.
- Use `read(owner, form)` then `save(owner, edit, approved)`. New settings have revision zero and no selected question fields. Save compares the revision and digest and returns a new revision. Parse bounded, duplicate-free plain JSON before this call. Refuse extra keys. No recipient, service, stage, identity, permission or route can be set in this body.
- The host supplies `approved` only after independently verifying the owner's exact current route confirmation. It contains the scope plus form, digest, positive registry generation and an opaque approval digest. Bind the approval to the exact consumer, generation, service, sender, mailbox and template. Reissue on every routing change. No actual address, credential or answers go into the model. A digest alone never grants authority.
- `projection(target, revision, granted)` returns selected question IDs intersected with the current grant. Target is the scope plus form and digest. Restrict rows by form and current person before paging. Intersect with the operation, project view, column and answer permissions before mapping any values. For example, day lives in more and requires its original digest and question grant. The model cannot widen the [dashboard](forms-dashboard.md) list or make an unlisted field readable. Never send the complete record to project code.
- `accept(event, route)` takes the target plus a host receipt and eligibility decision. Only call it for a winning accepted entry or a known replay. Use the authenticated original receipt and eligibility on replay. For a new eligible event the current policy and approved route must both agree. Translate off, unavailable and requested to the three labels above. Replays return the original decision with enqueue false. Persist the outcome even when no job is created.
- `stillApproved(event, route)` is one necessary check for a pending job. Recheck the grant, current generation, form revision, job state and exact payload inside the worker transaction too. A change to selected fields also advances this model’s revision and holds earlier jobs for review. A service approval cannot override a disabled form. Use the existing email.transactional major 1 request unchanged.

The current registry has one selection per site and stage. Independent mailbox approvals require a host mapping keyed by form and revision, with worker and recovery support. This model assumes the host has verified that mapping. It neither resolves a mailbox nor issues grants. There is no new package dependency or public HTTP operation.

## Change the form set without losing history

At stage revision 62505d55 the storage binding covers the whole ordered form set. A new binding can change comparison and attempt identities even for an unchanged sibling. Do not regenerate identities by replaying submissions.

1. Before switching, pause admission and dispatch for the affected stage. Take a verified restorable copy. Inventory the previous binding, package, form schemas, row IDs and versions, relationship links, receipts, grants, policy revisions and pending jobs.
2. In a migration transaction lock the current release and policy generations. Retain an immutable catalogue of old form IDs and digests with their labels, mappings and binding references. Link existing records and attempts to their original versions. Keep prior keyed comparisons readable under their original binding. Refuse ambiguous or missing mappings. Preserve receipt IDs, replay seals and original timestamps.
3. Build a new catalogue beside the old one. Reordering alone must preserve historical lookups. Start new, renamed, changed or reintroduced forms off with a fresh monotonic revision. Tombstone removed IDs. Revalidate unchanged settings against the current scope before carrying them forward. Reject expired forms for fresh entries and reconcile existing receipts through their original attempt rules. Do not recreate jobs.
4. Compare row, receipt, decision and job counts and identities before switching atomically. Roll back on mismatch. After new writes, reconcile the journal before reverting any pointer. Never roll back grants or replay uncertain jobs. Keep old schemas while any row, retry, restore or audit still needs them.

Retention remains separate. Preserve receipt and handled timestamps, including for retired forms. No new duration, reopening rule, leap-year convention or deletion permission is inferred here.

## Verification and limits

From the repository root with Node 24 and TypeScript 5.7 run

```sh
node --test internal/plugin/form-policy.test.mjs
tsc --strict --noEmit --module nodenext --target es2022 internal/plugin/form-policy.mts
```

Five tests and the strict type check passed locally. Exiting discards every setting and decision. A new instance cannot distinguish a historical receipt from a fresh one. Never feed restored receipts to an empty instance. The [two-form package exercise](forms-multiple.md) independently checks compiled schemas, token separation and projections.

Before integration, use an isolated PostgreSQL rehearsal with synthetic entries. Race two saves at one revision, disable during acceptance, change route while claiming a job, retry after a lost commit response and verify a single durable outcome. Reverse alert choices on the two forms and verify no backlog, fallback or cross-stage selection. Check restricted reads and edits before paging. Add, reorder, retire and restore forms while preserving old labels, references and retries. Interrupt the migration before and after the switch, restore a sealed copy and reconcile every receipt and pending job. Require independent review before connecting any screen or worker.
