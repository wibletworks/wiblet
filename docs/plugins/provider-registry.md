# Choose an email provider for Forms

**Offline preview.** This [registry](../../internal/plugin/providers.mts) models an owner’s choice for one site and stage. There is no settings screen, installed provider, queue, capture inbox or email delivery here. The [checks](../../internal/plugin/providers.test.mts) use invented packages and keep decisions in memory.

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

These fragments match the declaration examples at `1db2afb`. Forms at `f9c17ef` keeps the matching notice in a check fixture outside its manifest. [Resend 0.2.1](../../plugins/resend/plugin.json) uses `mail-key` and `sender` for its own offer. The [combined example](email-admission.md) projects the actual references and pins. The former dotted name must never supply credentials. The dummy SMTP role demonstrates substitution only. No SMTP transport or package support is implied.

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

The 38 checks passed on Node 24.22.1. They cover provider changes with the same consumer, separate stages, suppressed replays, denial after revocation and changed inputs. Exiting discards all state. Agents cannot grant permissions, select real providers or trigger delivery through this example. The [separate PostgreSQL exercise](email-admission.md#try-postgresql-with-the-forms-examples) demonstrates atomic admission and duplicate suppression with synthetic stage permissions. It does not test live dispatch, recovery or active package installation.
