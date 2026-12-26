# Decide who may review Test jobs

**Private Test only, and not mounted.** The [review queue](README.md) asks this authority who may see and decide a review. Without a grant from an owner nobody gets anything. No grant is made at setup or taken from a test. A decision here never sends anything, never changes a job and never says that a message arrived.

## What an owner gives

A grant is for one person or one agent, on one site and its paired Test stage. It names the rights (`status`, and any of `request`, `acknowledge` and `handled`), either the exact reviews or `null` for all of them, and an end within 30 days. A new grant for the same person or agent replaces the old one.

- Only a current owner, in a session that passed the authenticator, can give, list or end one.
- A **person** needs access to the site already. If anything is done about their access afterwards, such as a changed job, a removal or a new way in, the grant stops for good. Getting the same access back doesn’t bring it back.
- An **agent** gets one only from the owner who let it in. It never has more than that owner’s own review grant allows at that moment, so the owner needs a grant too. It proves itself with its current key at each step. An agent that signs in by browser has no key here yet, so it is refused.
- Every grant also stops when the owner who gave it stops being an owner or gets a new way in.

**The duty owner** is one named person, who needs a grant for `acknowledge` and `handled` on every review. An overdue review says **Duty owner**, and `records` tells the owners who that is. Their part ends with that grant, and then `duty` is `null` until an owner names someone again. Nothing notifies them.

## Set it up

1. In the management database, after ordinary setup and strict sign-in, an administrator runs [review-authority.sql](../review-authority.sql) once.
2. In the paired Test database, after [queue.sql](../attention/queue.sql) and [roles.sql](roles.sql), Keeper runs [authority.sql](authority.sql) once, in a transaction. The new login `attention_authority` arrives without a password, like the other two. It can’t read or decide a review.
3. Make the authority once at startup. `management` is the server’s own `wiblet_drafts` pool, and the two hosts are the Test database’s logins.

```ts
const reviews = reviewAuthority({ management, desk, authority, scope: { installation, workspace, site, destination } });
```

4. An owner pairs it with the stage that is there, then gives grants. There is no route or screen for these yet.

```ts
await reviews.pair(session, { name, epoch });
await reviews.grant(session, { actor, rights: ['status', 'acknowledge', 'handled'], resources: null, hours: 24 });
await reviews.nameDuty(session, actor);
```

The host that imports evidence gets the review’s name from `reviews.resourceOf(receipt)`. One receipt keeps one name. A person’s desk for [reviewRoute](route.ts) is `reviews.desk({ session })`, and an agent’s is `reviews.desk({ agent, proof })`.

## Two databases

People and grants are in the management database, reviews in the Test database. They can’t commit as one, and nothing here says they do. This is what holds instead.

1. The request is written down in management first and committed.
2. A management transaction holds the session or key, the grant, the owner and the person’s access. Anyone who wants to change those waits.
3. Meanwhile the Test transaction holds the latest confirmed change of who may review, asks management again right before it ends, and saves the decision.
4. Management writes down whether it was saved, as the Test database answers it. A request on record as not saved is never saved after that, even if an owner looked it up while it was waiting for its turn. Asking again takes a new request.

When an owner ends a grant, management saves that first. Then the Test database is told, which waits for every decision under way. `confirmed: true` means that nothing decided under the old grant can still be saved.

### When access is taken away elsewhere

Removing a person or changing their jobs, signing out, ending an agent or changing its key, and a new way in for an owner all happen outside this authority. They take the review rights away at once. Only a decision already under way may be left, if its management connection was lost. So whatever does one of these:

1. makes a new UUID for this change and, as the last step of the same transaction, runs `SELECT installation.fence_reviews($1, $2)` with it and one of `person`, `session`, `agent` or `owner`,
2. commits,
3. calls `reviews.confirm(change)`,
4. and says that it is done only when that gives `confirmed: true`. Otherwise it says that access was taken away, and that a review from before may still be saved.

The change and its fence are saved together or not at all. Until the Test database confirms it, the fence is **pending**:

