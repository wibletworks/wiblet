# The last print: three plugins on one Wiblet site

G0 design exercise · Proposed acceptance criteria, not test results or a commitment to ship a shop. Companion to Architecture 02 and the PostHog reference.

A gallery releases a limited print. An editor tests two product layouts. Two visitors try to buy the last copy. After payment the editor rolls back a broken layout. A staff member on a tablet hands over the print. Which parts of that day should the rollback undo?

**Only the presentation.** The previous release can put yesterday’s photograph back. It cannot bring back stock, restart a stopped experiment, reverse a payment or restore a permission.

## 1. PostHog: can a plugin change the visitor experience?

An editor opens Analytics beside History on the print page, compares releases and selects a confirmed sale as the goal. An external agent prepares another template in test. The reviewer sees both versions, their SEO output, data collection and the default shown without consent. Production activation is a separate, audited action.

- Freeze both designs, the default, allowed experiment key, targeting constraints and asset digests in the release. A live decision can select A or B, never supply new markup, change price or grant access. Bind activation to site, stage, release and policy generation. The host checks its own activation record against a fresh deployment generation on every rollout, including rollback. Without a match serve the default. A remote flag still assigning B is configuration drift to report, never authority to resume.
- Resolve before serving HTML. Cache only public variants by site, stage, release, route, locale and variant; never cache personal assignment or cookies in shared responses. Hydrate the served variant. Use one canonical URL, equivalent indexable content and no crawler-only tricks. Preview can force either variant without generating production events.
- Default to no tracking and the base layout when permission or policy is unknown. Enforce stop notices outside the CMS using short-lived policy with a documented maximum expiry. Never let a cached page bypass that check. On withdrawal stop local capture, clear pending optional data and recheck before dispatch. Do not promise recall of data already sent.
- A page script can see page data. Treat same-origin scripts as trusted site code after explicit review, not as sandboxed widgets. Prefer a narrow event adapter. Exclude checkout and admin from recording. Show stale results as stale; a provider timeout must not break a sale.

**Depth test:** the editor can stop the experiment without deploying. The provider cannot publish a third layout. A1 only needs consent-aware views, a confirmed conversion and a panel; experiments and replay remain optional A2 work.

## 2. Commerce: can a plugin own a business process?

Publish photographs, copy and a stable reference to the print. Commerce owns live offers, stock, reservations, orders and fulfilment. The editor sees which fields go live on publication and which take effect immediately. Test has its own inventory and simulated payments. Promotion never copies orders or credentials.

1. The page asks for an authoritative offer. If unavailable, show the artwork and “Purchasing temporarily unavailable”. Do not serve a stale offer in structured data. Reconfirm a changed price before charging.
2. Two visitors request the last copy. In a single plugin-owned transaction, check the offer version and available quantity, reserve once with expiry, and record the request key and result. A retry with the same input returns the original result; reuse with different input fails. Only the winner can start payment.
3. Use the provider’s idempotency facility and reconcile unknown outcomes before retrying. Verify notifications against the correct merchant, stage, amount and currency. Deduplicate provider events and guard the order transition itself. A return page is not evidence of payment. A payment after stock was released goes to reconciliation or refund, never a second fulfilment.
4. Commit the paid transition and an event record together. Forward only an approved projection to optional consumers. Neither analytics nor a tablet acknowledgement is part of the sale transaction.
5. Roll back the page. Resolve its reference against today’s service. If incompatible, disable buying rather than resurrect an old checkout. Keep paid orders accessible. For a planned shutdown stop new orders, drain and reconcile before removing access. Emergency quarantine stops execution immediately; preserve records for independent recovery.

**Storage decision to prove:** ordinary plugin fields do not need a database API. An operational plugin needs atomic conditional writes and an outbox in its own store. Start with an isolated service on the same self-hosted machine, no core table access. Require versioned export, restore, migration and reconciliation instructions. Restoring a backup must not replay provider side effects. No universal transaction manager.

## 3. Counter: can a plugin replace the entire working day?

The gallery chooses Counter as the staff home. Instead of Pages and Settings, staff see **Ready for collection**, **Scan receipt** and **Collected today**. The normal admin can still manage orders via Commerce. Counter supplies the experience, not another order database.

| Actor | Allowed in this example | Not implied |
|---|---|---|
| Counter staff | Look up a receipt and mark a paid order collected | Export customers, refund, publish |
| Editor | Preview layouts and read aggregate reports | Read receipts or activate production experiments |
| External agent | Prepare a test variant and inspect permitted diagnostics | Inherit installer rights, approve or publish |
| Analytics job | Receive an approved conversion projection | Query orders or follow customer references |

Counter declares a dependency on a versioned collection capability. The default screen, Counter, HTTP and MCP use the same operation, for example `commerce.collect(orderRef, expectedVersion, requestKey)`. Check the caller, delegation, plugin grant, site, stage and order state at commit. Two tablets scanning the same receipt must yield one transition. A lost response shows “Checking collection status”, not success. Reconnect by key and read the receipt before handover. Do not queue a blind offline handover.

Run the replacement on a separate origin with a restricted bridge. Keep trusted identity, stage, grant changes, approvals and a keyboard-accessible exit under host control. If Counter crashes, return focus to the corresponding order in the standard Commerce screen after reauthorisation. When Commerce fails or is quarantined the host rechecks dependent capabilities, suspends affected actions and provides a built-in status view with the reason. Counter must distinguish unavailable from an empty queue. Preserve local unfinished work separately from confirmed actions.

## Where the plugins meet

Commerce publishes a versioned fact, not an order object. A configured mapping might deliver the following synthetic example after consent checks:

```json
{"topic":"commerce.saleConfirmed.v1","occurrence":"evt_demo","release":"gallery_17","variant":"B"}
```

The trusted envelope binds site, stage, producer and audience. With permission the host issues an opaque, expiring, stage-bound reference to the actual exposure and consent record. Commerce carries it unchanged from reservation. The host resolves it against the destination’s declared purpose before each attempt, including retries. Missing, expired or revoked consent blocks dispatch. Never infer the exposure from the release active when payment settles. Without valid attribution omit it; without permission drop the optional delivery. No email, raw order ID, payment data or general record lookup. Deduplicate on stable occurrence per destination across retries. If the provider cannot deduplicate an ambiguous timeout, report uncertainty rather than promising exactly-once delivery. Commerce remains the financial record.

## Architecture changes worth proving

| Contract to add to the draft | Smallest useful check |
|---|---|
| Distinguish frozen output, live reads and revocable policy | Serve an old release after a sale and a stop notice. No stock change, no revived experiment. |
| Bind one plugin to another by capability, version and grant | Replace the analytics consumer without editing Commerce. Remove Commerce and show why Counter cannot run. |
| Separate durable occurrence from delivery attempt | Retry after a timeout, withdraw consent during backoff and verify no further send. |
| Specify recovery alongside each replacement surface | Crash Counter after commit but before acknowledgement. Recover the receipt without repeating the action. |

Keep G1 to the internal field. In G3 use forms to prove a durable receipt, filtered event and alternative inbox against the published operations. Replace the inbox without changing the form handler. Then try a synthetic last-item race before committing to transactional storage APIs. Test A1 alongside G4 only if authorised. None of this requires a real payment, production analytics or a general plugin marketplace.

For the next plugin after Forms, see the [Bookings contract exercise](bookings/README.md) for member scope, competing holds and independent recovery.
