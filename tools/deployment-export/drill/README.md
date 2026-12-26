# Recover a Test journal in a second process

This extends the [portable shipment drill](../README.md). It runs on one computer with isolated working directories and a shared trusted supervisor. The two host processes have independent stage identities, signed frontend and Bridge shipment files and storage. It exercises local persistence and restart. A second physical host, a running Bridge, independent storage failure domains and production writer fencing remain unverified.

## Repeat locally

From a clean candidate checkout with full Git history, Node 24 and Python 3, run the following command. No database service, container engine, user input or network connection is needed.

```sh
node --test tools/deployment-export/drill/host.test.mts
```

Expect four passes. The [test supervisor](host.test.mts) creates private temporary directories, uses only synthetic receipts and deletes its own disposable fixtures. If interrupted, inspect any remaining private `wiblet-drill-` directory and remove only the affected test run. Never point this drill at a real store.

1. Each [child](host.fixture.mts) starts with an empty environment and Node file permissions for its own directory and read access to shared code. It checks that its sibling and the authority directory are outside those permissions. The trusted supervisor passes public verification keys, private fixture packages, local runtime inventory and scoped recovery material separately by private stdin. V8 serialization is for trusted fixture IPC only. Never deserialize a shipment or untrusted input that way. Node permissions provide a local guard for cooperative code. They are insufficient for hostile code or network isolation.
2. The first child verifies the signed Test shipment, captures three synthetic receipts and closes. The supervisor checks output mode, link count and digest, then syncs the file and directory. The replacement verifies its own re-bound shipment, including the same plugin closure and runtime pins. The frontend archive contains actual synthetic HTML and PNG bytes. Bridge image records still use synthetic byte strings. No runtime executes.
3. The [local authority](authority.mts) serializes simulated admission and fencing through SQLite immediate transactions with full synchronous commits. It requires the old target and final admission sequence. Before clearing the writer it exclusively creates and syncs a stop marker containing the cut digest. The cut binds both targets, review, checkpoint, management rows, high-water mark and erasures. Reopening custody requires both committed state and the matching marker. No grant exists for the replacement to dispatch effects.
4. Restart the original process with its intact shipment. Its next simulated admission fails, even though its local verification still succeeds. The replacement recovers only after the source directory is gone. It reconciles a later confirmation, applies the deletion of receipt 2, retains the later receipt 4 and encrypts the remaining journal under a separate fresh key. Reopening after backup removal checks the authenticated record digest. Duplicate writes, missing known receipts, altered custody and ciphertext corruption fail closed. The unknown tail remains unknown.
5. The remaining checks rewind only SQLite, inject a failed cut commit after the marker sync, and preserve a receipt present only in the encrypted backup. On an interrupted fence keep both writers stopped. Preserve evidence and reconcile under fresh owner review. Never delete the marker to retry.

## Limits for review

The authority admits sequence probes only. It has no provider access, and zero sends occur. The cut uses supervisor-supplied synthetic evidence. The fixture has no real policy window, remote mTLS, external provider reconciliation, authenticated owner decision or independently durable witness. Rolling back both authority files or bypassing the supervisor is outside this proof. The protected quarantine is a disposable fixture. No production restoration, backup retention or key rotation is implemented. See [recovery requirements](../../../docs/architecture/31-recovery.md) and [upgrade boundaries](../../../docs/architecture/30-updates.md).
