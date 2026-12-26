# Plugin kit 0.5.0

**Candidate, for plugin authors.** It describes notes, export and deletion, and previews pages with up to four columns. No site draws these pages or runs these operations through this kit. The alpha package keeps [kit 0.4.0](../plugin-sdk/README.md).

Everything in 0.4.0 is in here byte for byte, and its functions give the same results. `generate` therefore still reports `sdk: '0.4.0'`. Two functions are new.

## Build it

With Node 24, npm 11 and TypeScript on PATH, from the repository root:

```sh
out=$(mktemp -d)
node tools/plugin-kit/build.mjs "$out/kit"
(cd "$out" && npm pack --offline --ignore-scripts ./kit)
```

Install the archive as in [the author guide](../../docs/plugins/author-kit.md#build-the-author-archive), with 0.5.0 in its name. This guide is in the archive as `PAGES.md`.

## Describe what a plugin can do

```js
import { describePlugin } from '@wiblet/plugin-kit';

const { pin, operations, visitor, valid } = describePlugin(files, history);
valid('guestbook.browse', '{"columns":["form"],"offset":0,"limit":10}'); // true
```

`files` and `history` are the same as for `generate`. Each operation has its input as a JSON schema, its right, and these:

| `action` | `right` | `effect` | `approval` |
| --- | --- | --- | --- |
| `list` | `read` | `read` | `current-grant` |
| `move`, `set` | `handle` | `write` | `current-grant` |
| `export` | `export` | `disclosure` | `separate-review` |
| `delete` | `delete` | `destructive` | `separate-review` |

- **Personal columns are marked, not left out.** `columns` says of each one what kind it is and whether it is personal. Being named here lets nobody read it. The host still has to check the grant for that column, for a person and for an agent alike.
- **`valid` knows more than the schema.** It also refuses a line break in a one-line column, a repeated key, and JSON that isn’t as `JSON.stringify` writes it.
- **Export isn’t marked read-only**, although it changes nothing. A client may run read-only tools without asking, and export hands records out.
- `visitor` has the names of what visitors send. Those are never offered to a person or an agent.
- `services` has what the plugin offers to others or asks of them, such as sending email. Each is off, and naming one chooses no provider.

## Preview pages

```js
import { previewPages } from '@wiblet/plugin-kit';

const page = {
  version: 2, id: 'guestbook.entries', title: 'Messages', right: 'read', read: 'browse',
  blocks: [{ kind: 'table', size: 20, columns: [
    { field: 'name', label: 'Name' }, { field: 'message', label: 'Message' }, { field: 'form', label: 'Form' }] }],
  personal: ['name', 'message'],
  move: { operation: 'mark', right: 'handle' },
  note: { operation: 'annotate', right: 'handle', column: 'note' },
  export: { operation: 'export', right: 'export', columns: ['form', 'message'] },
  delete: { operation: 'remove', right: 'delete' },
};
const pages = JSON.stringify({ version: 2, pin, table: 'entry', exports: ['browse'], pages: [page] });
previewPages(files, history, pages).reference;
```

The template’s Guestbook has no note, export or deletion. [The plugin in the tests](example.test-data.mjs) adds them, and this page works with it. The rest of a page is as in [the page guide](../../docs/plugins/admin-pages.md#proposed-api-for-developers), except that version 2 has no `custom`.

- **Columns:** one to four that the table has under `list`. `state` is drawn by Wiblet and isn’t named. Links to other records and extra answers can’t be columns.
- **`personal`** repeats the personal columns that the page shows, in the same order. Leave it out when there are none. The preview is refused if the two differ, so a personal column can’t slip in unnoticed.
- **`export`** names its own columns, which may be any of the table. The reference lists the personal ones among them.
- **`note`:** the reference says `readable: false` when the table doesn’t list that column. No operation can then read the old note, so a screen can’t show what it would replace.
- **`reference`** has, for each page, every operation with its right, effect, approval, columns and personal columns. An owner can review it before anything is switched on.

A page from the site’s own project goes in as the fourth argument, as in 0.4.0, with `version: 2` in the file and in each page. It may use only the operations under `exports`, which can be lists and moves. It can’t show a personal column or have a note, export or deletion.

**When a page is refused,** the message says where and why, such as `pages.0.personal: expected exactly the personal columns that the page shows, in their order`. It never repeats what was in the file. Correct that place and run it again. Nothing was stored.

## What is missing

- A host that draws version 2 pages, and one that runs notes, export or deletion from them. `drawn`, `registered` and `grants` are always false.
- [The author command](../../docs/plugins/author-kit.md) and the alpha package use 0.4.0. Moving either to 0.5.0 is a change of its own, with a new archive to review.

## Check the kit

```sh
node --test tools/plugin-kit/kit.test.mjs
```

The tests compare every 0.4.0 file, install the archive offline, and run the 0.4.0 consumer against it unchanged. They send the same inputs to `valid` and to [the host’s own rules](../../internal/plugin/operations.mts), and both must agree. Run them again after changing those rules. GitHub runs them in [Plugin author tools](../../.github/workflows/plugin-author.yml). All data is invented.
