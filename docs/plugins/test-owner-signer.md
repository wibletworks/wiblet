# Enroll a Test approval key

[The private management supervisor](../../apps/server/src/test-owner-signer.ts) accepts public keys only.
It is a local integration entry point. There is no public enrollment endpoint.
This short session approves a particular Test installation. It does not change
the lifetime of agent grants or enroll an OAuth client.

## Operator and installation

1. Generate a fresh Ed25519 key in the operator's vault. Keep the private key
   there. Compare the SHA-256 fingerprint of its DER SubjectPublicKeyInfo on
   an independent operator display. Pin the lowercase hex fingerprint in the
   trusted supervisor setup before accepting a public key. Never take both
   values from the enrollment request. Never use either Bridge service key.
2. Use the verified private management PostgreSQL 17 cluster. Supply the
   postgres installation writer, the matching identity pool, management origin
   and identity secret. Supply the verified installation ID, site, Test stage
   and management system identifier. Keep the writer and setup handle out of
   both listeners. Apply [the migration](../../apps/server/src/test-owner-signer.sql)
   once with `testOwnerSigner(setup).migrate()` after strict MFA, people,
   releases and owner credentials are installed.
3. The trusted caller forwards the original same-origin owner request headers
   to `challenge(headers, spki)`. Use canonical base64url DER. The vault
   displays the Test scope, owner, public key, lease and deadlines. Confirm
   and sign the exact returned message. Within 90 seconds call
   `enroll(headers, freshCode, signatureBytes)` on that challenge using the
   same session and an unused authenticator step. A failed attempt consumes
   the challenge. Never put codes or session headers in logs or arguments.

## Decisions

This section is about Forms. For every other plugin, `lease.ordinary(…)` is a
purpose of its own, with its own table and messages. An approval for one never
counts for the other. See [its guide](ordinary-signer.md).

Use the lease's session and epoch with [the OFF supervisor](test-off-supervisor.md).
The key is single-use for one enrollment and the lease lasts at most ten
minutes. Have the vault separately review and sign `testPlanMessage(plan)`.
Call `lease.bind(plan, signatureBytes, pairing)` with the independently
observed current pairing and withdrawal signal. Pass the resulting supervisor
to `beginOff`. Keep the intent signature, delivery reservation and signed
Bridge request separate. Confirm the real exchange and both retained copies.

For each action call `review(command)`, show the entire returned message to
the operator and pass the signature to that review's `approve` within 60
seconds and before plan expiry. Use the confirmed OFF receipt first. Then
request independent intake approval. Only after the genuine visitor receipt
and pending notice have been verified should the operator review the matching
switch. Use `currentApproval()` for the decision portion of the held stage
check. The stage host must also verify the original exchange, release,
witness and withdrawal under its transaction. A signed decision supplies
none of that evidence.

Call `revoke(headers, leaseId)` to stop an enrollment durably as a current
owner. Call `lease.close()` on shutdown. Local revocation aborts the signal.
Other processes recheck the database on each authority check. A lost session,
changed tenure or credentials epoch, unavailable pairing or uncertain result
requires stopping and reconciling before any further action. Do not retry a
possibly committed decision. No live database or visitor result follows from
the offline [signer tests](../../apps/server/test/test-owner-signer.test.ts).
