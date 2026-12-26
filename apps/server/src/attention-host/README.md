# Private Test review host

The [queue](../attention/README.md) records how an operator handled an uncertain effect. The original job stays held. Handling a review never proves delivery or authorises another send.

## Mount boundaries

- Supply [importNotice](bridge.ts) with a Test transaction and a trusted current pairing. Resolve the receipt, record, release and binding aliases inside that transaction. Keep aliases stable and unique per effect. The SQL joins the [Forms receipt](../../../bridge/recovery/forms-receipt.sql), plugin operation, policy, pairing, proof, job and [send admission](../../../bridge/recovery/provider-journal.sql). It accepts a matching terminal observation only after sending. It hashes the job key in SQL. False means unavailable and carries no detail about hidden rows.
- Give [mountReview](mount.ts) the current human session authorizer and a separate issuer for verified MCP bindings. The host must hold policy through commit and supply a monotonic epoch on every authority change, including revoke and restore. Include the current actor and sponsor intersection, exact resource, saved descriptors and expiry. A final issuer comparison covers the whole list. The private handler has no automatic grant or listener.
- Use [mountAttention](../../../admin/connected/attention-mount.tsx) in an empty authenticated slot. Bind its callback through the host's session and CSRF protections to the native operator. Dispose before changing selection, session or authority. Disposing ignores late replies and cannot undo an already committed action. Refresh current status after a lost reply. The access rules live on the server.

These modules leave the shared assembler and ordinary startup unchanged. A real session route, durable issuer, external OAuth transport and mounted browser proof remain pending.

## Service-free verification

Run with Node 24 and installed workspace dependencies.

```sh
node --test apps/server/test/attention*.test.ts apps/server/test/mcp/dispatch.test.ts internal/operations/catalogue.test.mts internal/operations/registration.test.mts
(cd apps/admin && node --import tsx --test test/attention-*.test.tsx)
apps/server/node_modules/.bin/tsc -p apps/server --noEmit
```

The [host tests](../../test/attention-host.test.ts) substitute a synthetic Bridge projection and in-memory SQLite. The [journey](../../attention-fixture/journey.mts) uses in-process MCP Requests with synthetic verification, two explicit pins, replay, withheld actions, human acknowledgement and handling, then revocation. The [UI tests](../../../admin/test/attention-mount.test.tsx) inject a rendering root and build a browser bundle. The earlier deadline regression on d488feea is covered separately by 31be3e72. Historical diagnostics database results do not cover this host.

## Separate PostgreSQL allocation required

The [rollback fixture](../../attention-fixture/postgres.mts) is a callable test body only. Do not connect it to an existing installation. It neither starts a database nor chooses its own target. Require a separately reviewed signed driver, independently verified disposable cluster, nonce barrier, bounded resources and global deadline, positive final PID 1 and writable SQL checks, exact outside inventory reconciliation and exclusive lock retained on uncertainty.

Before entry, provision one isolated synthetic Test installation with a previously committed unknown Forms job and matching admission. Supply its trusted pin with sufficient unexpired time. Use a fresh dedicated PostgreSQL 17.11 connection as attention_trial_reader in wiblet_test. Pin the backend and independently observed system identifier. The independent verify callback must work while this connection is in a transaction. Grant only temporary table creation, control-system identity inspection and the required source reads, including journal xmin. Exclude job request access, inherited roles, permanent creation and source writes. The allocator must independently verify exact ACLs and function rights.

The fixture uses a temporary queue and per-operation savepoints. Expect four audit entries and one unchanged unknown job before rollback. Check idle state and absence of the temporary table afterwards. Any failure, including cleanup uncertainty, holds the allocation for independent reconciliation. Offline tests exercise refusal and simulated rollback only. The SQL joins, real role privileges, live transport and actual rollback remain unverified.
