# Reuse one plugin in several places

**Offline host proposal, version 1.** No settings screen, live submission or dispatch has been enabled. The [two-form storage exercise](forms-composed.md) tested different IDs. This [model](../../internal/plugin/instance-model.mjs) separately tests several placements of one ID in memory.

## Owner and staff walkthrough

Install one reviewed version on Test. Give the short question the ID **question**. Place it on Home and again in the Contact footer. Place **enquiry**, which asks for a day as well, in the main Contact section. Keep the privacy explanation beside each Send button.

| Owner choice | Expected result |
| --- | --- |
| Edit question | Both placements share the edit. Enquiry keeps its own settings. |
| Set a Test default | Existing instances keep their choices. New instances start with alerts off. |
| Apply that default to question | Review its exact values and both placements first. A later default change needs another explicit application. |
| Override question | Only future decisions for that ID use the override. If another owner saved first, reload and review again. |
| Move to another stage | Check that stage independently. Never assume Test approval carries over. |

For a synthetic check, set the question rush limit to one. Submit from Home and then the Contact footer within a minute. Look for two receipts with different page and placement labels. The second is **Set aside in a rush**. Check it separately from spam. A fresh enquiry on Contact starts its own count. A retry of the first question keeps its original result and adds nothing to the count.

The rush setting is experimental. An alert preference alone cannot send mail. A future screen should distinguish **Off**, **Unavailable** and **Requested** using the committed notice decision. Never present a request for a grant check as a queued alert. Check Enquiries even when alerts are unavailable. Turning alerts on must never send old enquiries.

## Developer and design contract

One installation belongs to one site and one isolated Bridge stage. Instances are stable records inside that installation. Adding another instance needs no new stage, container, package copy or deployment. Reuse an ID only for exactly the same reviewed definition. Different workflows get different IDs even if their fields match. Use an instance picker and show every affected placement before saving. Project dashboards need the [existing read and handling checks](forms-dashboard.md) before filtering, counting or showing attribution. No new read right is implied.

The proposed storage keys below are logical constraints for a later migration. The executable model holds a single immutable reviewed release in memory.

| Record | Key and immutable data |
| --- | --- |
| Installation revision | Site, stage, installation ID and generation. Pin publisher, plugin, contract, version, package digest, release ID and candidate digest. |
| Instance definition | Stable installation and instance ID plus revision. Bind the exact schema and operation digests from the reviewed build. Keep old definitions available for old receipts. |
| Placement | Installation revision and placement ID. Reference one instance definition and the approved page ID, path and file digest. Allow multiple slots per page. |
| Defaults and instance revisions | Append by scope and revision. Save actor and approval evidence in the future durable host. Each instance snapshots exact values and the defaults revision it reviewed. |
| Attempt receipt | Unique stage-local attempt reference. Preserve its original source, instance revision, comparison binding, count, rush decision and final notice linkage. Never reconstruct attribution from the current catalogue. |

The test uses the [Forms pin](forms-upgrade.md) and both compiled schema digests. The three-slot catalogue, operation and candidate digests are synthetic. A second survey example exercises equal schemas. This API is host-only. No submitted URL, Referer, form value or project script supplies source metadata.

- Construct `instanceModelV1(catalogue, stageKey, clock)` once per exercise. Provide a validated catalogue, fresh 32-byte test key and trusted integer Unix seconds. The test catalogue shows the exact closed shapes. The model checks structure and consistency. The stage host must independently establish approved bytes and current authority.
- Call `edit(proof, change)` with an already authenticated, expiring stage-owner decision. The proof binds the installation revision, instance and schema, expected instance and defaults revisions, and exact change. Null instance and schema select defaults. A null change snapshots current defaults for one instance. Otherwise supply exactly rush (integer 1–60) and alerts (boolean). The proof value is inherit or the SHA-256 hex digest of the JSON array [rush, alerts]. No arbitrary configuration, route, secret or address is accepted. Defaults start at 60 and off. A stale comparison fails without mutation.
- Call `issue(placement)` on a fresh reviewed page render. The experimental i1_ key binds the entire source through a placement digest. Verify against a trusted slot selected by the server before looking up receipts. The existing form-only attempt parser cannot consume this key. Review a versioned placement-aware renderer, action route and parser together. Preserve the original form digest for validation. Reject ambiguous slots and never fall back to an unbound key.
- Call `accept(placement, token, comparison)` with the host comparison digest for validated input. Matching retries within 24 hours return the same frozen receipt with fresh false. Changed comparisons fail. Reconcile expired attempts before starting another. The rolling window counts fresh admissions younger than 60 seconds across all placements of this instance. Retain separate stage and address protections. No raw answers enter the model.

## Operation, migration and review

At 913d8342 the signed transaction still needs the [two narrow checks](forms-composed.md). Resolve the exact instance policy and current stage grant for the winning operation, then link the same receipt, journal, policy revision and notice before commit. Only a fresh check-grant result can proceed to the existing email.transactional authority check for Forms. Require exact per-instance approval and route generation. Save unavailable if absent. Hold obsolete pending work. Never borrow another route, reroute, fan out defaults or backfill a replay. The model has no real proof verifier, route resolver or worker.

Under one transaction lock the active release and instance, compare both revisions, deduplicate, advance the shared rush count and append the immutable result. Rehearse concurrent placements and owner edits, lost commit responses, retirement and restore. Carry counts across releases by stable instance ID. Retire removed IDs and preserve history. Require a fresh review with alerts off for a changed schema. Keep legacy attribution unknown where the prior evidence lacks a placement. Never guess a page. Preserve old comparison bindings during rollback. The in-memory maps cannot survive restart or coordinate writers. Do not promote this prototype to a request handler.

From the repository root with Node 24, developers and reviewing agents can run

```sh
node --test internal/plugin/instance-model.test.mjs
```

Expect six [synthetic checks](../../internal/plugin/instance-model.test.mjs). If a binding fails, compare every reviewed source component and generation. For stale edits reload both revisions. Never weaken the check or replay saved requests to repair history. No database, server, mail or network is needed.
