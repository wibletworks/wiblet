# The Bridge’s live side

Everything on a published site that isn’t a page will come here: forms first, then plugins. **So far it runs, is paired with the admin and has nothing open to visitors.** It has a database of its own, apart from the admin’s. [What the Bridge is made of](../../docs/architecture/07a-bridge-runtime.md) has the whole design, and [what G3 builds](../../docs/architecture/07d-what-g3-builds.md#order-of-work) the order. This is its second piece.

It starts by itself with [Docker](../../docs/setup.md#start-it-with-docker) and with `pnpm wiblet site`. To see how it is:

```sh
wiblet bridge
```

```text
Development: runs, and nothing is open to visitors yet.
Test site: runs, and nothing is open to visitors yet.
Production: doesn’t run.
```

[If it says something else](../../docs/setup.md#if-a-bridge-is-lost).

## The programs

| | Does | Has |
| --- | --- | --- |
| **Live,** one for each stage. [`src/main.ts`](src/main.ts) and [`live.ts`](src/live.ts) | Answers the admin that it is paired with | Its stage’s private folder, and a login that opens only its stage’s database |
| **Keeper,** one for all. [`src/keep.ts`](src/keep.ts) and [`keeper.ts`](src/keeper.ts) | Makes a database and a login for each stage, and brings them up to date at each start | The database server’s own password, and every stage’s private folder, because it puts the login there. Nobody can ask it for anything |
| The admin’s part. [`bridge.ts`](../server/src/bridge.ts) | Pairs, and says every ten seconds what is open | Its own folder for each stage |

**The pages need none of them.** [`apps/site`](../site/README.md) is as it was, and goes on when all of this has stopped.

With Docker each is a container. With Node, `wiblet site` starts one program beside itself ([`bridge-local.ts`](../server/src/bridge-local.ts)) that runs the others and the database, which needs Docker as before. Without Docker the pages are served all the same, and it says what is missing. The last `wiblet site` that stops stops the database too.

## The files

In a stage’s own folder, readable for its account only. None is ever in a database or a release.

| File | Holds | Written by |
| --- | --- | --- |
| `database.json` | Where its database is, its login, and the database’s *name*, a random one that is in the database too | Keeper |
| `bridge.json` | Its key pair, the number of the pairing and the admin’s public key | Live |
| `pairing.json` | A token that works once, until the two have met | [`prepare`](../server/README.md#the-containers), or `wiblet start` and `wiblet site` with Node |

The admin has `bridge/<stage>/bridge.json` with its own key pair, the Bridge’s public key and the database’s name.

## Asking it

At a socket in a folder that the admin and that stage’s Live share. Neither has a port for it, so nothing on a network leads there. [`link.ts`](../../internal/bridge/link.ts) has both ends:

```ts
const ask = asking(socket, { stage, epoch, key, bridge });
await ask('status');                                              // { state: 'ready', policy: 41, open: true, … }
await ask('policy.publish', { number: 42, fresh: 30, open: {} }); // nothing can be open yet
```

- **Every question is signed** (Ed25519), with the stage, the pairing’s number and an ID that is good once. The answer is signed too, with that ID. What isn’t signed by the other side is refused without a reason.
- **Only the Bridge’s clock counts.** Each answer has a *moment* in it, and the next question brings it back. One older than a minute, or from before Live started again, is refused, and the admin asks once more with a new one. So a recorded question is worth nothing.
- **An answer that didn’t come** is `NoAnswer`: it may have happened. A `Refusal` has a word for programs and a message for people.

**Pairing.** Both folders get the same token at the first start, and only then. Each side proves that it has it, without sending it, and they exchange public keys. If the answer is lost, the same admin may ask again. After the first signed question both forget the token. **An emptied folder gets no new one,** because that is a loss, which a person has to know of.

**The policy** is what visitors may do now, for thirty seconds. It has a number that the admin’s database counts and that only grows. A Bridge takes no older one. If a Bridge has seen a higher number than the admin remembers, the admin’s database was put back from an earlier copy. Then nothing is sent until someone has looked at who may do what and run `wiblet bridge go-on <stage>`.

**How old it is** goes by two clocks, the one on the wall and the time since the computer started. The longer one counts. After a restart of the computer, or if the clock was put back, it is too old.

## The database

A PostgreSQL server of its own, from the same image as the admin’s, with one database for each stage. [`live.sql`](src/live.sql) is what is in them so far.

- A stage’s login can’t open another’s database, or make or change a table. It has at most twenty connections and 256 MB on the disk while it sorts. It could lift its other limits, such as eight seconds for a statement, so those are against mistakes.
- **A database that was finished once is never made again.** If it is missing, empty or another one, Keeper leaves everything as it is and `wiblet bridge` says **lost**. The same if it was put back from an earlier copy: the admin knows the last policy that this Bridge has kept, and one that remembers less is an earlier one. So what changed in the last ten seconds before a copy can’t be told.
- A first start that was stopped anywhere goes on at the next one.

## What was tried

```sh
node --test apps/bridge/test/*.test.ts           # clocks, signatures, tokens. No database
node --test apps/server/test/bridge.test.ts      # the real programs and two PostgreSQL servers
node --test apps/server/test/bridge-local.test.ts # beside `wiblet site`
pnpm test:container                              # in Docker, after docker compose build
```

| Case | What happens |
| --- | --- |
| Two Keepers at once, or one stopped after any step | One database for each stage, with the name it had |
| The answer to the pairing is lost | Asked again by the same admin, and answered. Someone else with the same token is refused |
| Another key, stage or pairing, the same question twice, a question without a signature | Refused |
| The wall clock ahead, held back or put back, another start of the computer | Closed. Another start of the program alone changes nothing |
| Live killed, its database stopped | Said once, and it goes on by itself when they are back |
| The admin stopped | What it said runs out |
| The admin’s database from an earlier day | Nothing is sent until someone says so |
| Its database emptied, put back from an earlier copy, or another in its place | Lost, and nothing is made there |
| Two of the same stage at once | The second waits until the first is gone |
| One of its files damaged, or not readable | Said. Wiblet, its database and the pages start all the same |
| Its folder lost | A stranger to the admin. The database keeps its name |

On one Linux computer with nothing to do, a Live used 36 MB, and Keeper and the database 95 MB together.

## Limits

- **There is no way back yet from a lost folder or database.** Nothing is kept there that could be missed. Pairing again and restoring come with the next piece, before the first form.
- With Node, the admin and all of this run as the same person on the computer. Each could read the other’s files.
- Two installations can’t share a database server: the names of the databases are fixed.
