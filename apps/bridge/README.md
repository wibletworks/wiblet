# The Bridge’s live side

Everything on a published site that isn’t a page will come here: forms first, then plugins. **So far it runs, is paired with the admin and can take what a visitor sends, exactly once. No form leads there yet, so nothing is open.** It has a database of its own, apart from the admin’s. [What the Bridge is made of](../../docs/architecture/07a-bridge-runtime.md) has the whole design, and [what G3 builds](../../docs/architecture/07d-what-g3-builds.md#order-of-work) the order. This is its second piece and the beginning of the third.

Live opens its private admin socket before the visitor socket. If either fails, Live closes any listener it opened and waits for its initial sealing key setup before releasing its stage pools. Repeated shutdown requests wait for the same cleanup. A failed start does not close a listener owned by another process.

It starts by itself with [Docker](../../docs/setup.md#start-it-with-docker) and with `pnpm wiblet site`. To see how it is:

```sh
wiblet bridge
```

```text
Development: isn’t set up here, so nothing of it has to run.
Test site: runs, and nothing is open to visitors yet.
Production: isn’t set up here, so nothing of it has to run.
```

[If it says something else](../../docs/setup.md#if-a-bridge-is-lost). Checking the stages can finish pairing when a bootstrap token is waiting.

## The programs

| | Does | Has |
| --- | --- | --- |
| **Live,** one for each stage. [`src/main.ts`](src/main.ts) and [`live.ts`](src/live.ts) | Answers the admin that it is paired with, and takes what the stage’s pages pass on | Its stage’s private folder, and a login that opens only its stage’s database |
| **Keeper,** one per stage. [`src/keep.ts`](src/keep.ts) and [`keeper.ts`](src/keeper.ts) | Maintains one database and login, and brings them up to date at each start | The database server’s own password, and that stage’s private folder only. Nobody can ask it for anything |
| The admin’s part. [`bridge.ts`](../server/src/bridge.ts) | Pairs, and says every ten seconds what is open | Its own folder for each stage |

**The pages need none of them.** [`apps/site`](../site/README.md) serves them from its folder, and goes on when all of this has stopped. Only a form that someone sends waits for Live, for five seconds.

With Docker each is a container. With Node, `wiblet site` starts one program beside itself ([`bridge-local.ts`](../server/src/bridge-local.ts)) that runs the others and the database, which needs Docker as before. Without Docker the pages are served all the same, and it says what is missing. Each stage has its own `bridge/keeper/<stage>/state.json`, project, password and port. Its last site stops only that database. The admin discovers sockets without touching any Live folder.

## The files

In a stage’s own folder, readable for its account only. None is ever in a database or a release.

| File | Holds | Written by |
| --- | --- | --- |
| `database.json` | Where its database is, its login, and the database’s *name*, a random one that is in the database too | Keeper |
| `bridge.json` | Its key pair, the number of the pairing and the admin’s public key | Live |
| `secrets.json` | The pair that opens [this stage’s secrets](#keeping-one), and the installation they are for | Live |
| `pairing.json` | A token that works once, until the two have met | [`prepare`](../server/README.md#the-containers), or `wiblet start` and `wiblet site` with Node |

The admin has `bridge/<stage>/bridge.json` with its own key pair, the Bridge’s public key and the database’s name. The [container rehearsal](../server/browser/container.rehearsal.ts) requires the three Live files and its two sockets after pairing. It checks the stage and owner-only mode of the sealing file without printing its contents, refuses access from management and Pages, and checks that changing Development leaves Production’s pairing and sealing files unchanged.

## Asking it

At a socket in a folder that the admin and that stage’s Live share. Neither has a port for it, so nothing on a network leads there. [`link.ts`](../../internal/bridge/link.ts) has both ends:

```ts
const ask = asking(socket, { stage, epoch, key, bridge });
await ask('status');                                              // { state: 'ready', policy: 41, open: true, … }
await ask('policy.publish', { number: 42, fresh: 30, open: { enquiry: { to: 'forms.send', low: 3600 } } });
```

- **Every question is signed** (Ed25519), with the stage, the pairing’s number and an ID that is good once. The answer is signed too, with that ID. What isn’t signed by the other side is refused without a reason.
- **Only the Bridge’s clock counts.** Each answer has a *moment* in it, and the next question brings it back. One older than a minute, or from before Live started again, is refused, and the admin asks once more with a new one. So a recorded question is worth nothing.
- **An answer that didn’t come** is `NoAnswer`: it may have happened. A `Refusal` has a word for programs and a message for people.

**Pairing.** Both folders get the same token at the first start, and only then. Each side proves that it has it, without sending it, and they exchange public keys. If the answer is lost, the same admin may ask again. After the first signed question both forget the token. **An emptied folder gets no new one,** because that is a loss, which a person has to know of.

**The policy** is what visitors may do now, for thirty seconds: which forms are open, what each leads to, and with `low` for how many seconds one goes on without the admin. So far the admin always says `{}`. It has a number that the admin’s database counts and that only grows. A Bridge takes no older one. If a Bridge has seen a higher number than the admin remembers, the admin’s database was put back from an earlier copy. Then nothing is sent until someone has looked at who may do what and run `wiblet bridge go-on <stage>`.

**How old it is** goes by two clocks, the one on the wall and the time since the computer started. The longer one counts. After a restart of the computer, or if the clock was put back, it is too old.

## Taking something once

[`forms.ts`](../site/src/forms.ts) in the pages’ program takes the request, and [`visits.ts`](src/visits.ts) keeps it. They meet at a socket of their own, in a folder with nothing else in it. **What a form leads to is an *act*,** [two functions](src/acts.ts): one looks at what was sent, one keeps it. Plugins will bring them. The tests have [a made-up one](test/trial.ts).

1. A browser sends a form to `/-/forms/<form>/<digest>`. The pages’ program refuses what doesn’t say that it comes from this very site, what has files, and more than 200 KB as the browser sends it. That is 5,000 letters in one answer whatever the script, which takes up to nine bytes for a letter. If there is no *key* in it, it makes one.
2. Live looks whether it has this key. If so, the first answer counts, also when the form has closed since.
3. In **one transaction** it asks for the policy and holds it, writes the attempt, and has the act keep its own rows. Then it commits, and only then says so.
4. The browser is sent on to `/-/received/<number>`. Loading that again sends nothing.

| It is | The visitor sees | Status |
| --- | --- | --- |
| Kept, now or before | **We have received it,** with the time and a number | `303`, then `200` |
| Not filled in right | The form with what they wrote, and what to correct beside each field | `422` |
| Closed, too slow, stopped, broken | **We can’t confirm that this was received,** what they wrote, and a button to try again | `503` |
| Other words with a key that was used | That something was received already and stays, and a button to send this as well | `409` |
| From another site, too long, with files | Why, and that nothing was kept | `403`, `413`, `415` |
| Sent to a private stage after the visit has ended | That nothing was sent, what they wrote, and a button to send it once they have opened the site again. It never gets as far as Live | `401` |

- **Each page with a button carries the key,** so pressing it any number of times leaves one. None has a script, and no browser keeps them.
- **A policy that closes a form waits for what is under way,** and nothing is taken after it. So once the admin has its answer, the form is closed. Everyone waits for the policy in one line, and the admin has two connections of its own, so a crowd can’t keep that word out. If what was open runs out while something is under way, that isn’t kept either.
- **What stays of an attempt** is its key, number, time and a mark of the words, made with a key from the private folder. Without that nobody can guess the words from the database. If the folder is lost, the same attempt sent again gets the answer for other words.
- **More than five in a minute from one address, or sixty for one form,** are taken and marked. Behind Docker or another program everyone has the same address, so there only the second counts. Pressing again while a form is closed doesn’t. Of an IPv6 address the first half counts, which is one home or office. The form count sees only entries already committed in the last minute. Several arriving together can cross sixty before any sees the others, so the marking threshold is approximate.
- **If the connection breaks before any page comes back,** nobody has the key, and sending it again makes a second one. When the pages’ program is stopped, it gives what is under way seven seconds for its answer.
- **There is no limit yet for what a stage keeps in all.**

## Secrets

Both delivery and removal require `scope: "stage"`. A typed delivery must also declare `shared: false`. Legacy group policies, comparisons, retries and signing keys cannot be used. Old shared rows can be removed or replaced by entering a fresh value for this stage. The Bridge never contacts another stage to compare or copy a value.

A retry after an interrupted write must carry the same typing ID, permission digest, recipient, sharing mode, actor and stored ciphertext. A refused value has already been erased and cannot be retried under that number. The previous signing value can count for a day only within the same sharing mode, permissions and recipient. Reading the current policy and its connections holds one shared policy lock until the database transaction ends. The external request runs after that lock is released.


A key for a service is kept and used here, and nobody gets it. [The design](../../docs/architecture/07b-secrets.md) says why. **Nothing in Wiblet needs one yet,** because plugins aren’t built.

### Keeping one

[`secrets.ts`](src/secrets.ts) takes what [was sealed for this stage](../../internal/bridge/seal.ts), and [`secrets.sql`](src/secrets.sql) has its tables. A value is in the database only sealed. What opens it is in `secrets.json`, which a stage makes at its first start, also one that is older than this.

| Call | Does |
| --- | --- |
| `secrets.key` | Gives the public key to seal with, and the last change that this stage knows of. The first installation that asks is the one that its values are for |
| `secrets.allow` | An owner says yes to what a [`Need`](../../internal/bridge/need.ts) asks for. **Only for a value that the server supplies.** One that was typed is sealed for its `Need`, so it has to be typed again |
| `secrets.put` | Takes a sealed one with its `Need`, tries it and lets it count. It says for which pairing and which key it was sealed. `turn` is its number: the same one again goes on from where it was, and one that isn’t higher than the last is refused |
| `secrets.try` | Asks the service again |
| `secrets.remove` | Takes it away at once, with a newer one that waits and an older one that is still believed. It has a `turn` too |
| `secrets.list` | What there is: for what, works or not, who and when, the day of its last use. Never the value, how long it is, how it ends or a digest |
| `secrets.record` | Who did what, fifty lines at a time |

**Trying.** If a `Need` has a `try`, the service is asked there with the new value. A good answer means that it works, `401` or `403` that it is refused. Anything else says nothing about it, such as no answer, or a connection that is off.

| The new one | With one in use | With none, or one that can’t be opened |
| --- | --- | --- |
| Works | Takes its place | Counts |
| Is refused | Is thrown away. The old one stays | Is thrown away |
| Couldn’t be tried | Waits. The old one stays, and `secrets.try` asks again | Counts, and is shown as not tried |
| Has no way to be tried | Takes its place | Counts |

- **After a change the one before is believed for a day,** but only in what a service signs. Then it is deleted.
- **Which connections are on comes with the policy,** as `connections`, and whether each uses Production’s key or its own. One that isn’t in there is off. So nothing leaves once the admin has been away for thirty seconds. What a service signed is still looked at.
- **`connections` also names by digest what each secret is for now.** If it was typed for something else, it isn’t used at all, and couldn’t be opened for it either. Whoever has the admin’s server later gets no further than that. [One from the server](../../docs/architecture/07b-secrets.md#from-the-server-instead) has only an owner’s yes.
- **One that was typed for this stage alone isn’t used as Production’s,** and not the other way round, even if someone changes the setting.
- **`lacks`** is for publishing: which of what a release needs isn’t here. Nothing calls it yet.

**From the server:** a file named `wiblet_<stage>_<plugin>_<secret>` in `/run/secrets`, such as `wiblet_production_mail_key`, or in the folder that `WIBLET_SECRETS` names. It is read each time that it is needed, and it wins. Space around the value is left out. One that is there and can’t be used counts as missing, and never makes a typed one count again. It is on record from when someone first looks.

[`apps/server/test/bridge-secrets.test.ts`](../server/test/bridge-secrets.test.ts) tries all this with the real programs, kills them at each step of a change, and looks for the values afterwards in everything that was kept and said.

### Using one

[`gate.ts`](src/gate.ts) is the only way out for a value. Whoever has one used says what to do with it and gets the answer:

| | |
| --- | --- |
| **A request** | With the value as a bearer token, as a password with its user, or in a header that the plugin named. `GET`, `HEAD`, `POST`, `PUT`, `PATCH` or `DELETE`, up to 1 MB each way and ten seconds |
| **A signature** | HMAC with SHA-256 or SHA-512, in hex or base64 |
| **Whether a service signed something** | The same, compared in a time that says nothing |

What a plugin says about its secrets is a [`Need`](../../internal/bridge/need.ts): what it is for, how it is sent, and every address. `isNeed` refuses one that isn’t whole or has more in it.

- **Only over HTTPS, and only to an address that was allowed.** One that ends with a `/` stands for everything under it, any other for itself alone. An address with a slash, a dot or a backslash written as `%2f`, `%2e` or `%5c` is refused, because a service could read it as leading out of there. So is one with `..;`, a zero, a letter that some programs take for a dot or a slash, or a percent sign that isn’t one. If decoding and normalising the path still change it on the fifth pass, the request is refused before any connection.
- **It never goes along** to where an answer leads. Whoever asked gets the `302`.
- **The name is looked up once,** every address it has is looked at, and the request goes to one of those. If nobody answers at the first, the next is asked before anything was sent. If any of them is on this computer or a private network, nothing is sent. Only a test may say otherwise.
- **An answer with the value in it isn’t passed on:** as it is, in capitals, in base64 of either kind also as a part of something longer, in hex also with something between the bytes, as a list of bytes, with percent signs, as JSON, a program or HTML writes it, in UTF-16, and one of these inside another, a few deep. The status line and the headers are looked through too. A squeezed answer can’t be, so it is refused, also one that doesn’t say so. **This is for a service that repeats what it was sent,** not for one that wants to get past it. Pieces of a value aren’t found, such as the last four letters that some services show, and neither is one inside a picture or a zip.
- **A value that can’t be sent the way it is meant to is refused,** such as Cyrillic letters in a header. A signature that a service made counts only whole, with nothing before or after it.
- **What goes wrong is told in words of our own.** Node’s can quote what was sent.

[`test/gate.test.ts`](test/gate.test.ts) tries each of these against [a made-up service](test/service.ts) on this computer.

## The database

Each stage runs its own PostgreSQL server and data volume. Docker builds the same sources under [separate stage tags](../../docs/setup.md#operate-one-stage). [`live.sql`](src/live.sql) and [`secrets.sql`](src/secrets.sql) are what is in them so far.

- Keeper and Live check the stage, login, database and internal stage identity. If a paired Live loses its login, Keeper refuses to create a replacement. The lost-database exercise in `bridge.test.ts` checks that the server remains empty.
- A stage’s login can’t open another’s database, or make or change a table. It has at most twenty connections and 256 MB on the disk while it sorts. It could lift its other limits, such as eight seconds for a statement, so those are against mistakes.
- **A database that was finished once is never made again.** If it is missing, empty or another one, Keeper leaves everything as it is and `wiblet bridge` says **lost**. The same if it was put back from an earlier copy: the admin knows the last policy that this Bridge has kept, and one that remembers less is an earlier one. So what changed in the last ten seconds before a copy can’t be told.
- A first start that was stopped anywhere goes on at the next one.

## What was tried

```sh
node --test apps/bridge/test/*.test.ts           # clocks, signatures, tokens, sealing, the way out for a secret. No database
node --test apps/server/test/bridge.test.ts      # the real programs and two PostgreSQL servers
node --test apps/server/test/bridge-visits.test.ts # a visitor’s form, with everything stopped and killed on the way
node --test apps/server/test/bridge-secrets.test.ts # a secret, from sealed to used, changed and lost
node --test apps/server/test/bridge-local.test.ts # beside `wiblet site`
pnpm test:container                              # in Docker, after docker compose build
docker compose --profile stages build             # include both additional stages
tools/test-stage-transition.sh                    # old shared installation, refusal and return
node --test apps/server/browser/stage.rehearsal.ts # distinct Dev image, then Production recreation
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
| Live killed before, in the middle of and after its transaction | “Can’t confirm”. The button on that page leaves exactly one |
| An answer that comes after five seconds | “Can’t confirm”, though it is kept. The button finds it |
| The same twenty times at once | One, and all twenty hear its number |
| Fifty different ones at once | 0.15 s for all. Every one that was confirmed is there |
| The admin stopped ([A to C](../../docs/architecture/07-bridge.md#scope-and-proof)) | A form closes by itself, a low-risk one after its own time. What was confirmed is still confirmed |
| An owner closes a form (D) | From the moment that this arrives nothing is taken, also not what was under way |
| The database stopped, or only to be read (E) | Nothing is confirmed. The pages go on |
| Live hangs, or something else answers in its place | Pages are there as fast as before. A form says that it can’t confirm |
| Test and Production with the same form and key (F) | Two, each in its own database |

**Shared layout rehearsal.** With Node 24, Docker Compose and Git history including `8aad161` and `6207dbf`, run `tools/test-stage-transition.sh` without arguments. Select a local Unix socket context with the default Docker builder and no Docker host override. The script builds both trusted Git archives with disposable image tags, including separate tags for each stage. It checks both rendered models and refuses existing names, project labels or tags before building. Both bootstraps deliberately use the same randomly named installation.

It pairs three stages, inserts a synthetic receipt into each database and places a test file in each delivery volume. It stops the writers, checks that each new bootstrap refuses, starts the old database and compares the pairing and login files, delivery files, database identities, receipts and policy numbers. It checks the project labels and names before removing its own containers, networks and volumes. If cleanup fails, keep the reported directory private and inspect the project inventory before recovery. The local daemon and exported code must be trusted. Avoid changing the scratch resources during the run.

Both the original shared layout rehearsal and the guarded run from `8aad161` to `6207dbf` passed locally. The guarded run also verified cleanup of the scratch names, project labels and image tags. The records are SQL fixtures and the delivery files are synthetic markers. No approved release was migrated.

The [logical migration rehearsal](../../tools/bridge-migration/README.md) restores three synthetic databases with fresh credentials, checks grants and sequences, replays visitor requests and verifies rollback. It cannot convert an existing installation. Copying the entire PostgreSQL data directory into each stage would give each one everyone’s records and the old server login. Keep the source offline and intact until [cutover checks](../../docs/architecture/07a-bridge-runtime.md#the-database) pass.

**Production recreation rehearsal.** Run `node --test apps/server/browser/stage.rehearsal.ts` from the root with Node 24, installed dependencies and Docker Compose on a POSIX host. This builds only named targets with a random project and image prefix. It activates a synthetic delivery bundle, mounts the [test act](test/trial.ts) read-only in Production Live and signs a short policy with the disposable pairing. It uses the normal HTTP form and receipt paths. No act is added to the shipped image. It does not exercise editorial approval.

The first run exposed a fresh volume problem. When a stage starts before its database container has been created, the application image supplies the volume root. PostgreSQL must be able to traverse that directory. The password stays mode 600 and PostgreSQL’s own data folder mode 700. The check asserts both.

After that fix, Development’s image changed from `fdb52e9f4dc8` to `610f8c422850` under a second tag. Production kept its running processes. Recreating only its four containers used the original application image `c850bc1693a4` and database image `e2b3f1720b16` with the same mounts, pairing and delivery pointer. Replaying the first submission returned the first receipt. A second submission produced one new receipt, including after a retry. The test prints the actual image IDs, mounts, pointer hash and receipts for each run. These sample prefixes identify one local run and are not release pins.

Before splitting the servers, on one Linux computer with nothing to do, a Live used 36 MB, and Keeper and the database 95 MB together.

## Limits

- **There is no way back yet from a lost folder or database.** Nothing is open, so nothing is kept there that could be missed. Copies, pairing again and restoring come before the first form.
- With Node, the admin and all of this run as the same person on the computer. Each could read the other’s files.
- Two installations can’t share a database server: the names of the databases are fixed.
