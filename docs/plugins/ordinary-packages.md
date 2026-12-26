# Install an ordinary plugin on Test, off

For maintainers of the Bridge and the server. An ordinary plugin is any package other than Forms and email providers, which have their own paths. The owner can install, update, withdraw and remove one on a paired Test stage. **It stays off until the owner takes one more signed step, which [has its own guide](ordinary-on-test.md).**

This is source with tests. No route, screen, command or MCP tool reaches it yet.

## What the owner signs

[`ordinary.mts`](../../internal/plugin/ordinary.mts) writes one decision as exact words. They name the installation, site, stage, database, pairing, owner, publisher, ID, version, package digest, action and the plugin’s revision that the owner saw. The owner’s Ed25519 key signs those words. A decision is good for at most 15 minutes and is used once.

| Action | Needs | Leads to |
| --- | --- | --- |
| Install | The ID isn’t installed | Off |
| Update | A newer version. Works from off or withdrawn | Off |
| Go back | An earlier version that was here with the same bytes and wasn’t withdrawn. Works from off or withdrawn | Off |
| Withdraw | This version is installed, on or off | Withdrawn, and stopped if it was on. This version can never come back |
| Remove | This version is installed and not on | Removed. Its files are deleted from Test |

- The first install gives the plugin an instance number. It stays the same through every later step, also after removal.
- An ID keeps its first publisher for good. A version keeps its first bytes for good.
- Each plugin has its own revision, so a change to one doesn’t spoil the review of another.

`inspectOrdinary(files)` checks the package with [the usual declaration rules](declarations.md) and says what it brings: tables, personal columns, operations, rights and services. The names in it are the publisher’s own words, so show them as plain text. A package must stand alone: one with `needs` or `provides` is refused. All its files together may take about 700,000 bytes.

## On the Bridge

[`ordinary.sql`](../../apps/bridge/src/ordinary/ordinary.sql) is a schema of its own, `ordinary`, in Test’s database. The Forms setup counts one generation for the whole stage and closes if another package moves it, so ordinary plugins don’t use its tables, logins or file store.

1. After Keeper’s usual setup, a trusted supervisor calls `prepareOrdinary` in [`keeper.ts`](../../apps/bridge/src/ordinary/keeper.ts). It gives the owner’s confirmed public key, the current pairing and the PostgreSQL system number, and holds them through the commit. The vault sets the password of the one new login, `ordinary_writer`. That login can call five functions and read no table. If any of this fails, nothing is left behind.
2. `ordinaryStage` in [`host.ts`](../../apps/bridge/src/ordinary/host.ts) answers one call on the paired link, `plugin.ordinary.v1`. It takes `{ do: 'list', since }`, `{ do: 'change', message, signature, files }`, or `{ do: 'use', … }` for [a plugin that is on](ordinary-on-test.md#use-it). `since` is the number of the last step the admin knows. It checks the signature, the package and the pairing files.
3. `ordinary.apply` refuses if the owner’s current key isn’t the one the signature was checked against. It reads every fact from the signed words, checks the lifecycle, works out the digest again from the bytes, and keeps the files, the decision and the receipt in one transaction. One stage takes at most 32 installed plugins.
4. After a new pairing or a new owner, call `rebindOrdinary`. Installed plugins stay, and one that was on is closed. Decisions for the earlier pairing stop counting, and an earlier pairing can’t return.

`list` replays every signed step and checks the stored files. A plugin that fails says `damaged: true`, hides no other, and can still be withdrawn and removed. `reopen(id)` gives a checked copy of the files inside the Bridge only.

## On the server

[`ordinaryPackages`](../../apps/server/src/ordinary-packages.ts) is for a trusted caller that has the owner’s authenticated session, their credential epoch, the enrolled signer’s public key and the paired folder. It holds no signing key and adds no route.

1. `list()` shows what is on Test.
2. `review({ action, files })`, or `review({ action, id })` to turn off, withdraw or remove, gives the words to sign, what is there now and what the package brings.
3. The owner signs the words outside this process. `send(review, signature)` checks the signature, holds the owner’s session and role while Test answers, and returns `done` with the receipt.

A lost answer is asked for once more by itself. `unsure` means that it may have happened: keep the review and signature, and send the same two again. That is also the answer if the pairing, session or role is lost after the words were sent. A refusal is thrown, and then nothing happened.

An agent can’t do this yet. When a route is added, a Full Owner agent’s tool belongs beside it with the same check.

### When something goes wrong

- **No answer came back.** Send the same words and signature again. The Bridge gives the receipt it gave the first time, also after the 15 minutes, and nothing happens twice.
- **A plugin is damaged.** Withdraw and remove it, then install a newer version. Don’t edit the tables.
- **Keeper isn’t sure whether its commit happened.** Look for the `ordinary` schema and the login before trying again. A second `prepareOrdinary` is refused if either is there.

### Limits

- PostgreSQL can’t check an Ed25519 signature. The Bridge does that before each change and at each `list`. Someone with the password of `ordinary_writer` could store a step that nobody signed. It would show as damaged and `reopen` would refuse it.
- Removing a plugin doesn’t check whether a live release uses it. No page can use one yet. Its tables and records stay after removal, and nothing deletes them yet.
- `runLive` takes the call as an option. No host passes it yet.

## Check it

`ordinary.check.ts` needs Linux, a local Docker socket and `postgres:17.11`. It runs the real Forms setup beside this one and compares its tables, rights and logins before and after.

```sh
node --test apps/bridge/test/ordinary.test.ts apps/bridge/test/ordinary-fence.test.ts
node --test apps/bridge/test/ordinary.check.ts
node --test apps/server/test/ordinary-packages.test.ts
```
