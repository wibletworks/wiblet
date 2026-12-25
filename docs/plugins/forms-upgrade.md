# Review the Forms 1.1.0 consumer upgrade

Start with the [owner manual](../../plugins/forms-1.1.0/guides/use.md) and [developer guide](../../plugins/forms-1.1.0/guides/build.md). This is a second offline package for the same plugin ID. Keep [1.0.4](../../plugins/forms/plugin.json) intact. Select one exact version per stage. Do not load both into the same active set.

## Verify locally

From the repository root with Node 24 and the pinned Git objects already present, run

```sh
node --test tools/check-forms-upgrade.mjs
```

The [seven checks](../../tools/check-forms-upgrade.mjs) passed on Node 24.22.1. They read both package folders as data, materialise pinned host modules in a temporary directory, compare package declarations, inspect the consumer role, retain two disabled copies, compile previews, exercise in-memory enquiry operations and check simulated stage approvals. Temporary copies are removed at completion. No package code, network, live settings, mail or database is involved.

The [multiple-form exercise](forms-multiple.md) also uses the in-memory operation engine at 62505d55. The host modules come from the local store and declaration revision 2ce2a1a3, consumer-aware inspector 17e08024, compiler 4c23e35c, operations 01fea19e and registry 90549fb4. Full revisions are in the checker. The earlier folder inspector at 2ce2a1a3 rejects settings and uses even though its store accepts them. A checkout missing any pinned object cannot run this cross-branch rehearsal. Use the reviewed integration checkout with those objects available. Do not substitute branch tips or relax validation.

## Verify the exact bytes

| Item | SHA-256 |
| --- | --- |
| Original 1.0.4 package | `b645af4528831ff68903b284ac6e801e0ada878fcc3553b6323503a7746877bd` |
| Reconstructed test-only 1.1.0 at 01fea19e | `8590d879eb0e561728cec05f8695de3dbdde967fd7b073f31c3d4f024aae2755` |
| New 1.1.0 package | `c1e4a7f7e38dade6490591c469d8a19ac4aaf21576552f94fbeac22d8d402341` |
| Raw [new manifest](../../plugins/forms-1.1.0/plugin.json) | `29b08e3157f23c18b835f8c9bf6a82fdfd17e7a7239dfc407417fe7cad385e36` |
| Unchanged table schema | `ddb1b29e3867e1cc5bc7cf7f842c4cf1fe7f7fefaa8206af27f2647199b17a29` |
| Synthetic two-form build | `7d100b5b2bd05e5650cd68619cf712a1b41f2dbd7a40d3997f171d621d2d2842` |

The combined test rewrote the old manifest in memory. The new manifest has the same parsed declaration with different formatting. Its package includes revised guides and two examples binding privacy explicitly. The old package’s rehearsal files stay with 1.0.4. The real consumer is publisher **wiblet-works**, ID **forms**, version **1.1.0**, contract **1**. History containing the invented 1.1.0 must reject these different bytes. Keep that test history isolated. If it was ever retained as an installation, stop and assign a new version through review.

## Join the stage, worker and recovery checks

1. Capture the new folder unchanged. Replace synthetic manifest construction with the raw reviewed bytes. Use the validated package digest for the consumer pin and the separate raw manifest hash for registry evidence. Derive the consumer role from this same snapshot. Do not trust a supplied service name, generation or recipient.
2. Rebuild both form digests and the operation and candidate digests for the actual site. The example uses compiler 1.0.0 and the SHA-256 of the text `draw`. Its question asks for email and message. The combined test used message, day and private with a placeholder digest. Either compile that separate synthetic form or update its submission and answer assertions together. Retain eligible older forms with their original schemas and retry identities.
3. Recheck the [project dashboard](forms-dashboard.md) against the new pin. The manifest preserves forms.read, forms.sort and forms.note and their rights. Existing grants do not authorise notifications. The dashboard example stays pinned to 1.0.4. The package exports no new project API.
4. Start with notifications disabled. Treat the required office setting as a prerequisite for a notification binding only. Verify missing configuration still stores the enquiry. On each stage the owner must separately approve the exact consumer, template, mailbox, sender and one selected service. Never carry approval across upgrades. Store the decision with the event. On retry, restore or rollback, preserve off and unavailable outcomes. Hold stale or uncertain pending jobs for reconciliation. Never redirect or generate a backlog.
5. Verify both package snapshots, grants, receipts, job identities and stage boundaries in the independent recovery rehearsal. A changed package or missing approved snapshot stops activation. Keep the prior reviewed release available. No image rebuild is needed for this declaration.

The check does not prove PostgreSQL atomicity, rollback, mailbox validation, browser behaviour, isolation, recovery or live delivery. Keep activation closed until those prerequisites, secret controls and independent review are complete.
