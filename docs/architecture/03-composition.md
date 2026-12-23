# 03 · Plugins extending plugins

G0 proposal · [Plugin foundations](02-plugins.md) · [Site design](04-site-design.md) · [The last print](../plugins/plugin-scenarios.md)

**A plugin can publish its own extension points. Wiblet connects them; the author of each point defines what a valid result means.** Use declared contracts instead of importing another package’s internals or letting arbitrary callbacks mutate shared objects. This is a design fixture, not an SDK or a new delivery gate.

## What the operator experiences

A gallery already offers delivery. The manager adds Pickup, selects a staffed desk, then adds Lockers as another collection location. The checkout now offers delivery, desk or locker. No one edits a template because the site already renders the fulfilment choices supplied by Commerce. A custom map would still need an agreed frontend slot or a site change.

The install preview should read like a change to the business:

> **Add Lockers to Pickup · Test**
> Adds a collection option. Can read location and parcel size. Cannot read customer details or change totals. Needs a reservation service. If offline, desk collection stays available. No production changes.

Show who supplies the service, its destinations, new grants, affected screens and outstanding obligations before activation. Let an authorised operator inspect the chain and disable one location without losing the others. Do not show “Ready” until the chosen stage passes its checks.

## What the developer writes

Three independent package fragments. Names and shapes are illustrative. Each point has a publisher-owned, versioned specification with request and response schemas, limits, examples, error meanings and fallback rules. Package versions are separate from contract versions.

```json
[
  {"id":"gallery.commerce","points":[
    {"id":"gallery.commerce.fulfilment","major":1,"kind":"provider","select":"many"}
  ]},
  {"id":"local.pickup","points":[
    {"id":"local.pickup.location","major":1,"kind":"provider","select":"many"}
  ],"contributes":[
    {"to":"gallery.commerce.fulfilment","major":1,"as":"pickup","requires":true}
  ]},
  {"id":"box.lockers","contributes":[
    {"to":"local.pickup.location","major":1,"as":"locker","requires":true}
  ]}
]
```

`requires` means the contributor needs the target, not the reverse. Commerce does not depend on Pickup. Pickup supplies its own desk even with no location extensions. Lockers needs Pickup, not Commerce access. The host derives required installation edges from these declarations. Packaging a compatible alternative does not authorise it to claim another publisher’s namespace.

| Mechanism | Example | Rules |
|---|---|---|
| UI slot | Pickup adds a collection panel to Counter | Host mounts isolated UI with projected context. Many panels have explicit order; a replacement has one selected winner. |
| Provider | Pickup supplies a choice at checkout | A bounded query returns proposals, not mutations. Owner validates and combines. No network fan-out without a deadline. |
| Operation | Reserve the selected locker | Explicit command with permission, expected state, request key and status lookup. No automatic broadcast. |
| Event | Sale confirmed | After commit only. Filter per subscriber. Retry independently. Never a veto or a synchronous prerequisite. |

Start with these distinctions, not a universal “before anything” hook. A mandatory check must be declared as a blocking requirement of the owning workflow. Losing that check must not silently make the action legal.

## Follow one purchase

1. **Discover.** Commerce asks for options for a location zone and parcel size. Pickup asks its providers for locations using only permitted fields. Lockers returns an opaque offer reference, a label and expiry. No email, cart object or reusable user token crosses the boundary. A desk is a separate offer.
2. **Decide.** Commerce validates currency, shipping terms and total. It binds the selected offer to the cart version, provider chain including exact package and contract digests at every hop, stage, expiry and displayed price. Neither Pickup nor Lockers can amend the order. Expired or changed terms return to the customer for confirmation.
3. **Reserve.** The selected chain alone receives the command. Derive stable per-step keys from the checkout attempt, bound offer and step. Preserve the key across retries; a new selection requires the earlier hold to be resolved first. Lockers must atomically check capacity and record the reservation. A timeout means unknown, not failed. Look up the original attempt before retrying. Do not charge, switch to desk or ask another provider while unresolved.
4. **Settle.** Commerce coordinates payment and confirms the reservation, or cancels the hold on payment failure. A paid order with an expired hold enters reconciliation, not automatic fulfilment. Record ownership and outstanding holds durably before external calls. No transaction spans plugins.
5. **Observe.** Counter reads the confirmed collection state through an authorised operation. Analytics can receive a separately permitted projection. Neither has to know how the locker works.

