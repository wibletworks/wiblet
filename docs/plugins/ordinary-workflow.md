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
| `plugin_uses` | The grant, operation and time of each answer, without its contents |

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

It covers each row of the table above, restarts of both programs, [each refusal of an approval](ordinary-signer.md#what-it-is-good-for), ending access while eight requests run without a pause, and a person and an agent on the same operation. CI runs it under **Bridge isolation and migration guards**.
