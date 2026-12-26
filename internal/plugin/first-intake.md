# Initial Forms submission on private Test

Apply first-intake.sql once after the Test package, operation and visitor migrations as the private schema owner. Only the restricted Keeper transaction may insert the first release, its one visitor grant and the approval record. Neither Live nor management clients receive these writes. The trigger owner needs read access to package_trial.head and package_trial.first_intake, permission to archive an abandoned row and permission to disable its Test pointer and grants. The restricted Keeper needs to read the archive and conditionally advance the disabled Test pointer. These are fresh-schema migrations. Do not rerun them on an installed schema.

The supervisor must already hold the verified physical pair, owner session, approved plan, prepared layout and fresh policy. Complete the signed OFF delivery and record the install-off decision at revision one. Publish and check the website through the ordinary Test gateway. Its generation and sha256 candidate digest must match the paired Forms plan. The plan message uses the canonical forms-start-v1 format verified in apps/server/src/first-intake.ts. Keep the operation key inside Keeper, using the same 32 bytes and binding as postgresOperations.

Use the existing open-submissions review once per attempt. With the object returned by deliver and the current testOwnerSigner plan lease, the private coordinator calls

```ts
const opening = await delivered.prepareIntake(input);
const review = await lease.review(opening.command);
// Present opening.details and review.message together. The owner signs review.message.
await review.approve(proof);
await opening.record();
```

The first field in the command commits to the full details. This binds the website, physical pairing through the signed plan and OFF anchor, exact intake, selected form and visitor grant digest. No second approval is required. Keeper current must return the exact approved command, including first. The signer retains the proof for the same supervisor instance only.

A successful record opens intake for at most ten minutes. It leaves the package OFF with no witness, reader, export or provider grants. An expired grant stops visitor writes. Close abandoned intake through the existing close-submissions operation. Withdrawal closes pending intake even while the package is OFF. A conflict or lost commit response requires reconciliation. An open or active release cannot be replaced through this path. A committed visitor submission with notice off and no job is required before the independent switch and resumeEvidence.

## Abandon a pending generation

While the original supervisor, pairing and owner session are still valid, review a separate closure of the exact approved opening. Keep every field, including first and any replaces, unchanged except the action. The approval authorizes closure. Wait for the stage transaction to commit before treating intake as closed.

```ts
const close = {...opening.command, action: 'close-submissions' as const};
const closeReview = await lease.review(close);
await closeReview.approve(closeProof);
await runtime.intake(close);
```

Keeper must return the current signed closure, even after the visitor grant expires. The OFF head lock serializes closure with switching. Closing archives the prior pointer, disables the grant and preserves the signed opening, closed intake and visitor evidence. An earlier visitor receipt cannot activate a closed or expired intake. A separately signed withdraw through runtime.record is terminal for that package. Keeper supplies the withdrawal decision with a null witness.

## One replacement during this ceremony

Publish and independently check a new website candidate with a strictly higher generation. Obtain the matching signed Forms plan under the same installation and owner. Prepare a new input with intake.replaces equal to `{generation: opening.command.decision.release.generation, first: opening.command.first}`. Leave intake.first absent until prepareIntake computes it. Present the new details, review and approve the new opening and call record as above. Only the archived, disabled predecessor can advance. A fresh visitor and independently approved switch are still required. The second attempt can close but cannot be replaced again.

Expiry alone stops writes and use of the witness. It never authorizes recovery. There is no recovery under a different owner, expired supervisor or lost pairing in this path.

The tests exercise scripted transactions and ephemeral test signatures. They do not run PostgreSQL, install roles or provision a site.
