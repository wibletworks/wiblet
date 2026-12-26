# Turn an ordinary plugin on and off, on Test only

For maintainers of the Bridge and the server. First [install the plugin, off](ordinary-packages.md). Then the owner can turn it on for one paired Test stage, use it, and turn it off. **Nothing turns a plugin on by itself: not an install, an update, going back, a restart, a new pairing or a restored database.**

This is source with tests. No route, screen, command or MCP tool reaches it yet. `runLive` answers for it only if its host passes `ordinary: ordinaryStage(…)`, and only on Test. No host in the product does yet. [This guide](ordinary-workflow.md) joins all the parts. There is no production path: every part refuses a stage other than Test.

## Turn it on

1. **Make its tables.** A trusted supervisor calls `prepareTables(keeper, binding, installed)` in [`keeper.ts`](../../apps/bridge/src/ordinary/keeper.ts) with the exact plugin it reviewed. Keeper makes one schema and one login for this plugin, both with the same made-up name. The plugin stays off. This happens once for each plugin.
2. **Review.** `review({ action: 'turn-on', files, allows })` in [`ordinary-packages.ts`](../../apps/server/src/ordinary-packages.ts) takes the admin’s own copy of the package and the operations the owner chose. The copy has to match the installed one byte for byte. The answer lists what will be allowed and what stays closed.
3. **Sign and send**, as for an install. The signed words also name the allowed operations and a digest of the tables.

The Bridge turns it on only if all of this is true:

- The owner’s current key signed it, for this pairing, plugin, version, digest and revision.
- The Bridge’s own stored files and every earlier signed step pass their checks again.
- The tables were made for exactly this declaration, and are now as Keeper left them. Any change to their columns, rules, rights or login counts.
- The host supplied `on`, and `on.allows(plugin)` says yes, again just before the commit. **Without `on`, everything stays closed.**
- The version was never withdrawn, as far as the database, the Bridge or the admin remembers.

**Turn off** needs only the owner’s signature. It waits for operations that have begun, at most four seconds each, and none begins after it. Records stay. **Withdraw** also stops a plugin that is on. To update, go back or remove, turn it off first.

## Use it

[`ordinaryUse(paired, caller)`](../../apps/server/src/ordinary-use.ts) is the one way in, for people and agents alike. `caller` holds the person’s session or the agent’s key while the request runs, and says who asks, their rights (`read`, `handle`, `export`, `delete`) and whether they may see personal columns. A route and an MCP tool should both call this function. [The whole workflow](ordinary-workflow.md) has a `caller` that takes these from an owner’s grants.

```ts
const use = ordinaryUse(paired, caller);
await use('guestbook', JSON.stringify({ operation: 'guestbook.browse', input: { columns: ['state'], offset: 0, limit: 20 } }));
```

- A page has at most 50 records. `more` says that there are others, also when a page was cut to fit the link.
- A change names the record’s version and a key of its own. If no answer comes, send the same text again: it happens once. The same key for something else is refused.
- Personal columns and visitors’ answers are refused unless the caller may see them. An agent never gets them by default.
- Each change is kept with who made it, whether that was a person or an agent, and the operation. Reading isn’t kept here, so the caller should record it.

The plugin’s login can reach only its own tables. It can change only what the declared operations change, but it can read every column of them, personal ones too. PostgreSQL doesn’t hide those from it: the Bridge’s code leaves them out of an answer. Its rows also ask whether the plugin is on, so that login sees nothing once it is off.

## When a database is put back

An earlier copy of Test’s database could say that a withdrawn plugin is on. So the Bridge and the admin each remember, in `plugins-seen.json` in their own private folder, how many steps there were, the last link of a chain over all of them, and every withdrawn version. [`ordinary-fence.mts`](../../internal/plugin/ordinary-fence.mts) compares them each time.

| What happened | Result |
| --- | --- |
| The database is behind, or has other steps | `plugin-restored`. Every plugin is closed, for the owner too |
| The database and the Bridge’s folder were both put back | The admin still notices. `plugin-restored` |
| The Bridge or the admin lost its file, and the database has steps | `plugin-restored` |
| A decision was sent and no answer came | That plugin is closed until a later step for it is known. A withdrawal counts at once |
| The Bridge stopped after a commit and before it wrote its file | It checks the signed steps in between and goes on |

**There is no way yet to accept a restored stage.** It stays closed. Don’t delete or edit the file to open it. Set Test up again instead.

## Limits

- **What visitors send stays closed**, and so does its operation. It needs a form from a live release, checked by the part of the Bridge that takes visits.
- A plugin that asks for a service, such as email, can’t be turned on. One with `needs` or `provides` can’t be installed.
- A plugin whose tables differ from the ones that were made can’t be turned on. There is no migration.
- If the database, the Bridge’s folder and the admin’s folder are all put back together, these two records can’t notice. [The witness in the management database](ordinary-workflow.md#when-a-copy-is-put-back) does.
- The admin says who asks and what they may do. The Bridge checks the request against that, but trusts the paired admin for it.
- One admin process and one Bridge process use a folder. Two at once aren’t supported.
- `on.key` is 32 bytes that the vault keeps. If it changes, repeating an earlier change is refused.

## Check it

`ordinary.check.ts` needs Linux, a local Docker socket and `postgres:17.11`.

```sh
node --test apps/bridge/test/ordinary.test.ts apps/bridge/test/ordinary-fence.test.ts apps/bridge/test/ordinary-mount.test.ts
node --test apps/bridge/test/ordinary.check.ts
node --test apps/server/test/ordinary-packages.test.ts
```
