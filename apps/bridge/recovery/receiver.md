# Receiving an interval on the admin

[The receiver](receiver.ts) persists opaque bytes and a signed staging receipt in one immutable file. It uses [the existing pairing keys](../../../internal/bridge/link.ts). **Staged means the admin stored the signed bytes.** It gives no permission to trim a journal, restore data, open a stage or send anything. No live route calls it. There is no sealer here. Only synthetic bytes have been tested.

## Wire the two sides

Use trusted local pairing state on both sides. Take `stage`, database UUID `name` and pairing `epoch` from the established pairing and checked database identity. Both sides need the same fresh `generation` UUID for each new full copy chain. Establish and pin it in an authenticated exchange before accepting a full copy. Never infer it from an offer. Use a new generation and fresh directory after a pairing change. Keep the previous one for recovery review.

1. **Bridge** supplies its own `key` pair and the paired `admin` public key. **Admin** supplies its own `key` pair and the paired `bridge` public key. Never transmit either private key. The manifest source is `sourceOf(bridgePublicKey)`, the SHA-256 of the exact UTF-8 public key string in pairing state.
2. **Admin** provisions a dedicated private directory on a local filesystem with hard links and directory sync. Make its creation durable first. On restart call `resumeStaging(folder, peer, floor)` with the latest independently retained signed receipt as a minimum. Pass null only at initial setup. Missing, damaged, mixed or disconnected slots stop progress. The result is the verified tip, or null for an empty chain.
3. **Bridge** calls [the reader](README.md) with the last verified position and [describeCopy](replay-plan.md) with the corresponding prior digest. Supply the complete copy to a trusted owner-key sealer, then call `offerInterval(self, copy, sealedBuffer, previousReceipt)`. Use null for the first receipt. The offer signs the manifest, generation, recipient fingerprint, previous receipt signature, byte length and SHA-256 of the opaque payload. Retain this exact packet for retries.
4. **Admin** calls `stageInterval(folder, peer, floor, packet)` only after bounded reassembly. The receiver verifies the Bridge signature and chain, signs the receipt, writes and syncs a private temporary file, checks the stored bytes, links it at the next ordinal without replacement and syncs the directory. Only then return the receipt. Pin it outside the staging directory. On a race or interrupted reply, read the tip again. Retrying the identical current packet returns the same receipt. A different successor of an occupied slot loses.
5. **Bridge** calls `stagedPosition(self, packet, receipt)` to check the admin signature against that exact packet. Its result contains the reader’s stage, name, epoch and snapshot ID plus the manifest digest. Compare and persist the cursor against the original predecessor in trusted stage storage. A restart must reconcile the pinned receipt with any pending packet before advancing. A staged cursor alone is insufficient evidence of a recoverable copy.

Use the existing signed question and answer path for control messages. It has a one-million-byte limit. A bounded transfer protocol with interruption handling is still needed for the payload. The receiver accepts up to 20 MiB per packet and 80 MiB per chain, alongside the [manifest limits](replay-plan.md). It synchronously rechecks the chain and belongs off the serving loop. Stop on exhaustion. Never remove an older chain to make a failing write succeed.

## Failure boundaries

The directory and pairing state must be private and trusted. Ignore temporary files left by a crash. Inspect and remove them only with writers stopped. Files are mode 0600. The slot contains a single JSON receipt line followed by the exact bytes. A committed slot with a missing predecessor, wrong signature or changed payload requires investigation. Never replace it in place. A deleted suffix can only be detected through a newer independent receipt. Losing all copies of that receipt defeats rollback detection. A shared physical host is one failure domain.

The receiver cannot tell whether supplied bytes are encrypted or encode the signed manifest. Before plugin writes, integrate authenticated sealing and owner key recovery, verify the decrypted [replay plan](replay-plan.md), cover schema changes, plugin tables, job and intent rows and sequences, and rehearse atomic restore with a new identity and closed stage. Hold every unfinished [job](job-store.md) for a person. The receiver never invokes a job runner. Require independent recovery evidence before pruning anything.

## Reproduce

With Node 24 and installed workspace dependencies, run from the repository root

```sh
node --test apps/bridge/recovery/receiver.test.ts
```

[Four tests](receiver.test.ts) passed using temporary directories, generated keys and synthetic bytes. They covered signed retries, stale and mixed scopes, damaged and missing slots, abandoned temporary writes, competing processes and reopening in a fresh process. No Docker, network transport, actual sealing, power-loss simulation or restore was involved.