## What Wiblet must enforce

- **Resolve before activation.** Verify publisher identity, exact package and contract digests, target versions and declared dependencies. Reject required cycles, duplicate contribution identities and ambiguous exclusive choices. Sort by explicit operator order then stable qualified ID. Optional absence must be visible. Separate installation dependencies from runtime calls: reject recursive call chains and bound total time and fan-out.
- **Grant each edge.** The host brokers a named call for this site, stage, purpose and principal. Intersect current authority with each explicit delegation and recipient grant, narrowing the data at each hop. For brokered fields, retain the original owner through each hop. Require both owner permission to forward for this purpose and an operator grant naming the source and recipient. A new schema cannot erase provenance. This controls brokered data, not arbitrary copying by code already given plaintext. Minimise inputs and isolate egress. Never pass parent credentials. Recheck at mutation. A provider’s own service credentials are not a route to act as the customer. A plugin cannot republish another plugin’s capability merely by declaring a wrapper.
- **Discover without special access.** An editor, HTTP client or MCP agent sees the same permitted operations, descriptions, schemas, examples, denial reasons and side effects. A provider callback is not a public user operation. An agent can inspect the installed point contract and prepare a compatible contribution in test; it cannot grant itself access or infer release rights from plugin access. See [release policy](08-publishing.md) and [shared service bindings](14-services.md).
- **Keep releases reproducible.** Pin frontend contributions and compatible contracts. Bind live endpoints, secrets, grants and health separately per stage. Export the dependency lock and owned data, not credentials. On restore, verify the chain and reconcile pending reservations before enabling writes. Never replay a payment from an export.
- **Protect existing work.** Removing a provider stops new selections first. Drain outstanding reservations against their original provider and contract before normal uninstall. If quarantined, revoke immediately and retain a host-visible recovery record for manual reconciliation. Never transfer existing orders to a new provider by name.

## Acceptance cases for the draft

| Change | Expected result |
|---|---|
| Install all three in reverse order as one plan | Resolve Commerce, Pickup, Lockers. Same bindings regardless of discovery order. |
| Remove Pickup from that plan | Reject Lockers before mutation. Commerce alone still works. |
| Lockers supports only location v2 | Identify the incompatible edge; keep the active v1 installation unchanged. |
| Lockers requests customer email through Pickup | Deny even if Commerce may read it. No raw data in logs. |
| Pickup legitimately reads a cart total and adds it to its location schema | Deny forwarding without Commerce permission and the explicit operator grant. |
| Upgrade Lockers between selection and reservation | Expire unreserved offers or drain on the pinned version. Never reinterpret an old reference. Keep in-flight holds on the original chain. |
| Locker provider fails before selection | Omit lockers with an explanation. Desk and delivery remain available. |
| Provider fails after reserving but before replying | Recover by original key. No second reservation or charge. |
| Disable Pickup with a paid locker order | Block normal removal pending reconciliation. Emergency quarantine remains possible. |
| Install another collection panel in Counter | No change to collection permissions or order ownership. |

**Claude review:** adopted exact-version binding during upgrades and origin-aware forwarding. Both still require runtime evidence.

## Smallest proof worth building later

Use the planned forms exercise, not a checkout. Forms declares a receipt panel. An independent inbox plugin fills it and exposes a badge slot. A third package contributes a badge using only a permitted status code. Remove the badge, then the inbox: the receipt survives and the standard view returns. Try an undeclared field and an incompatible version. Require an unfamiliar developer or agent to reproduce this from published documentation without a core patch.

That proves nested discovery, projection and fallback, not distributed reservations. Test the latter separately with synthetic failures before adopting a service protocol. Defer marketplace infrastructure, a general workflow language and arbitrary middleware.
