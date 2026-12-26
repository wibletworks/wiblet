# Run an ordinary plugin on Test from start to finish

For maintainers of the server and the Bridge. [Installing](ordinary-packages.md) and [turning on](ordinary-on-test.md) are separate signed steps. This guide joins them: the owner turns a plugin on, gives people and agents access, and can stop it at once. It also closes the case that those two can’t see, where Test and both private folders are put back together.

This is source with tests, for one computer and synthetic data. **No route, screen, command or MCP tool reaches it yet, and there is no production path.**

## What is kept, and where

[`ordinary-authority.sql`](../../apps/server/src/ordinary-authority.sql) adds four tables to the management database. That is another PostgreSQL server than Test’s, so putting Test back doesn’t change them. No record of a plugin is ever in them.

| Table | What it says |
| --- | --- |
| `plugin_stages` | The witness: how many signed steps Test had, the last link of their chain, and every withdrawn version. It only goes forward |
| `plugin_allowances` | An owner’s yes to run one exact package, with its list of operations |
| `plugin_grants` | Which person or agent may use that exact package, with which rights, and until when |
| `plugin_uses` | The grant, operation and time of each answer, without its contents, and the one-time mark of [a held read](#a-page-that-a-program-draws) |

The server’s login can read none of them. It can only call their functions, and each function checks for itself who asks.

## Set it up

1. Set up the management database as usual. Its administrator then runs `ordinary-authority.sql` once. A second run fails and changes nothing. To take it out, stop its callers and drop the four tables and the functions in that file. Nothing else uses them.
2. Pair Test, and let its Keeper [prepare it for ordinary plugins](ordinary-packages.md#on-the-bridge).
3. The supervisor joins the two:

```ts
const ordinary = ordinaryTest({ drafts, ownerSpki, scope, folder, socket, signal });
await runLive('test', bridgeFolder, socket, {
  ordinary: ordinaryStage({ folder: bridgeFolder, scope, ownerSpki, signal, connect, on: { connect: connectAs, allows: ordinary.allows, key } }),
});
```

`drafts` is `draftsPool` of the management database, and `ownerSpki` comes from [the enrolled signer](ordinary-signer.md). `scope` is the confirmed pairing. None of these may come from a request. [`ordinaryTest`](../../apps/server/src/ordinary-test.ts) holds no signing key.

If a stage already had signed steps before the witness was there, everything stays closed. Set Test up again.

## What an owner does

`ordinary.signing(signer)` has the signed steps, for an owner whose [key is enrolled](ordinary-signer.md) now. `ordinary.owner(session, epoch)` has the rest, for one owner in a session that passed the authenticator.

1. `review(wanted)`, its `approve(proof)` and `send(review, signature)` install, update, go back, turn on, turn off, withdraw and remove, as the two guides say. For turning on, `send` first writes the owner’s yes, because the Bridge asks for it before it commits. For every other step it takes that yes away first, so the plugin is closed even if Test never hears of the step.
2. `grant({ plugin, actor, rights, personal, hours })` gives one person or agent access, for 1 to 720 hours. They need access to the site, and the plugin has to be on. A new grant replaces their earlier one. `personal` allows [personal columns](declarations.md). Leave it `false` unless they need them.
3. `grants()` lists them. `works` is `false` if a grant no longer counts, such as after an update or once that person left the site.
4. `end(id)` ends one. It waits for an answer that is on its way, and no other begins after it.
5. `stop(plugin)` closes a plugin for everyone, without the signing key and also while Test is away. Test’s own record still says on. To use it again, turn it off and on. An approval from before the stop can’t undo it.

A grant is for one exact package. An update needs a new one for everyone. Turning the same package off and on again keeps the grants that haven’t ended.

## How it is used

A page calls `ordinary.person(session)` and an agent’s tool calls `await ordinary.agent(authorizationHeader)`. Both give the same function, with the same checks and the same answers:

```ts
await use('guestbook', JSON.stringify({ operation: 'guestbook.browse', input: { columns: ['state'], offset: 0, limit: 20 } }));
```

It holds the person’s session or the agent’s key, their access to the site, the grant and the owner’s yes until Test has answered. Signing out, or ending any of these, waits for that answer. The next request is refused. **This also holds while a plugin is busy:** uses run in rounds of three, and an owner’s change goes before every use that comes after it. A person needs a session that passed the authenticator.

If the owner who gave a grant loses that role, or their sign-in changes, their yes and their grants stop counting at once.

## A page that a program draws

A program on the admin’s side, such as Guestbook’s page, sometimes needs records together with proof of what they were read under. `ordinary.personReads(session)` and `await ordinary.agentReads(authorizationHeader)` are for that. Both give the same two functions:

```ts
const menu = await reads.inspect('guestbook', request, async held => summary(held));
const props = await reads.read('guestbook', request, { once, approve: async held => signedFor(held), use: async held => draw(held.page.rows) });
```

`request` is the same text as above, and only a page is accepted. `inspect` shows what the page would be read under. It asks Test for no record and writes no use down. `read` goes in this order, in one management transaction:

1. It holds the session or key, the grant and the owner’s yes, and compares Test’s signed record with the witness.
2. The Bridge says what the plugin is on under, and that is checked here again, with the owner’s signature.
3. `approve` sees that. Anything but `true` ends the read, and Test is never asked for a record.
4. The use is written down with `once`: 24 characters of base64url that no other read can have.
5. Test reads the page, under exactly what step 2 said. `use` sees it.
6. The access and the pairing are checked again. **What `use` gives back leaves only after the commit.**

So neither step may send, store or log anything itself. Each has three seconds. If anything fails, nothing comes back and the use isn’t written down. Then `once` isn’t spent here either, so a program with a one-time approval has to spend that itself, before it calls `read`.

| `held` has | What it is |
| --- | --- |
| `who`, `by` | Who asks and their rights. `by` is the person’s session, or the agent’s root person, client and parent agent |
| `grant`, `owners` | The grant and its end. A changed grant always has another ID. `owners` has who gave it and who allowed the plugin, with their credential epochs |
| `scope`, `plugin`, `operation`, `columns` | The stage, the exact package, instance, revision and operations, and what is asked |
| `decision` | The owner’s signed words that turned it on, with the signature, the key and the digest of its tables. The Bridge lets the login read only while the real tables are still the prepared ones |
| `at` | How far Test’s signed record goes, with the last link of its chain. The management database, the admin’s folder and Test agree on it |
| `test`, `management` | The server and login that read on Test, and the management server. They are never the same server |
| `value` | The same management transaction. It can only read here, so it can’t lock a row either |
| `signal` | Ends after three seconds, or with the pairing |
| `once`, `page` | Only in `use`. A row has the asked columns and nothing else |

A signed-in OAuth client can’t use this yet. It needs its own way to hold who it is. Don’t pass its token to `agentReads`.

## When a copy is put back

| Put back | What happens |
| --- | --- |
| Test, with or without the Bridge’s and the admin’s folder | `plugin-restored`. Every plugin is closed, also for the owner. With the right copy it goes on |
| The management database | `plugin-paused`, once anyone has changed who may use what since the copy. An ended permission could count again |
| The management database and the admin’s folder | `plugin-paused`, if Test had a signed step since the copy |

**After `plugin-paused`,** check who owns the site and who may sign in, because those came back too. Then an owner calls `renew()`. It ends every yes and every grant. Turn each plugin off and on, and give access again. **After `plugin-restored`,** there is no way yet to accept the stage. Set Test up again.

## Limits

- **If everything is put back to the same moment together, nothing here notices:** Test, both folders and the management database. Only a record on another computer could.
- If the management database and the admin’s folder are put back, and only access changed since, that isn’t noticed either. An ended grant could count again. After putting any copy back, end the grants yourself or call `renew()`.
- What visitors send, services such as email, `needs`, `provides` and changed tables [stay closed](ordinary-on-test.md#limits).
- If a change was made and its answer was lost, or access ended meanwhile, the request fails although the change is there. Send the same text again.
- Three requests run at once and the next three begin when all of them are done, because each holds a database connection while it asks for more. One slow answer holds up the others. One that waits too long fails without an answer.
- One server process and one Bridge process use a stage.
- Uses and ended grants are kept without a time limit. Nothing deletes them yet.

## Check it

This needs Linux, a local Docker socket and `postgres:17.11`. It starts two PostgreSQL servers without a network, the real management setup and a paired, running Bridge, and removes them. The sign-in and the enrolment are real. People, agents, records and the vault are made up.

```sh
node --test apps/server/test/ordinary-workflow.check.ts
```

It covers each row of the table above, restarts of both programs, [each refusal of an approval](ordinary-signer.md#what-it-is-good-for), ending access while eight requests run without a pause, a held read with each refusal and a Bridge that answers something else, and a person and an agent on the same operation. CI runs it under **Bridge isolation and migration guards**.
