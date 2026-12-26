# 14 · Shared services and providers

G0 · Shared capabilities and a common email provider are product direction. Names and mechanisms below are proposed. [Composition](03-composition.md) · [Operations](13-operations.md) · [Bridge](07-bridge.md)

**Configure email once.** Forms decides when to notify the office. Shopfront decides what an order confirmation says. Neither knows how to talk to Resend. Wiblet resolves a versioned service contract to the chosen provider. No provider is bundled as a requirement. Use the existing contribution registry, not a second plugin framework.

## Operator journey

In Settings → Services → Email, connect a provider once, verify the sending identity, choose a default sender and check the list of consumers. Show readiness separately per stage. Production uses the selected provider. Test and development default to a local capture inbox with no external delivery or production credentials. A new consumer inherits the binding automatically once granted its declared purpose. Never auto-select the last installed provider.

| Consumer | Owns | Allowed use |
|---|---|---|
| Forms | Notification layout and destination rule | Send a submission notice to a configured team recipient, not arbitrary addresses supplied by visitors |
| Shopfront | Receipt template, order details and trigger | Send a receipt to the verified order recipient |
| Wiblet | Invite and account recovery workflows | Send a purpose-specific transactional message when configured; keep a local recovery path independent of email |

Show the selected provider, permitted senders, pending messages, failures and consumers affected by a switch. Configure branding centrally with per-purpose templates and authorised sender overrides. No provider key fields in consumer settings. A plugin may add an email settings shortcut, not a second configuration store. No shared access to other plugins’ messages. Marketing and bulk mail require distinct grants, consent and suppression handling; a receipt permission never implies them.

## Contract and binding

Illustrative declarations, not vendor API calls:

```json
[
  {"plugin":"forms","uses":"email.transactional","major":1,"purpose":"submission.notice","requiredFor":"notify"},
  {"plugin":"shopfront","uses":"email.transactional","major":1,"purpose":"order.receipt","requiredFor":"sendReceipt"},
  {"plugin":"resend","provides":"email.transactional","major":1,"as":"resend"}
]
```

One logical installation default, resolved per site and stage to one active provider per service. Core maintains the email vocabulary and routes calls; the provider owns vendor translation and scoped credential references. Plugins can publish additional contracts through the same system. A provider operation with side effects is a targeted command, not a query callback or broadcast event. A new provider must implement the same required contract and report optional capabilities such as attachments, delivery lookup and regional restrictions. Validate consumers before switching. Do not silently drop attachments or change destinations.

The broker checks caller identity, stage, approved purpose, recipient rule, sender, limits, data forwarding rights and message size. Supply a host-resolved recipient reference, versioned template and minimum permitted fields, not raw order or submission records. Keep sensitive tokens out of logs and previews. The transport sees what it must send; show that disclosure before binding. Deny direct mail credentials and transport egress to consumer plugins. Review other network grants separately; do not claim to control external systems once plaintext is shared.

Expose configuration, readiness, test delivery, status and controlled retry through the common operation registry. Never grant arbitrary send access because an actor may inspect status. Visitor forms use a narrow Bridge submission, never a public send endpoint. The Bridge durably hands off the submission for processing; an offline admin may delay mail. A receipt means stored, not delivered.

## Delivery and recovery

1. Persist a business event with an outbound intent in the same local commit. Deduplicate by site, stage, source event, purpose and recipient identity. Pin the approved rendered payload or immutable inputs, routing generation and provider binding. Protect payloads at rest and expire them by policy. Recheck current restrictions before dispatch.
2. No provider? Keep optional notifications visibly disabled. Accept and store an enquiry if storage is available; show the operator “Submission saved, notification unavailable”. No automatic backlog sends on later connection. Block enabling workflows that require mail until the required binding is ready. Do not roll back a paid order when its receipt fails.
3. Distinguish queued, provider accepted, delivered where evidenced, bounced, failed and unknown. Authenticate and deduplicate provider callbacks, including late callbacks from a replaced binding. Respect suppression and quotas across consumers. Retry only safe failures using the same logical key and provider guarantee. An uncertain acknowledgement needs reconciliation; never automatically fail over or resend. A deliberate resend is a new audited intent with a duplicate warning.
4. A switch sends new work through the new binding. Drain existing work on its pinned binding if authorised, otherwise hold for reconciliation. Revoke immediately on quarantine. Never replay mail after restore, rollback or stage cloning. Export contracts, settings and dependencies, not live secrets. Verify fresh bindings before dispatch.

## Change control

Settings prepares a change, never a live switch. Under [Full Owner and Never expires](../specification.md#full-owner-and-never-expires) require the same explicit approval as for an owner for production provider, routing or sender changes, showing prior and new recipients of data, sender identities, affected consumers and outstanding mail. Pin the binding generation to the reviewed stage change and recheck at activation. Ordinary publishing grants never confer service administration. Emergency suspension stops dispatch without rerouting.

**Claude review:** adopted capability-level dependency checks and separate production binding approval. Test that Forms can activate without mail and a content publisher cannot switch the sender or provider.

## Scope and proof

Prefer service contracts for genuinely interchangeable transport, not business semantics. SMS and storage may fit later; payments and fulfilment require explicit ownership and settlement rules. A provider-specific feature can remain optional. Reject magic equivalence between vendors.

Use synthetic Forms and Shopfront fixtures and two local fake transports. Configure one binding, enable both purposes and verify each sends exactly its permitted payload. Deny a visitor-selected destination, unauthorised test send and cross-plugin status read. Simulate a timeout after acceptance, switch providers, then deliver a late callback. Expect one original message and no duplicate. Restore into test and assert zero outbound sends. These are planned checks, not runtime evidence.
