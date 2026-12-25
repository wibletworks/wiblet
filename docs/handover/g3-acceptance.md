# Check an enquiry from publication to a mock email

**Status: the joined journey is pending.** Use this checklist alongside the [G3 handover](g3.md). A maintainer must be able to follow the published page through the visitor request, the admin and a local mail recorder. Leave a box open if the required runtime or screen is missing.

## What the component checks established

- [Package checks](../../internal/plugin/packages.test.mts) reopened Forms 1.0.4 and Resend 0.2.1 switched off. The two example forms produced the same reviewed build digest in preview and release. Only Forms was needed to compile them.
- [Visitor checks](../../apps/server/test/bridge-visits.test.ts) used a trial action. Fifty parallel confirmations matched fifty distinct committed receipts. Ten further submissions brought the unmarked count to sixty, then eight were marked. This used a separate test form.
- [Admin pages](../plugins/admin-pages.md) showed synthetic rows. [Operations](../plugins/operations.md) exercised permissions in a synthetic store. The [notification check](../plugins/email-admission.md) reopened saved decisions using a proposed consumer in memory. Forms 1.0.4 declares no email consumer.
- The [receiver](../../apps/bridge/recovery/receiver.md) staged signed bytes and advanced a cursor. The separate disposable migration rehearsal at `5759fc0c` used archives `8aad161` and `82d39190` with Node 24 and `umask 077`. It checked three stage restores and both rollbacks. That evidence excludes later runtime changes, Media migration, full effective permissions and recovery of a deployed installation.

## Evidence required from one isolated run

Record the exact commit, package and build digests, stage, test commands and redacted results. Use disposable storage, fresh stage identities, synthetic people and keys, and a local mock with no external delivery. Keep other stages closed. Stop if any fixture points to an existing installation.

- [ ] **Owner controls.** Run the PostgreSQL and Chromium owner-audit checks. Confirm a non-owner cannot set, approve or remove a key. A stage change must leave the other stages untouched. For ordinary owner actions, check that the audit identifies the actor, stage and decision without revealing a value. The separate key reuse acknowledgement must show only the time and stage. Confirm it identifies no owner, plugin or key. Verify revocation before a pending job can use the key.
- [ ] **Publish.** Review the exact package bytes and schema. Confirm preview cannot submit. Publish the approved copy to Test through the normal release path. Check the rendered action binds the reviewed form and digest. A new submission with an unapproved digest or to a closed stage must create neither a receipt nor a job. After the stage closes, retry an already confirmed submission with the same key and contents. Expect the original receipt and no new job.
- [ ] **Submit.** Send a unique enquiry from that page. Match its confirmation to one committed enquiry. Drop the response and retry with the same submission key. Expect the original receipt and one row. Changing the words under that key must leave the first row intact.
- [ ] **Open the admin.** Find that same enquiry in the host-rendered inbox and approved project view. Verify that a reader sees only permitted fields, a handler can make one versioned change and a stale edit fails. Revoke access and check the next request fails. A custom view gets a native fallback and no direct database or credential access.
- [ ] **Check notification decisions.** With no provider, keep the enquiry and observe zero sends. Enabling mail later must leave that decision unchanged. For a fresh enquiry, use a separately reviewed consumer declaring the generic transactional capability and an owner-approved mock binding. Commit one intent with the receipt. Match one mock request to that intent and the approved synthetic mailbox. Replaying the visit must create no second request. Hold an uncertain send for reconciliation.
- [ ] **Restart and recover.** Interrupt each side around commit and restart. Confirm the receipt, revision and intent agree. Rehearse restoration into an isolated replacement from the approved snapshot and contiguous signed intervals. Reject a gap or a foreign stage. Verify prior receipts, pending work and rollback before allowing writes. A staging cursor alone cannot establish recovery.

Record any missing evidence and unresolved failures before a release decision. Passing the mock exercise gives no permission to enable real mail or migrate a site.
