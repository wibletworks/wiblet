# First private Test owner connection

This is a trusted operator procedure for a fresh, isolated installation. Claiming the site alone provides no Bridge lease or desktop access. The application has no self-service launcher for the required Keeper credentials, release preparation and signing steps.

## Before initial startup

1. Claim the site, enrol MFA and complete the separate [private Test client setup](../../apps/server/src/mcp/test-desktop.md). Prepare a trusted local TLS certificate for the exact numeric loopback address. Apply the signer and resume migrations with management stopped.
2. Establish and independently measure the three systems and pair the Test Bridge. Prepare its stage, operation, visitor and [initial intake](../../internal/plugin/first-intake.md) schemas once under isolated setup custody. Leave the package head absent. The restricted Keeper needs access to the stage transaction tables, the receipt joins, insertion on the empty head and execution of `plugin_off.target`. Do not grant those privileges to visitors or management.
3. Use the [OFF procedure](test-off-supervisor.md) through confirmed delivery. Keep the bound external signer lease and delivery object. Derive the schema and layout with [testLayout](../../apps/bridge/src/keeper-layout.ts) on the exact 1.1.1 package for the paired database. Publish the approved website to private Test, verify the delivered candidate, and keep the signed Bridge policy current. Obtain the paired admin's signed Forms startup plan for that exact release, layout, selectors and leases. The preflight checks live policy before requesting a signature. Keeper then prepares and verifies the physical layout before initial intake. A missing layout, policy or signed plan is a stop condition. Never construct a placeholder release or populate the witness manually.

## Operator calls

Use the genuine result of `lease.bind` as `bound`. Use Keeper's private connection factory, held signal, verified plan and compiled form descriptors as `ports`. Each proof below is a separate external signature over the reviewed bytes. The module is [claimed-test.ts](../../apps/server/src/claimed-test.ts).

```ts
const request = await reviewFirstPlan(bound.supervisor, delivered, access,
  {project, release, form, proof, expires});
// The paired admin reviews request.message and signs it as a Bridge ask.
const prepared = await request.confirm(adminSignature);
const {ports, signed, intake, binding} = prepared;
const start = await firstOwner(bound, delivered, ports, installation, desktop.issuer, tls);
// Verify the inactive revision-zero selection, exact signed receipt and pair.
const trial = await start.approve(installProof);
try {
  const layout = await trial.prepareLayout({signed, form});
  // Keeper verifies layout.physical and separately authorizes restricted roles.
  const offer = await trial.reviewIntake({website, signed, intake, form, operationKey});
  // Inspect offer.details and sign offer.message only after checking its commitment.
  await offer.approve(intakeProof);
  await trial.app.startVisitor(link, visitors, visitorVault, {project, revision, forms, reopenIn});
  // Attach Test Pages, submit the rendered form and observe its committed receipt.
  const change = await trial.reviewSwitch(receiptId);
  // Independently verify the witness and sign change.message for this switch.
  const retained = await change.approve(switchProof);
  // Keep retained privately. Complete client approval and enrolment while live.
} finally {
  await trial.app.stop();
}
```

Before the first head is created, the operator supplies the supervised Test socket and Keeper connection to `testVisitorVault` and provisions `testStageRole` on the fresh stage. Keep the vault private and close it after the supervisor stops. Pass the real project, reviewed form revision and checked forms, and the transaction-bound receipt authority to `startVisitor`. The supervisor derives the binding from the approved release. It issues a separate short-lived operation login only after validating the recorded first-intake signature. The restricted writer must match the transaction, process and SCRAM role observed independently on the paired Test system. A login failure after issuance requires reconciliation before a new attempt. Never expose the operation key outside Keeper. The first receipt must have notice off and no job. The selector verifies the real receipt and the ordinary stage transaction verifies its witness again. Reconcile any uncertain outcome before trying again. An empty head or OFF delivery does not enable intake.

