# Install an ordinary plugin on Test, off

For maintainers of the Bridge and the server. An ordinary plugin is any package other than Forms and email providers, which have their own paths. The owner can install, update, withdraw and remove one on a paired Test stage. **It stays off. There is no turn-on step, and nothing here grants a plugin anything.**

This is source with tests. No route, screen, command or MCP tool reaches it yet.

## What the owner signs

[`ordinary.mts`](../../internal/plugin/ordinary.mts) writes one decision as exact words. They name the installation, site, stage, database, pairing, owner, publisher, ID, version, package digest, action and the plugin’s revision that the owner saw. The owner’s Ed25519 key signs those words. A decision is good for at most 15 minutes and is used once.

| Action | Needs | Leads to |
| --- | --- | --- |
| Install | The ID isn’t installed | Off |
| Update | A newer version. Works from off or withdrawn | Off |
| Withdraw | This version is installed and off | Withdrawn. This version can never come back |
| Remove | This version is installed | Removed. Its files are deleted from Test |

- The first install gives the plugin an instance number. It stays the same through every later step, also after removal.
- An ID keeps its first publisher for good. A version keeps its first bytes for good.
- Each plugin has its own revision, so a change to one doesn’t spoil the review of another.

`inspectOrdinary(files)` checks the package with [the usual declaration rules](declarations.md) and says what it brings: tables, personal columns, operations, rights and services. The names in it are the publisher’s own words, so show them as plain text. A package must stand alone: one with `needs` or `provides` is refused. All its files together may take about 700,000 bytes.

## Check it

```sh
node --test apps/bridge/test/ordinary.test.ts
```
