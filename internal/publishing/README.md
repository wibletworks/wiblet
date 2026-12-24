# Publishing

How a reviewed release reaches a destination in [G1B](../../docs/roadmap.md): one isolated test site on this computer, with synthetic data. The rules come from [the release boundary](../../docs/architecture.md#5-the-release-boundary) and [publishing](../../docs/architecture/08-publishing.md).

```sh
node --test internal/publishing/*.test.ts   # Node 24, no database, no network
apps/server/node_modules/.bin/tsc -p apps/site
```

## The delivery folder

[`delivery.ts`](delivery.ts) keeps what one destination serves as ordinary files. **`pointer.json` alone decides what is live.** A database row saying otherwise is wrong.

| Path | Holds |
| --- | --- |
| `pointer.json` | The name and SHA-256 of one record. Replaced whole, never edited |
| `records/<generation>-….json` | One switch: which release, who, when, the operation and candidate it came from, and a link to the record before it |
| `releases/<digest>.json` | One release: every page and picture with the SHA-256 of its bytes. The digest is its own SHA-256 |
| `files/<sha256>` | The bytes |
| `writer.lock` | The process that is switching now |

```ts
const site = writeDelivery('/path/to/delivery/test');
await site.activate(bundle, { expected: 4, …who and why }, async () => { /* last check; throw to refuse */ });
await site.live();     // the record now live, or null if nothing ever was
await site.since(4);   // every later switch, oldest first
```

**A switch, in order.** Take the lock. Refuse unless the live generation is `expected`. Write each file and read it back. Write the record. Run the caller’s last check. Replace the pointer. Files, record, pointer and their folders are each flushed to disk before the next step.

- **The generation rises on every switch,** also when the same release goes live again. An approval given before that no longer fits.
- **A record nothing points to never happened.** It stays after a refusal or a crash and does no harm.
- **After a lost answer, read `live()` or `since()`** and look for the operation ID. Repeating the switch is refused if the first one worked.
- **Anything damaged is `Unreadable`,** never treated as nothing published. No switch is made over a state that can’t be read.
- **Restoring** is another switch to a release that is still here. Nothing is ever removed, so the folder only grows.

**One writer.** The lock belongs to a running process, known by its number and start time. If that process is dead, the next writer takes the lock. If it is only paused, the lock stays, so it can’t wake up and replace something newer. Callers must also take turns through their own lock, because two of them taking over from the same dead process at the same moment is not covered. `NotSwitched` means nothing changed.

| It says | Do this |
| --- | --- |
| `another writer has this destination` | Another server is using this folder. Stop it. If it hangs, end that process, and its lock no longer counts |
| `… is not what was published` or `… is damaged` | A file changed after it was written. Keep the folder and look before doing anything else. Making that release live again writes its files afresh, but not a damaged pointer |

**Checked** with real processes: one killed after staging, after writing the record and just after the switch, and one paused before the switch. **Not checked:** power loss, a full disk, network drives, Windows, or two computers sharing a folder. It needs `ps`, hard links and flushing a folder, as on Linux and macOS. It was run on Linux only.

## The page design

A release keeps the exact code it was drawn with. [`design.ts`](../../apps/server/src/releases/design.ts) compiles a site’s design once, names it by the SHA-256 of the result and keeps it. Loading it later checks that name first, because the code is about to run in the server.

```ts
export default {
  contract: { id: 'alder-street-gallery', fields: { opens: { type: 'date', required: true }, summary: { type: 'long-text' } } },
  pages: records => [{ path: '/exhibitions', label: 'Exhibitions' }, …],
  render: (path, records, look) => '<!doctype html>…',   // null if there is no such page
  missing: (records, look) => '<!doctype html>…',
} satisfies SiteDesign;
```

- **It gets the content of the copy and nothing else.** No clock, network, drafts or people. `look` gives the name and address of a picture or linked record, as pinned in that copy.
- **The same content and design always give the same digest.** So list things in an order that comes from the content, as [the gallery](../../apps/server/src/releases/gallery.ts) does by opening date.
- **`contract` names every field it uses, with its type.** If the site’s fields no longer provide one, the design and the field are both named and nothing is drawn. `required` stops a page with a gap in it.
- **A page that still has editing marks is refused.** The gallery draws preview and public pages with one function, so this catches the wrong one going out.
- **It is trusted code from the site’s developer,** and runs inside management. Only the finished pages reach the public site.

The gallery has a home page only once **Tides** is published, because that page is written around it.

```sh
node --test apps/server/test/release-design.test.ts   # no database
```