After the switch, the isolated setup operator must approve the registered client with the claimed owner's fresh HTTPS MFA session. On the supervised Workbench at `trial.app.origin`, the owner reviews the Test grant under Agents. Complete browser consent using the [desktop check](../../apps/server/src/mcp/test-desktop.md) while the runtime is live. Retain the checkpoint before closing the supervisor. A fresh approval to resume cannot extend the underlying visitor grant, release or policy. The listener refuses once any required authority expires.


The [paired plan helper](../../apps/server/src/claimed-plan.ts) takes live Keeper access with a held signal and a connection factory. Supply the exact project declarations, approved Test release and the measured lease digest, selectors, socket and deadline as the unsigned proof. It derives the original nonce, compiler snapshot and form digest from the committed signed exchange and both retained copies. It does not grant permissions, issue operation logins or sign for the admin. The operation key and binding must match the restricted visitor writer. The public descriptor must match the action in the approved private page.

## Close, replace or withdraw

For an unactivated opening call `await trial.reviewClose()`, review its message and call `await close.approve(closeSignature)`. Keep the returned replacement reference. The close must commit before any replacement. An ambiguous outcome requires reconciliation. To abandon the package, use `trial.reviewWithdraw()` and its independent approval instead. Successful withdrawal stops the trial.

One replacement is possible while the same owner lease, receipt, physical pairing and policy remain valid. Publish a distinct, higher approved generation. Run the paired plan helper again with the returned reference as `replaces` and a fresh admin signature. Pass the resulting signed intake to `trial.reviewIntake(input, replacement.ports)` with the same Keeper signal. The owner must approve the changed details. The operator must use the new `trial.app` after approval, restart the restricted visitor and collect a new committed receipt. Closed or expired submissions cannot authorize a switch.

The private first-owner runtime can confirm an unchanged, still-current Forms-only policy. Supply the normal management Bridge configuration with its trusted open-form reader, the same freshness interval and a Test socket. The paired admin locks the current management sequence, reads the current permission and sends a new signed single-use confirmation. Live checks the exact Test number, target, fields, limits, boot, clock and absence of connections before advancing the freshness clocks. The confirmation never changes the decision number, permissions, authority deadline or visitor grant. A changed rule requires a new numbered policy and ends eligibility. An expired policy needs a new decision. Without the trusted reader the ordinary publisher still advances the sequence. Do not suspend refresh, edit the database, extend a lease or reuse an old witness to keep a trial open.


## Physical Test preparation

Use the established paired Bridge to send `policy.publish` before the ceremony. The approved policy number must still be current and the selected form must target `forms.send`. Keeper holds the policy and inactive revision one, reopens the confirmed OFF stores, verifies the paired admin’s `forms-start-v1` signature and checks the Test system identifier. It creates the declared table, two unassigned NOLOGIN roles and the prepared record in one fresh transaction. The visitor login receives narrow function access and no direct package table rights. A conflict, expiry or uncertain commit requires reconciliation. Do not drop or replace existing objects.

Keeper checks the layout and committed witness through fixed, schema-qualified lock functions. The supervised visitor retains the physical fingerprint and calls `recheckLayout` on the restricted transaction client before authorization, around the operation review and around each role check. An altered role, changed layout, substituted client or expired intake denies use. The signed layout identifies the intended DDL. The physical fingerprint also measures database object identities and permissions. Neither digest grants access. This step issues no visitor credential, receipt, active selection or notification.

## Scope of the private Test trial

An operator ran the signed owner source with a separate private harness and a vault correction. The trial exercised paired startup, website approval and activation, layout checks, a visitor submission and replay. Both restricted roles were denied direct access. An independent witness checked the switch. The trial ended at revision 2 with zero queued jobs.

The private harness and its vault correction are outside this source change. The combined public checkout still needs its own end-to-end verification. The trial established no production approval, live delivery or self-service setup.
