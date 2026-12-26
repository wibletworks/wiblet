# Rehearse moving a site to another server

**Offline preview for maintainers.** This exercises signed deployment bytes and a separate, encrypted Test receipt journal. The destination remains closed. The check uses two synthetic host inventories on the same computer. It does not boot a Bridge, start PostgreSQL, restore an installation or prove independent backup coverage.

## Run the drill

From the repository root with Node 24 and Python 3, run the following commands.

```sh
python3 -I -B tools/deployment-export/portable/context.py rehearsal
python3 -I -B tools/deployment-export/portable/test_context.py
node --test tools/deployment-export/*.test.mts tools/deployment-export/install/*.test.mts tools/deployment-export/drill/*.test.mts
```

Use a clone with its full history. The rehearsal reads its 81 files from Git at one old commit, so work that lands on main doesn't change its result. In a shallow clone it stops with `Git history unavailable` and downloads nothing.

The [drill](install/recovery.test.mts) writes synthetic deployment bytes to exclusive mode 0600 files inside a fresh temporary directory and reads each back. Test cleanup removes that directory. Protected recovery uses buffers and ephemeral keys. An interrupted run can leave the private test directory. Inspect its ownership and contents before removing only that run's files. Do not supply a site, backup, token, URL or key. The expected results are 26 Node tests and six Python tests passing. GitHub runs the same commands in the [Portability workflow](../../.github/workflows/portability.yml) when this folder, `internal/` or the Forms package changes.

## Choose what to carry

| Purpose | Material and authority | Result here |
| --- | --- | --- |
| Supply a frontend and Bridge | Separate export approval for a frozen release and destination, [recipe and private dependencies](install/README.md) | Signed files and runtime requirements verify offline. No package executes. |
| Recover Test receipts | Separate backup and recovery authority, independent checkpoint, unlock key and fresh pairing | A temporary receipt map in quarantine. No intake, activation or sends. |
| Assess a Bridge upgrade | Independently reviewed current and proposed shipments | Only a Bridge image change reaches trial review. Compatibility and rollback after writes stay unknown. |
| Provide editable source | [Source grant and retained refs](../../docs/architecture/21-source.md) | Outside the shipment. Never add a backup or credentials to Git. |

## Private transfer and verification

1. Management selects an exact site, stage, release, candidate and pairing epoch. Review the [archive](archive.mts), [public content limits](content.mts) and [closed envelope](envelope.mts). The renderer profile accepts a narrow HTML subset and decoded PNGs. It cannot establish that a person approved publishing those bytes.
2. In [the handoff module](install/recovery.mts), `encode` serialises a signed shipment as canonical UTF-8 JSON. Format `wiblet.private-shipment.1` contains only format, archive, envelope and recipe. The last three are standard padded base64. The outer file is private and **unencrypted**. Keep it in protected storage. No owner keys, receipt journal, database, private package files or unlock material travel in it.
3. At the destination use `preflight` with independent approval, trust roots, current stage inventory, private packages, observed runtime objects and a matching signed closed-status response. Never source trust from the file. Verification requires the same exact package graph, image and tool hashes and [approved source](#check-the-source-of-a-real-export). The USTAR of source files is produced locally for verification only. It cannot build a shipping runtime on its own. Missing or altered material holds the operation. Preserve the old release and obtain reviewed replacements through the private channel.
4. A replacement host needs a fresh signed shipment bound to its own keys, certificates, database, volumes, owner decision and next epoch. The site, installation, stage, release, candidate, package set, public bytes, approved source and runtime must match. Copying the old host's identity fails. The fixture simulates this second management decision. No real pairing or wire transport is implemented.

## Check the source of a real export

[context.py](portable/context.py) has two modes that never stand in for each other. You name one each time.

| Mode | What it reads | What it shows |
| --- | --- | --- |
| `rehearsal` | The 81 files in [sources.json](portable/sources.json), from Git at `68b741af` | The rehearsal still gives the same bytes. It says nothing about your checkout. |
| `approved` | The files on disk in your checkout | They are exactly the approved commit's files. |

For a real export, the approver supplies four values: the full commit, its tree, a reviewed inventory file (JSON, each path with its SHA-256) and that inventory's own SHA-256. Take none of them from the shipment.

```sh
python3 -I -B tools/deployment-export/portable/context.py approved COMMIT TREE INVENTORY_FILE INVENTORY_SHA256
```

It stops if the checkout is on another commit, if a listed file differs from the approved commit or from the inventory, if a listed file is missing or is a link, or if Git doesn't have the commit. To go on, check out the approved commit cleanly, or have the current one approved. Never edit the inventory to make it pass. It checks only the files the inventory lists: whether that list is complete is part of the review. No revision is approved for export today.

The printed archive and manifest digests, with the commit and tree, are the `source` that a destination approves in its [recipe](install/README.md). There is no default source.

## Protected recovery drill

`capture` accepts a contiguous synthetic Test receipt journal starting at 1, with at most 1,024 rows. It authenticates the checked release identity, storage fingerprints, cut and records using Node AES-256-GCM. Store the random 12-byte nonce, ciphertext and 16-byte tag in that order. Associated data is the UTF-8 string `wiblet synthetic Test receipts 1` followed by LF. Keep a fresh random 32-byte key and independently trusted SHA-256 checkpoint outside both files. This synthetic format is separate from the proposed installation format.

`recover` requires the checkpoint, matching management binding, old writer revocation and stop evidence, the replacement review, current suppressions and an optional observed high-water mark. It checks authentication before parsing. Duplicate IDs must agree on the body. Confirmed effects stay confirmed. All others require reconciliation even if formerly queued. Erasures apply before the report. The function discards the temporary map and returns counts and a private digest. Treat that digest as sensitive. Repeating the check sends nothing.

The example has three protected receipts and two management copies. With evidence of four accepted IDs, one is known missing. Without that evidence the gap is unknown. The later tail is always unknown. On conflict, stale evidence or failed authentication, retain the original copies and reconcile independently. Never switch writers on the strength of a local report.

## Remaining gates

- [Recovery and portability](../../docs/architecture/31-recovery.md) require independent durable custody, actual writer fencing, a final delta and a verified restore of management, media, attachments, plugin stores, keys, policy and receipts. Caller-supplied flags and counters model evidence only. No real snapshot, pruning, database write or resend occurs.
- [Upgrades](../../docs/architecture/30-updates.md) require signed fresh metadata, migration and disk checks, separately authorised isolated trials, retained rollback materials and post-write verification. The read-only comparison holds schema, storage, plugin and website changes. Never combine a host replacement with an upgrade here.
- [Personal CLI Gate 4](../../docs/architecture/21a-cli-roadmap.md#gate-4--portable-frontend-and-remote-bridge) owns later integration with shared plan, request, status and protected download operations. Keep fixture export distinct. No personal CLI, UI, MCP or legacy key grant changes here. Private Git, remote transfer, publication and execution remain unavailable.
