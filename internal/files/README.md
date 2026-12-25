# Files on disk

Keeps large files in a folder, each under the SHA-256 of what it holds. [Documents](../../apps/server/README.md#documents) are kept in one, so that they don’t go through the database. It knows nothing of sites, people or PostgreSQL, so the admin and [the Bridge](../../docs/architecture/07a-bridge-runtime.md) can each have one of their own.

```sh
node --test internal/files/*.test.ts   # Node 24, no database, no network. `pnpm test` runs it too
```

```ts
const store = fileStore('/path/to/media');           // leaves 1 GB of the disk free
const { hash, size } = await store.put(request, 20_000_000);
await pipeline((await store.open(hash)).read(0, 1023), response); // from node:stream/promises: it closes the file if the visitor leaves
```

| Function | What it does |
| --- | --- |
| `put(from, limit, beforeRename?)` | An optional async callback receives the hash after writing and before the final rename. If it fails, the temporary file is discarded. This lets a caller reserve the name through registration. Keeps what comes from a stream. Once it gives the name, the file is whole and on disk. A lost connection, a crash or a full disk leaves no half. The same file again is one file, and mends a damaged one |
| `open(hash)` | Its size, and `read(first, last)` for all or part of it |
| `whole(hash)` | Reads all of it and checks it. Run it before a file is copied somewhere that counts |
| `has(hash)`, `list()` | What is there, one at a time |
| `remove(hash, untouched)` | Takes one away for good, unless someone added it in that many milliseconds |
| `clear()` | What a crash left. Run it at the start |

`send.ts` has what a server needs to pass one on: `named` writes the name of a download so that no name can break the header, `pour` closes the file also when the visitor has left, and `partOf` reads which part a browser asks for.

It throws `TooLarge`, `Full`, `Missing` or `Damaged`, so that a person can be told which.

- **It never has a whole file in memory,** and uses nothing but Node’s own modules.
- **Who uses it decides what may go.** Say in the database what a file is for *after* `put` has given its name. Then remove only what no row names, and what nobody has added for a day: `remove(hash, 86_400_000)`. That day is for whoever has the file here and hasn’t written their row yet. `put` counts as adding, also for a file that was there.
- **Nobody else on the computer can read the folder.** It isn’t encrypted.
- **What to back up** is every folder with a name of two letters. A file never changes, so a copy only needs new names. Copy the database first and the files after, and remove nothing in between. Then no row in the copy names a file that it lacks. A file too many does no harm.

| In the folder | Holds |
| --- | --- |
| `ab/<sha256>` | The files, by the first two letters of their names |
| `installation`, `unneeded.json` | Whose folder it is, and since when nothing has needed a file. [The server](../../apps/server/src/media.ts) writes both |
| `new/` | What is being written, and for a moment what is being removed |

Not tried on Windows, on a network drive, or by pulling a plug: the order of writing, flushing and renaming is the same as for [a release](../publishing/README.md#the-delivery-folder).
