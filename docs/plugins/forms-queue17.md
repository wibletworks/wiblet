# Forms notifications on Test

## What an owner can rely on

Installing [Forms 1.1.1](../../plugins/forms-1.1.1/guides/use.md) and an email service leaves notifications **off**. This candidate has no live notification control. Its recorder holds only synthetic job IDs. It cannot confirm mailbox delivery. This offline check provides no inbox or visitor endpoint. Enabling alerts later must apply only to new entries for the approved site, stage and form. If approval ends, leave the entry intact. An uncertain send requires reconciliation before any further action. Never switch providers or replay old entries to clear it.

The four read-only leases in the rehearsal cannot enable notifications. The archived package’s agent restriction describes an earlier design. For current policy use [Full Owner and Never expires](../specification.md#full-owner-and-never-expires). When an owner operation is available, Full Owner can perform it under the same policy and the creator’s continuing ownership. Existing scoped grants stay scoped. Independent human or device proof must still come from the required person or device. The rehearsal used a human MFA session and mock approval.

## Independently observed database run

Only signed source `384d812f99cd1253200d59538c3137852736736d`, tree `db1bbf97a135a19542cf614cbcb1df8591acc730`, has this result. Its parent was `dbccb542`. The earlier publication rehearsal used a direct synthetic read seed and in-process approval. Queue17 retained those boundaries and added separate synthetic bookings. The operator keeps the raw records privately, apart from application data and this repository. Never reuse the spent allocation.

The outside observer verified three fresh PostgreSQL 17.12 systems before provisioning. Their management, Test and synthetic Prod identifiers were respectively `7723487032961690258`, `7723487036933200575` and `7723487039815166694`. The run covered synthetic MFA, Test publication at generation 1, the authorized signed OFF exchange, four read leases and local HTTP read checks. Injected rollback left zero queue rows. Retrying an identical booking returned its original receipt. Competing claims produced one winner. The fixture recorded one generic in-memory capture.

Before teardown, independent SQL readback found three attempts, each linked to history, a decision, a dispatch row and a job. It verified transaction identity for the immutable writes. The two durable intents matched the following outcomes.

| Form | Job state | Intent | Reason |
| --- | --- | --- | --- |
| Enquiry | Done | Yes | Recorder confirmed once |
| Enquiry | Unknown | Yes | Reservation acknowledgement lost, stale retry refused and simulated boot change reaped the job |
| Question | Claimed | No | Approval withdrawn before dispatch |

Only Enquiry retained mock approval. All four restricted roles received SQLSTATE `42501` on queue reads. Both driver and monitor exited zero. Synthetic Prod stayed unchanged across 144 samples. The 478-entry inventories matched byte for byte after cleanup. This covered neither a full database restore nor a process kill. The run did not exercise visitor HTTP submission, browser approval, a real mailbox or any external email provider.

## Package provenance

The original [historical test fixture](../../tools/forms-notices/history/README.md) preserves the five Forms 1.1.0 files from draft #183, commit `8b83957a61b3dd8c22f8d7098ddd63955402cae7`. Queue17 used 1.1.0. The [1.1.1 developer guide](../../plugins/forms-1.1.1/guides/build.md) corrects the authority guidance. Only the version and two guides changed. Site examples, data definitions, retention declarations, rights and the optional `email.transactional` contract are identical. The separate 1.0.4 package stays untouched.

| Version | Package digest | Two-form test build digest |
| --- | --- | --- |
| 1.1.0 archive | `c1e4a7f7e38dade6490591c469d8a19ac4aaf21576552f94fbeac22d8d402341` | `7d100b5b2bd05e5650cd68619cf712a1b41f2dbd7a40d3997f171d621d2d2842` |
| 1.1.1 candidate | `3fea2e6d39ebb402118eec70571c41c335d0af7847977817334847992f3d9a01` | `5d081d41e474641b587d91b055ffd97e32db48d7f1183b87fb68cb2d5b1789fb` |

SDK and registry maintainers should inspect the new pin separately, rebuild both form definitions and review the stage-specific consumer binding and approvals. The compiler binds form identity to the package, so both definition digests change despite unchanged field schemas. Do not replace a historical lock, grant, receipt, queued decision or release in place. Do not infer approval from installation. Use the [offline inputs](../../tools/forms-notices/inputs.mjs) to reproduce these test builds.

## Current release compatibility check

This separate source slice targets main `17420e742cef99fbbae118bea71b35f42ef2afbd` (#173). Run with Node 24 from the projected source root.

```sh
node --test tools/forms-notices/released.check.mjs internal/plugin/providers.test.mts apps/bridge/test/jobs.test.ts
```

The [check](../../tools/forms-notices/released.check.mjs) uses the unchanged public OFF installer and inventory, compiler and [generic registry](../../internal/plugin/providers.mts). It checks both immutable package and build digests, rejects swapped guides under an existing version and exercises the 1.1.1 candidate with two distinct form definitions. The synthetic recorder declares only the generic email capability. Both packages stay OFF. An exact inventory check precedes each use of separately reviewed fixture bytes. The released inventory does not expose a retained byte snapshot. Never use this test shortcut as an installed runtime resolver.

The [Test resolver](../../apps/server/src/installed-form-notice.ts), [admission](../../apps/bridge/src/form-notice-admission.ts) and [worker](../../internal/plugin/form-notice-worker.mts) are unmounted. This check scripts approvals, leases, SQL answers and job storage. It refuses stale policy or registry generation even with a matching approval, mismatched receipt attribution, replay after a lost acknowledgement and capture following withdrawal. It adds no database grants, endpoint, loader, publisher, provider adapter or management operation. No database pass transfers to this tree.

## Handoff for the assembler and registry maintainer

1. Preserve the current main compiler, user policy, registry and package store. Reopen the exact retained packages under the installation lock. An installed OFF pin is evidence of identity only. Bind an independently approved registry generation to the Test stage lease and locked notice policy. Never derive it from publication generation as the private Queue17 fixture did.
2. Take the form gate from the stage policy’s `admitIn` in the winning visitor transaction. Pass the actual operation writer and the same SQL client through entry, journal, policy receipt, decision, optional job and reservation. Check shared transaction identity and rollback. Queue17 used a supplied gate and a placeholder entry writer.
3. Before capture, recheck `pendingIn`, the original immutable receipt, current owner or creator authority, release, policy, route, grant expiry and registry generation under the corresponding locks. Reject a withdrawn or changed route without fallback. Use one shared revision comparison for all workers. A missing confirmation stays uncertain.
4. Require a fresh independently observed allocation to test the combined path. Include disabled and unavailable receipts with no job, two approved form routes, retries after enablement, competing workers, withdrawal and recovery. Compare native and MCP access under identical current authority. Keep all transport synthetic.