- Nobody can look at or decide a review. Each attempt first tries to confirm what is pending, and is refused if it can’t.
- `records(session)` lists it for owners under `pending`, as it does for a pairing, a grant or its end.
- A server that stops forgets nothing. Call `reviews.confirm()` at startup. It is safe to call again at any time: it only waits, and never makes, repeats or undoes a decision.

A UUID is for one change. Using it again fails and undoes that transaction, so an old confirmation can’t count for something new. If a caller doesn’t know whether its change was saved, `confirm(change)` with the same UUID is `false` when it wasn’t. Where reviews were never paired there is nothing to wait for, and it is `true`.

**Nothing calls it yet.** Those calls belong in the shared account and people code, and reviews mustn’t be mounted without them. A place that takes access away without a fence isn’t noticed here.

| What goes wrong | What happens |
| --- | --- |
| The management connection is lost before the last check | Nothing is saved. |
| It is lost between the last check and the Test commit | The decision may be saved. Ending a grant still waits for it before it answers `confirmed`, and so does [every other removal](#when-access-is-taken-away-elsewhere) that calls `confirm`. |
| The Test database can’t be reached while a grant is ended | It has ended, and nobody can start anything with it. The answer is `confirmed: false`, because a decision whose management connection was already lost might still arrive. It stays pending, and nobody can review until it is confirmed. Call `reviews.confirm()`, or `pair` again if it was a pairing. |
| An answer is lost | The person sees **Review unavailable** and looks again. Nothing is sent twice. |
| The server stops half way | The request has no outcome: `saved` is `null`. An owner calls `reviews.settle(session)`, which asks the Test database. |

## After a restore

Every change of who may review is counted and sealed to the one before it, and the Test database keeps the latest. So each database shows when the other one went back.

- **The Test database went back** to before the last decision management knows of. Everyone is refused. An owner calls `pair` again, which ends every grant. The lost decisions stay on record in management: read them and decide again. A copy that lost no decision goes on by itself. A change that doesn’t say what the last decision was is refused too.
- **The Bridge marked the stage as restored,** or it has another name or epoch. Everyone is refused until the Bridge has a fresh stage and an owner pairs with it.
- **The management database went back** to before a change the Test database has seen. Everyone is refused, and `pair` can’t open it, because nothing says which grants were ended since. Restore a newer management backup. Don’t edit either database.
- **Both went back together,** or management lost only a change that the Test database never confirmed. Nothing here can show it. Before you start, end every grant.

## What is recorded

`review_ledger` has every pairing, grant, end and duty owner, with who did it. `review_requests` has what was asked, under which grant and with a hash of the session, and `review_outcomes` whether the Test database saved it. `review_fences` and `review_confirmations` have each change that had to be confirmed, and when it was. They all only grow. None has a visitor’s words, a job’s key or a provider’s answer. `saved` is about the review and never about the job or its delivery.

`records(session)` shows an owner the current grants, the duty owner, what is pending and the newest 50 requests. The server’s own login can call the functions but can’t read or change the tables, and acting for somebody takes their session or key. The host that holds the logins is trusted: with the desk login it could write a decision without asking here, within [what the trigger allows](README.md#database-logins).

A list shows at most 32 open reviews, the most urgent first.

## Check it

With Node 24, Docker and [the PostgreSQL image](../../../../docs/setup.md#start-it-with-node), run it by itself, because the database names are fixed.

```sh
node --test apps/server/test/review-authority.test.ts
```

[The test](../../test/review-authority.test.ts) uses two real databases with their own logins and locks, real session rows and keys, the Bridge’s own recorder and invented people. It ends grants while decisions are under way, cuts the management connection before and after the last check, removes a person, a session, an agent and an owner’s way in during that cut, stops before such a removal is confirmed and starts again, loses an answer, and puts a real older copy of each database back.

Still to show before an owner can accept it: a real sign-in and network over TLS, agents that sign in by browser, the mounted route, a screen for grants, and a restore from real backups.
