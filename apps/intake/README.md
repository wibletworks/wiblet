# Receipts

Takes what someone sends to a [stage](../../docs/architecture/08a-stages.md#enquiries-while-the-cms-is-down), and keeps it before it says so. It is a small program of its own, so it can go on for a while when Wiblet or its database has stopped. **It is off unless you start it.** It takes made-up submissions only: there are no forms yet, and nothing is sent on.

It has no database, no login to Wiblet and no way to publish. [`apps/site`](../site/README.md) still only reads.

## Try it

With an installation that [runs with Node](../../docs/setup.md#start-it-with-node) and has a site, in another terminal:

```sh
node apps/intake/src/serve.ts                          # ports 4325 to 4327, in .wiblet-local/installation/intake
INTAKE_PORT=4400 node apps/intake/src/serve.ts <folder>   # three ports from this one on, and another folder
```

Within ten seconds Wiblet finds the folder and says which forms are open. Then, for Test site:

```sh
curl http://127.0.0.1:4326/submissions -H 'content-type: application/json' \
  -d '{"form": "synthetic-enquiry", "key": "syn-1", "fields": {"name": "Synthetic Person", "message": "Synthetic 001"}}'
```

```json
{"status":"kept","receipt":"5d18ead9-8a31-4aa7-9a61-6dfb3b65030a","at":"2026-12-24T17:58:27.932Z"}
```

Send it again and you get the same receipt. Now stop Wiblet. `synthetic-enquiry` is taken for two minutes more, and `synthetic-default`, which isn’t low-risk, for no more than thirty seconds. Start Wiblet again and what was taken goes into its database, in `intake.receipts`. No screen shows it.

## What it promises

- **`kept` means that it is on disk.** It isn’t “read” or “sent on”.
- **One attempt, one receipt.** An attempt is a form and a `key` that the sender makes up. The same again gives the first receipt, also when nothing new is taken any more. Other words with the same key are refused, and the first stay.
- **The port decides the stage.** Development is 4325, Test site 4326 and Production 4327. A request that names a stage is refused, and stages share nothing, also for the same form and key.
- **No answer, or a `503`, leaves it open.** Send the same again with the same key. That can’t make a second one.

| Answer | Means |
| --- | --- |
| `201` `kept` | A new receipt |
| `200` `kept` | It was here already |
| `400` `not-json` or `query`, `404`, `405`, `415` | One address, `/submissions`, takes one `POST` with JSON. Nothing may follow a `?` |
| `403` `wrong-host` or `wrong-origin` | Another name than `127.0.0.1`, or a page in a browser |
| `403` `form` | This form isn’t open |
| `409` `other-words` | That key was used for something else |
| `413` `too-large` | More than 16,000 bytes |
| `422` `shape`, `fields` or `stage` | It takes exactly `form`, `key` and `fields`. A key has 4 to 100 letters, digits, `-` or `_`. There are at most 20 fields, all texts of up to 5,000 characters, and only ones the form has |
| `503` `closed` | No current policy lets this form in |
| `503` `full` | 1,000 are waiting to be fetched |
| `503` `storage` | It couldn’t be kept safely. The terminal says why, and never what was sent |

## The folder

It is all that this program and Wiblet share. Each stage has its own.

| Path | Holds | Written by |
| --- | --- | --- |
| `test/receipts/<hash>.json` | One receipt: what was sent, when, under which policy, and `todo`, which is what is still to be done with it. The name is the SHA-256 of form and key. Never written again | This program |
| `test/receipts/<hash>.json.taken` | Only that Wiblet has it | Wiblet |
| `test/policy.json` | Which forms are open, which are low-risk and for how long, and how many may wait | Wiblet |

**Keeping one, in order.** Write a file with another name and flush it. Link it to its real name, which never replaces one that is there. Flush the folder. Answer. If someone else was first, their receipt is read, and the folder is flushed for them too. [`receipts.ts`](../../internal/publishing/receipts.ts) does this.

**Fetching.** [`intake.ts`](../server/src/intake.ts) looks every ten seconds while Wiblet runs. It commits each receipt first and marks it afterwards. A lost mark means that it is fetched again, which adds nothing. When Wiblet starts, and when the database was away, it goes through all of them once, whatever the marks say, so an older copy of the database gets back what it lacks. **If you put one back while Wiblet runs and the database never stopped, start Wiblet again.**

**The policy** counts for thirty seconds and is renewed every ten, but only if the database answers and took what was last fetched. After that a low-risk form goes on until its own time is over, counted from the last renewal. This program never renews it. A policy that is missing, damaged, from the future or for another stage closes the stage.

Taking a form off the list, or off the low-risk ones, holds as soon as the new policy is there. If Wiblet can’t write one, the form ends with its own time at the latest: two minutes.

| The server’s terminal says | Do this |
| --- | --- |
| `… .json: it is damaged`, or `it can’t be read` | That receipt was changed after it was written, or the disk has a fault. It is left as it is, and the others are fetched. Keep the file, and put it back from a copy if you have one |
| `… another with its number is in the database` | The same, but the file still looks whole. Compare it with the row in `intake.receipts` |
| `… it is in the database, but can’t be marked`, or `can’t say which are open` | Nothing is lost, and what came is still fetched. Look whether the disk is full or the folder is read-only |
| `their folder has gone` | Put it back. Receipts that hadn’t been fetched are nowhere else |
| `can’t be fetched (…)` | The database doesn’t answer, or takes nothing. It is asked again |

Each is said once, until it changes.

## What was tried

```sh
node --test apps/intake/test/*.test.ts          # no database. `pnpm test` runs it too
node --test apps/server/test/intake.test.ts     # half a minute, with PostgreSQL
```

The cases A to F are the outage cases of a draft of [the Bridge guide](../../docs/architecture/07-bridge.md), in commit `6e56114`. They aren’t in the guide here yet.

| Case | Shown |
| --- | --- |
| A · With Wiblet stopped, an ordinary form | Refused, and no receipt. The same sent again later gives one |
| B · A low-risk one | One receipt. This program killed and started again, Wiblet killed before and after it commits, the mark lost twice: still one, in the folder and in the database |
| C · Its time is over | A new one is refused. A repeat of an earlier one gets its receipt |
| D · Low-risk no longer | Holds as soon as it arrives. What was taken before is kept and fetched. No screen says beforehand how long it can take, which the draft asks for |
| E · It can’t be written | Never confirmed: with a folder that is read-only, one that has gone, and a disk that says it is full |
| F · A request that names another stage | Refused, and nothing in either |

Also this program killed at each step between writing and answering, two of them on one folder with the same attempt at the same moment, the database stopped while submissions are confirmed, two servers that fetch at once, and a damaged receipt. By hand, a real disk of 48 KB filled up: eleven were confirmed, all eleven were there, and the rest were refused. A new one took 3.4 ms here, and 5.4 ms at the 95th of a hundred. Each one lists the folder, and nothing is ever removed from it, so that grows: with 60,000 receipts there it was about 190 ms.

A Wiblet that is killed just as it renews the policy can leave a `policy.json.….new` beside it. Nothing reads that, and it can be deleted.

**Not shown:** power loss, because killing a program doesn’t lose what the disk has yet to write. So nothing here proves that each flush is needed. Nor a Mac, a network drive, or a disk that lies about flushing.

## What it isn’t

- **One computer.** A lost disk takes the receipts that weren’t fetched with it. Nothing is paired: whoever can write in the folder can also change the policy or add a receipt.
- **Not for real people’s details.** Receipts aren’t encrypted, and nothing is ever removed. They are readable for your account only.
- **No real form.** It takes JSON and no page may send to it. It has no limit on how often someone sends, only on how many wait. Two forms are written into [`intake.ts`](../server/src/intake.ts), and every stage has both, a private one too.
- **A key that is new each time makes a new receipt each time.** It can’t know that two are the same enquiry.
- **Not with Docker.** The containers don’t have it.
