# Choose an email provider for Forms

**Offline preview.** This [registry](../../internal/plugin/providers.mts) models an owner’s choice for one site and stage. The [package preview](#review-off-packages) checks installed copies while both remain off. There is no settings screen, queue, capture inbox or email delivery here. The [checks](../../internal/plugin/providers.test.mts) use invented packages and keep decisions in memory.

## For site owners

Forms can keep an enquiry even when an alert cannot go out. In this proposal, you choose the office mailbox and approve which plugin may send a new enquiry alert. Review the sender, destination, provider and what it will learn before approving. A person who can read enquiries or publish a site gets no such permission.

For example, select the dummy SMTP provider in Development and Resend in Production. Approve each separately. Installing another provider changes neither choice. Without a choice there is no fallback. Start with local capture in Development and Test and alerts off in Production. Both mean no external job. The example exercises external routing decisions with synthetic data only.

| Recorded result | What it means | What to do |
| --- | --- | --- |
| Alerts off | No external alert requested | Read the entry in Forms. Turning alerts on affects new entries only. |
| Alerts unavailable | No approved route could be used | Check this stage’s selection, installation, version and permissions. Read missed entries directly. |
| Alert requested | An intent is ready to record | Check job status separately. This proves no delivery. |

Changing provider or mailbox holds earlier queued work for review. Never send the backlog automatically. If an attempt may have reached the old provider, reconcile it before deciding on any deliberate new send.

Use a different external credential per stage. Only an explicit owner override after a warning may duplicate an external credential. Enter and seal it independently for the other stage. Never copy stage runtime keys, authorisations, databases or jobs. See [stage secrets](../architecture/07b-secrets.md). The registry accepts no credential values.

## For plugin authors

These are **manifest fragments** for contract 1. The Forms consumer adds the following optional request. It has no provider dependency, endpoint or secret.

```json
{
  "settings": {"office": {"type": "email", "required": true}},
  "uses": [{"service": "email.transactional", "major": 1, "purpose": "submission.notice", "recipient": "office", "template": "submission.notice.v1"}]
}
```

A synthetic Resend package offers the following role. The two names refer to the provider’s own declarations. Its complete package also needs the required sender setting, scoped secret declaration and reviewed destination.

```json
{
  "provides": [{"service": "email.transactional", "major": 1, "secret": "key", "sender": "from"}]
}
```

For an eligible accepted enquiry the only allowed notice is

```json
{"uses":"email.transactional","major":1,"purpose":"submission.notice","recipient":"office","template":"submission.notice.v1"}
```

The manifest calls the capability `service`. The notice calls it `uses`. Do not include visitor fields or let a visitor choose the recipient. A new purpose, recipient rule or major needs a separate contract review.

Forms 1.0.4 keeps the matching notice in a check fixture outside its manifest. It has no service grant or provider dependency. [Resend 0.2.1](resend-api.md) offers the generic service and refers to `mail-key`. Its offline profile still needs host enforcement. The dummy SMTP role demonstrates substitution only. No SMTP transport or package support is implied.

## For host developers

Follow the [shared service design](../architecture/14-services.md) with explicit stage selection. No installation default applies here.

1. Supply trusted host records. Validate package files and version history first. Project the single role and exact publisher, ID, version, contract and lowercase SHA-256 digest from the same immutable snapshot. Register each installed package once per site and stage. This model checks pin equality and role compatibility. It cannot establish the origin of bytes or authenticate records.
2. Pass a Registry for this site and stage. Use stable site, stage and event IDs of 1–128 ASCII letters, digits, underscores or hyphens. Select one Binding for the capability and grant each approved consumer a separate owner Grant with right `notify`. The grant pins both packages, scope, service, major, purpose, template, recipient, sender and secret references, and the current positive generation. Preserve a rising generation across changes to packages, permissions, sender, recipient, credentials or route, even when switching back. The host must protect this history against rollback.
3. Call `decide(registry, event, enabled, input, prior)` in the future entry transaction. Authenticate the consumer and supply its pin, the accepted event ID and one stable lowercase job UUID. Set enabled only for an eligible event with explicit stage permission for external alerts. Pass the parsed notice as input. Use `'new'` only on a fresh insert. On replay load the original decision. Missing historical evidence or conflicting event identity requires investigation.
4. Commit the decision alongside the entry, unique by site, stage, event, purpose and recipient identity. Persist off and unavailable markers through the replay horizon. Insert a job only when enqueue is true. Replays return the first decision with enqueue false. A decision belongs to the host. Show consumers only the status.
5. For a claimed pending job, reload current policy and call `request(registry, event, enabled, decision)` with the independently loaded event. An undefined result holds the job. Success yields a host-only DispatchRequest with stable IDs, both pins, generation and closed notice. Resolve approved addresses privately under that generation. The future worker and secret gate must still enforce eligibility, limits, revocation, exact payload and destination, reservation, retry safety and reconciliation. No dispatch is performed.

## Reproduce locally

Developers and agents can run this from the repository root with Node 24. No install, key or service is needed.

```sh
node --test internal/plugin/providers.test.mts
```

The 38 checks passed on Node 24.22.1. They cover provider changes with the same consumer, separate stages, suppressed replays, denial after revocation and changed inputs. Exiting discards all state. Agents cannot grant permissions, select real providers or trigger delivery through this example. Durable job storage, concurrent claims, recovery, activation and live stage isolation remain untested here.

## Review OFF packages

A match means the selected packages declare compatible roles. Both stay off. Installing a second provider changes nothing. Review a new choice separately on each stage. If a review fails, check the stage, permission and reviewed package versions before trying again. No alert is queued or sent.

The [host preview](../../internal/plugin/provider-preview.mts) accepts `previewBinding(host, choices)`. Supply one stage’s [private OFF store](offline-store.md), the current installation, site, stage, database, pairing epoch and registry generation, plus two stationary file maps from the reviewed snapshots. Keep registry generation independent of release and form revisions. The choice repeats the scope and names the actor, human creator, service, major and exact consumer and provider pins. Forms itself requests only the capability.

- No choice returns `off`. Multiple choices, missing or changed bytes, stale authority and incompatible roles return `unavailable` without a path or provider response.
- A single validated choice returns `matched` with a host-only registry. Its two registrations are disabled and it carries no send grants. Keep provider references out of consumer responses.
- The trusted host’s `hold(choice)` must authenticate that exact selection and return the scoped `email.transactional.review` right for the same actor and creator. For an agent, verify the human creator and every issuing grant against the [agent authority rules](../specification.md). Reject a missing scope. Keep `current()` false after revocation, even if the creator later regains ownership. The preview rechecks after reading the store and before returning a match. The tests simulate the authority source. This adds no agent endpoint or permission to activate a provider.

Run the [focused check](../../internal/plugin/provider-preview.test.mts) with Node 24 on a local POSIX filesystem.

```sh
node --test internal/plugin/provider-preview.test.mts internal/plugin/providers.test.mts
```

The 44 checks passed on Node 24.22.1. The preview uses private temporary stores, removes them on exit and tries two synthetic providers with the same proposed Forms consumer. It adds the optional declaration to a temporary copy under a new version. The packaged Forms 1.0.4 remains unchanged and cannot match without that declaration.

Before activation, authenticate the stage store and current owner or delegated authority under locks. Persist one approved choice per stage with a rising generation, conditional updates, revocation and audit. In PostgreSQL, bind the original receipt and decision to the same transaction as the enquiry and any job. Prove rollback, duplicate workers, withdrawal and restore holds independently. Recheck the exact approved route and credential availability at dispatch. The preview has no SQL or worker dependency.

## Test receipt and recorder integration

**Unconnected preview.** The installed Test visitor still requires alerts off. An owner can install packages without enabling mail. A pending Forms receipt alone cannot authorize delivery. The following check uses synthetic approvals, the current Forms 1.1.1 and Resend package files, and an alternate recorder package. It makes no HTTP request and uses no mailbox credentials.

Run `node --test tools/provider-stage/offline.test.mjs tools/forms-receipts/offline.test.mjs apps/bridge/test/jobs.test.ts` with Node 24 and workspace dependencies. The suites use scripted database responses. They exercise receipt creation, stale authority, duplicate claims, lost acknowledgements, intake closure and counts. No prior Git revisions, services or cleanup are required.

For the integration owner, [noticeLinkIn](../../internal/plugin/provider-journal.mts) reads the winning [Forms receipt](../../apps/bridge/src/forms-receipt.ts) on the same client before inserting the operation journal. Use its `job` and `noticeGeneration` for the journal and pass the job to [confirmation](../../apps/bridge/src/plugin-operation-scope.ts). Off and unavailable yield two nulls. Never turn those receipts into jobs. Queued confirmation checks the existing Test provider policy, evidence, Forms receipt, operation and initial waiting revision in the same transaction.

The host must independently authorize the Test owner, creator, all grant ancestors, installed package copies, selected generation and open intake through each commit. Keep the installed visitor OFF until its writer and deferred trigger both support this workflow. The [recorder](../../internal/plugin/provider-journal.mts) requires an explicit `test-recorder` host and a claimed Bridge job. Each `transact` must use fresh held authority, roll back on error and finish committing before returning. Only the first transaction can reserve that revision. The second checks the original intent, lease, receipt and current approvals before recording completion. The inert recorder runs without an adapter. The synthetic Resend capture runs the pinned adapter locally without sending an HTTP request or email. Only expired pre-reservation claims can return to the bounded Bridge retry schedule. Reap an expired sending lease to unknown and reconcile it manually. A lost acknowledgement requires a fresh status read. Never automatically replay an uncertain outcome.

The [shared admin and MCP service](../../apps/server/src/provider-summary.ts) counts each receipt once by latest state for one reviewed package digest and `submission.notice`, or separately for unassigned receipts. Recorded means synthetic completion. Require access to the entire group, including historical generations. Deny partial readers. Bind the installation, site, Test database UUID as destination, epoch, reviewed core revision and `summaryResource` under the same current rights on both surfaces. The proposed `core_provider_summary_v1` takes an empty object. No route, UI or agent tool is installed here. Database grants, trigger behavior, concurrent commits and recovery still need an isolated PostgreSQL exercise.
