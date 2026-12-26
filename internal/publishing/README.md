# Publishing

How a reviewed release reaches a destination in [G1B](../../docs/roadmap.md): one isolated test site on this computer, with synthetic data. The rules come from [the release boundary](../../docs/architecture.md#5-the-release-boundary) and [publishing](../../docs/architecture/08-publishing.md).

```sh
node --test internal/publishing/*.test.ts   # Node 24, no database, no network. `pnpm test` runs it too
apps/server/node_modules/.bin/tsc -p apps/site
```

## The delivery folder

[`delivery.ts`](delivery.ts) keeps what one destination serves as ordinary files. **`pointer.json` alone decides what is live.** A database row saying otherwise is wrong.

| Path | Holds |
| --- | --- |
| `pointer.json` | The name and SHA-256 of one record. Replaced whole, never edited |
| `records/<generation>-….json` | One switch: which release, who, when, the operation and candidate it came from, and a link to the record before it |
| `releases/<digest>.json` | One release: every page and picture with the SHA-256 of its bytes. The digest is its own SHA-256 |
| `files/<sha256>` | The bytes, of a page or a picture and of a document of 200 MB alike |
| `writer.lock` | The process that is switching now |
| `copies/<name>/` | One [copy that is shown for a limited time](#a-copy-for-a-limited-time): `copy.json` says until when, and its pages lie beside that. No part of what is served |
| `stage.json`, `has-stage` | [Who may look](#who-may-look), and an empty file that says there has to be one. Neither is there for a test site from before stages |

```ts
const site = writeDelivery('/path/to/delivery/test');
await site.activate(bundle, { expected: 4, …who and why }, async () => { /* last check; throw to refuse */ });
await site.live();     // the record now live, or null if nothing ever was
await site.since(4);   // every later switch, oldest first
```

**A switch, in order.** Take the lock. Refuse unless the live generation is `expected`. Write each file and read it back. Write the record and the new pointer beside the old one. Run the caller’s last check. Rename the new pointer into place. Files, record, pointer and their folders are each flushed to disk before the next step.

- **Every file is read and checked twice,** before anything is written and once all is there. Up to eight are read at once, because a site has one for each page. They are written one by one, so a switch that stops leaves nothing still writing. The database gives them in answers of up to 8 MB. With 300 exhibitions a visitor had the new page 157 ms after pressing **Publish** over HTTP, 185 at the 95th of 50. One file at a time it was 278 and 327.
- **A large file never goes through memory.** In the manifest it has a `size`, and `files` of the bundle doesn’t have it: it comes out of `large`, such as [the folder that management keeps documents in](../files/README.md). Call `prepare(bundle)` before anything else, because copying can take minutes and a switch holds everyone else up. What it brings is checked as it comes and once more where it lies. Nothing refers to it until the switch.
- **`open(hash, size)` gives any part of a large file.** All of it is checked the first time a program sends it, and again after anything about it changed on disk. The reader checks the same open file it serves, so a replacement at the same path cannot pass the check on its behalf. Concurrent readers share the check only for the same device, inode, size and timestamps. Each checks those details again before serving. Keep published files immutable while streaming and repair by replacement.
- **The generation rises on every switch,** also when the same release goes live again. An approval given before that no longer fits.
- **A record nothing points to never happened.** It stays after a refusal or a crash and does no harm.
- **After a lost answer, read `live()` or `since()`** and look for the operation ID. Repeating the switch is refused if the first one worked.
- **Anything damaged is `Unreadable`,** never treated as nothing published. No switch is made over a state that can’t be read.
- **Restoring** is another switch to a release that is still here. No release is ever removed, so the folder only grows. Only `copies` is emptied.

**One writer.** The lock belongs to a running process, known by its number and start time. If that process is dead, the next writer takes the lock. If it is only paused, the lock stays, so it can’t wake up and replace something newer. Callers must also take turns through their own lock, because two of them taking over from the same dead process at the same moment is not covered. `NotSwitched` means nothing changed.

| It says | Do this |
| --- | --- |
| `another writer has this destination` | Another server is using this folder. Stop it. If it hangs, end that process, and its lock no longer counts |
| `writer.lock is damaged` | Make sure no server is using this folder, then delete that one file |
| `… is not what was published` or `… is damaged` | A file changed after it was written. Keep the folder and look before doing anything else. Making that release live again writes its files afresh, but not a damaged pointer |

[Search in a site](search.md) reads one release from here and writes nothing. So does [the export to another server](../../apps/site/README.md#export-a-site-to-another-server), which writes to a new folder of its own.

[Receipts](../../apps/intake/README.md#the-folder) are kept in a folder of their own, with the same care. [`receipts.ts`](receipts.ts) and [`receipts.sql`](receipts.sql) are theirs, and nothing about a release depends on them.

**Checked** with real processes: one killed after staging, after writing the record and after the last check and just after the switch, and one paused before the switch. **Not checked:** power loss, a full disk, network drives, Windows, or two computers sharing a folder. It needs `/proc` or `ps`, hard links and flushing a folder, as on Linux and macOS. It was run on Linux only.

### Who may look

[`access.ts`](access.ts) keeps it beside what is served: `open` or `private`, whether search engines may list the pages, the name of a cookie and a key. So a stage can let people in and keep them out with no database. Whoever can read the key can read the pages too.

```ts
const stage = await writeStage(folder, { id: 'test', access: 'private', search: false });   // always with a new key
ticket(stage, 4)                 // '/-/enter?t=…', for release 4: once, and within a minute
visit(stage, 4)                  // what the cookie holds: 15 minutes at most
const here = door();             // one for each running stage
here.enter(stage, text, live);   // the cookie for a ticket, or null
here.admits(stage, cookies, live);
```

- **Everything signed is for one stage, one release and one key.** A new release, a new key or the time ends it.
- **A ticket never passes for a visit,** so an address that someone copied is worth nothing once used. A stage refuses tickets from before it started, because it can’t know which were used.
- **Writing the file always takes a new key.** So whatever changes also ends every visit there.
- **A damaged or lost file is `Unreadable`,** and the stage shows nothing until it is put right.

`node --test apps/site/test/*.test.ts` tries these by the clock, and puts one shared cache in front of three stages.

## The page design

A release keeps the exact code it was drawn with. [`design.ts`](../../apps/server/src/releases/design.ts) compiles a site’s design once, names it by the SHA-256 of the result and keeps it. Loading it later checks that name first, because the code is about to run.

```ts
export default {
  contract: { id: 'alder-street-gallery', fields: { opens: { type: 'date', required: true }, summary: { type: 'long-text' } } },
  pages: records => [{ path: '/exhibitions', label: 'Exhibitions' }, …],
  render: (path, records, look) => '<!doctype html>…',   // null if there is no such page
  missing: (records, look) => '<!doctype html>…',
} satisfies SiteDesign;
```

- **It gets the content of the copy and nothing else.** No clock, network, drafts or people. `look` gives the name and address of a picture or linked record, as that copy has it.
- **The same content and design always give the same digest.** So list things in an order that comes from the content, as [the gallery](../../apps/server/src/releases/gallery.ts) does by opening date.
- **`contract` names every field it uses, with its type.** If the site’s fields no longer provide one, the design and the field are both named and nothing is drawn. `required` stops a page with a gap in it, also on pages where nothing else changes. Spaces alone are a gap. `ready` is for a field the site may not have yet: nothing is wrong without it, and it is drawn once it is there. If the site has it with another type, that is named as above.
- **`look` of a document** also has `about`, its kind and size in words. **`look.film(value)`** gives the frame for a film, from [`players.ts`](players.ts): one that holds a link and nothing else, so nothing is asked of YouTube or Vimeo until a visitor follows it. A page that has one gets `players` in the manifest, and the site lets that page alone show those players in a frame. Only the two that `PLAYERS` names can ever be there, and a frame that a design writes itself gets nothing.
- **A page with a place for search results** gets `finds` in the manifest. [What that place is](search.md#the-mark-in-a-release).
- **A page that still has editing marks is refused,** however a browser would read them. The same letters in someone’s text are fine. The gallery draws preview and public pages with one function, so this catches the wrong one going out.
- **A picture or a font that a page has written into it goes out as a file,** once for all pages, under its SHA-256. One that can’t be, because of its kind, its size or how it is written, is refused: the editor shows it, so nobody would have known. [What a template can do](../../projects/gallery/README.md#pictures-and-fonts).
- **It comes from the site’s developer, and runs [in a room of its own](#where-it-runs).** Only the finished pages reach the public site.

The gallery has a home page only once **Tides** is published, because that page is written around it.

```sh
node --test apps/server/test/release-design.test.ts   # no database
```

### Where it runs

A site’s code never runs in the program that has the passwords and the right to publish. [`ask.ts`](../../apps/server/src/room/ask.ts) starts another for each question, gives it the code and the content of that copy, and ends it: which fields it uses, its pages, a whole copy, what another design would stop showing.

- **It has no environment and may open no file but the program’s own,** start nothing and write nothing. Those are Node’s own limits (`--permission`).
- **It can import nothing,** also not by a name put together while it runs. `process`, `fetch`, `WebSocket` and the like are gone, and `console` says nothing. The date, chance, `URL` and `Intl` are there as always. A page that uses what isn’t there stops, and that is said.
- **With Docker it has no network either.** The service `draw` does it, with no secret and no volume but the one with its socket, on which only the admin can ask. **With Node the network is closed only by taking away the ways to it.** A test goes through everything that a page can get hold of and finds none, which isn’t a proof.
- **6.5 seconds and 384 MB,** because the database gives a whole copy seven. A page that never ends stops there. Others are drawn meanwhile, two at once with Docker, and the admin answers everyone.
- **What comes back is looked at like anything from outside:** the pages as above, and every file has to be what its name says.

It costs about a tenth of a second for each question. 800 short pages take as long as they did, and give the same digest.

**A project’s template goes the same way** in `check`, `build`, `preview`, `import` and `update`: [`checking.ts`](../../apps/server/src/checking.ts) runs in there, and [`project.ts`](../../apps/server/src/project.ts) asks for it. What `check` finds [worth a look](../../projects/gallery/README.md#worth-a-look) does too. Loading has 30 seconds, and drawing every page every way ten minutes, because only the person at the command line waits. In `preview` it has one, so that a loop somebody just saved is soon said.

**In the browser it has a wall of its own.** The admin draws previews with the site’s code too, but [in a worker behind a frame that has nothing of the person who looks](../../apps/admin/README.md#where-the-sites-code-runs).

```sh
node --test apps/server/test/room.test.ts   # no database
```

### An imported site

[`template.ts`](../../apps/server/src/releases/template.ts) turns the [template a site was imported with](../../projects/gallery/README.md#what-a-template-does) into such a design, so its developer writes nothing more. The template and those few lines are built together and kept by their SHA-256 like any other.

- **Its contract is the site’s own fields,** as they were imported. Only the title is `required`. The template already has to draw the rest empty. What the project’s manifest lists as [`ready`](../../projects/quarry-steps/README.md#ready-for-a-field-the-site-may-not-have) is in it as `ready`. A project that lists nothing gets the design it always had, byte for byte.
- **A project with [pages, menus and settings of its own](#pages-menus-and-settings)** gets [`site-design.ts`](../../apps/server/src/releases/site-design.ts) around its template instead, with the function that draws the admin’s preview. Its contract says so in `parts`. Any other project’s design doesn’t have that file, and a test holds its ID to what it was before.
- **A field [the project no longer has](../persistence/README.md#a-newer-version-of-the-project) still counts for a design made when it did.** Its values are in the releases and the drafts. So a copy that waits, the page design of an earlier release, or the whole of one can still go out, and a reviewer sees that field’s changes. A draft’s value in it isn’t offered, and one that is sent is refused like a field that isn’t there.
- **A record made under one design can lack a field that another needs.** A copy then holds it empty, so the design never has to tell absent from empty.
- **Text and long text are the same to a design,** because both are text.
- **Records go to it in the order of their IDs,** and fields in the site’s order. A list it doesn’t sort is then the same each time.
- **A page of one record is listed by that record’s title.** The template may call each of them **Its own page**.
- **For an address it doesn’t have,** the template is asked for `/not-found`. If it stops or gives no whole page, visitors get a plain one.
- **It gets a copy of its own each time it draws.** So one that fills a gap or changes a value changes that page and never what was approved.
- **If it stops on a page, no copy is made.** The person is told which page, or that it stopped while listing them. What it said is left out, because it can quote someone’s words.

## Reviewed copies

[`release.sql`](release.sql) keeps what was reviewed, who allowed it and what was switched, in a `releases` schema beside the drafts. [`gateway.ts`](../../apps/server/src/releases/gateway.ts) is the only way to use it. It answers the admin’s [`ReleaseGateway`](../../apps/admin/src/release-contracts.ts) for one signed-in person, taken from the server’s own session.

```ts
const people = releases(host, session, site, publishing);
await people.compare({ recordId: 'tides', destinationId: 'test' });          // drafts against what is served
await people.freeze({ operationId, destinationId: 'test', expectedGeneration: 4, changes: [{ recordId: 'tides', fieldId: 'opens', value: '2027-02-12' }], note: '' });
await people.approve(intent); await people.activate(intent);                 // the intent names exactly what the person saw
await people.check({ candidateId: 'c-7', generation: 5 });                   // asks the site for every page
```

### What goes in

- **A copy starts from what is served and adds only the named changes.** Everything else in the drafts is listed as left out. The pages are drawn and stored at that moment, so nothing later can get in.
- **Values come from one moment** of the drafts and of what is served. Pictures and artist names are pinned with them.
- **Sending a value the draft doesn’t have** takes the right to save that field. The draft keeps its own.
- **It is refused, with the reason,** if a page would lack something its design needs, if a needed value is only in the draft and not included, if a picture has no description or a framing the draft couldn’t hold, or if it would close before it opens.
- **If what is served was corrected after the draft’s value was written,** the change must say in `replaces` which release it replaces. A value written after that copy was made is newer, even if the copy went out later.
- **A new page design never goes out with a correction.** `compare` says when the site’s code has one, and `freeze` uses it only when `design` names it.

**The site’s fields are read from the database for each request,** so one an owner adds counts at once, without a restart. A site from before they were recorded uses the ones its server started with. `comparison.fields` and `candidate.fields` describe the fields in the lists beside them, because a screen that was open already doesn’t know a new one. A field the page design has no place for is listed with a blocker: **The page design doesn’t show Credit, so this stays in the draft.** `candidates.fixed` keeps the revision of the structure a copy was made under, as `schemas`. No answer gives it out, because a number that jumps would tell of a field someone can’t see. `served` gives a field added since the release as empty, and leaves out what never goes out, such as an artist’s other fields or one the project no longer has.

**How it asks.** `compare`, `freeze`, `candidate` and the checks of who may see a copy ask the database one question for all fields, one for all links and one for all authors, however many there are. The rule for one is still a function in the database, `granted_fields`, `hold_link` or `releases.authors`, and nothing here decides instead of it. Don’t put a question into a loop over fields: `release-many.test.ts` counts them, and puts each answer beside the one that asking field by field gives, for people who see different parts of a site, also of one with a menu that goes to several pages. `freeze` asks about links first, because that is where it can wait for someone who takes a grant away. Only after it does it ask who may save. Two things it still does one at a time: it reads each picture that no release here has pinned yet, and it writes each file of the pages. A picture can be megabytes, so they don’t go into one answer.

| Exhibitions that were never published, with seven fields each | `compare` | One copy with all of them |
| --- | --- | --- |
| 300 | 0.8 s | 1.7 s |
| 700 | 1.6 s | 5 to 7 s |
| 1,000 | 2.3 s, and 3.0 over HTTP | Refused. PostgreSQL ends it after 7 s, and the answer over HTTP is `503` |

Middles of a few tries on 25/12/2026, without HTTP unless it says so, on 4 × Intel Xeon at 2.30 GHz, with PostgreSQL beside it. Over HTTP one copy can have 10,000 changes and 5 MB, so an import of several hundred goes out at once. The time is what stops a larger one.

**A site can’t grow far past 800 pages yet.** Every copy draws every page, also for one corrected date, and an imported template gets all records afresh for each. So twice as many pages take four times as long to draw. In steps of 160 exhibitions a copy with 640 pages took 4.6 s and one with 800 5.8, and the one with 960 was refused. The part that takes long is built into each site’s page design, so changing it gives every imported site a new design to review.

**Whose work a difference is.** `mine` on a difference means that everything done to that value, since the draft last matched what is served, was done by the person asking. `others` names everyone else with a part in it, newest first. Typing over a colleague’s words doesn’t make them one’s own, and neither does having lent an agent the right, or putting back what is served and then undoing that. It asks who ever had a part in exactly that value, as a copy does when it is made. Exactly is meant: a colleague’s sentence brought back with one character changed counts as the work of whoever changed it. A difference with neither has no known author. What an agent did reads “Claude Code, an agent for Jo Example” there and in `changedBy`, so that a person who reviews it sees both.

`comparison.names` and `candidate.names` say what the pictures and records in their values are called. An installation’s Workbench has no such list of its own.

### What an owner put away

A field or a collection that an owner [put away](../persistence/README.md#putting-something-away) counts as empty in every draft, whatever the draft still holds. So a comparison lists each entry that is served with it, with `away` on the difference, `draft` null, and whoever put it away in `mine` or `others`. That person counts as having worked on it where the rule asks for someone else’s approval. An entry that has a page of its own, or that the site’s code lists, has one such line when its whole collection was put away: that of its name. Taking that off takes the entry off with everything in it, and the copy lists each field that goes.

- **Only what a page shows is listed.** A value that neither the design served now nor the newest one has a place for has nothing to be taken off.
- **It can only be taken off.** `freeze` refuses any other value for it, also in a copy that is made again. A change can say `away: true`. It is then refused if the field was brought back meanwhile, because the person agreed to something else.
- **Bringing it back needs no choice.** Taking it off doesn’t count as a correction of the draft’s value, unless what was served was another value than the draft’s.
- **What was reviewed goes out as it was.** A copy that waits, bringing back a release and bringing one stage to another aren’t held up. What they show of it is a difference again afterwards.
- **`served(recordId)`** names such fields in `away`, and leaves them out of `body`, because the draft on screen has no such field.
- **`still({collection, field})`** says for every stage on how many entries’ pages it shows, with the titles of the first five. Without `field` it is about every field that links to the collection. `count` is null for a stage that can’t be read, and the others still answer. Whoever isn’t an owner gets null in place of the list.

`apps/server/test/release-put-away.test.ts` checks this.

### What is wrong with its pages

`candidate.findings` lists it, worked out from the stored pages when someone opens the copy. So a copy from before this has it too. Each finding is compared with the release the copy starts from, which is what is served now for every copy that can still go out: `new`, `there` already, or `fixed`.

| `kind` | Found | Consequence |
| --- | --- | --- |
| `hidden` | A page asks search engines to stay away, in a `robots`, `googlebot` or `bingbot` line. Only looked for on an open stage where `search` is on | If they may list that address now, the copy stops. A new page that says so, or one that did already, is only listed |
| `file` | A page asks for a picture, style, script, font or other file that isn’t in the copy | Stops the copy if it is new, except the first one of a stage |
| `link` | A link inside the site leads to no page | Only listed |

- **What stops a copy is in `blockers` as well,** so `approve` and `activate` refuse it. Nobody can wave it through: the page has to be corrected.
- **What visitors have already never holds up a correction,** also a missing file. A missing address counts as old if any page of the release has it. So a fault of the page design doesn’t stop the next exhibition, and is one finding that names its first ten pages and says on how many it is.
- **The first release of a stage has nothing before it,** so a missing file is listed as new and doesn’t stop it. Otherwise a design that Production already shows with a gap could never reach an empty Test, which Production may be waiting for.
- **To hide a page from search engines on purpose,** its operator has to run `wiblet stage production no-search` first, publish it, and then run `search`. No one in Wiblet can.
- **Only the site’s own addresses count,** exactly as the site answers them. `/Tides` and `/tides/` are not `/tides`. What follows `?` or `#`, other sites, `mailto:`, `data:` and Wiblet’s own `/-/` are left alone. A page of another stage is another site.
- **It reads tags, not words.** Comments, scripts and text are skipped. [`findings.ts`](../../apps/server/src/releases/findings.ts) shares its reader with the one that looks for [pictures written into a page](#the-page-design), so there is one to get right. It is no full HTML parser, and draws nothing: a file in a style sheet’s `@import`, or in markup that a browser would repair in an unusual way, can be missed.

With 300 exhibitions on both sides it took 62 ms the first time, PostgreSQL included, and 8 ms after that, because what a page says is remembered by the SHA-256 of its bytes, for up to 20,000 pages. `findings.test.ts` has the cases without a database, and `release-findings.test.ts` goes through real stages.

### Reports by a program of your own

Some faults show only in a browser. Wiblet brings none. So a stage can wait for a report by a program its operator runs, a **runner**. [One for phones](../../tools/phone-controls/README.md) is here as an example. `terms.needs` names each check with the version that counts now, as in `{ "phone-controls": "1" }`. Without it nothing here asks for one.

| `candidate.reports[].state` | Means | Goes out |
| --- | --- | --- |
| `missing` | None that counts has come. The words say that, and not that the site is wrong | No |
| `failed` | It found something. `message` says what and on which page | No |
| `unstable` | It failed and passed on this same copy | No. Make a new copy |
| `passed` | | Yes, if nothing else stops it |

- **A report counts for one copy, one version of the stage’s terms and one version of the check.** So a copy that is made after a live correction starts without one, and any change of the rules, the terms or the address asks for it again. Older ones stay in `said`, with `counts: false`.
- **`approve`, `activate` and the last look before the switch each ask.** One that fails after that last look is too late, as it would be after publishing. An older version of Wiblet on the same database can’t make or approve a copy here, but it could publish one that failed after its approval. Stop the older one first.
- **`releases.evidence` is only ever added to.** The same report twice is one row, also at the same moment. Two that differ are both kept, in whatever order they come.

**What a runner can do.** `wiblet runner phone-controls` makes a token and shows it once. `releases.runners` keeps its SHA-256. The name is the one check it may speak for. With `Authorization: Bearer <token>` it has three addresses, each a `POST` with JSON. Any other key in the body is refused, and so is a request from a browser’s page.

| Address | Body | Answer |
| --- | --- | --- |
| `/api/runner/waiting` | `{}` | `{ check, copies: [{ candidateId, digest, stage, terms, version, failed, pages }] }`, the newest 50. `pages` are the addresses that would change |
| `/api/runner/file` | `{ candidateId, path }` | `{ type, data }`, a page or picture of that copy in base64 |
| `/api/runner/report` | `{ candidateId, digest, terms, version, passed, found }` | `{ status: "kept" }`, with `201` or, for a repeat, `200`. `found` has up to 50 of `{ path, what }`, and none if it passed |

- **Only copies that wait for it:** ones that could still go out as things are, on a stage that needs its check, and that it hasn’t passed. One that failed still waits, so it can be looked at again. For any other copy, a stage, a draft or a name nobody has, `file` and `report` say `403` `denied`. A copy it has passed takes a report still, so a failure that comes second isn’t lost, but can’t be read any more.
- **It hears of no person, note, draft or value,** beyond what is on those pages. It can’t approve or publish. But it reads pages before they are public, so give the token only to a program you trust, and know that a runner that lies can hold up or let through what it is asked about.
- **`409`:** `changed` if the copy or the rules aren’t the ones named, and `full` after 20 reports on one copy. **`429`** after 1,200 requests in a minute, which the server counts for itself and forgets when it stops. **`401`** for a token that isn’t good, or was removed.
- **`wiblet runner <name> remove`** ends its token at once. What it said stays on record and stops counting, so a copy that needs it waits again.
- **Only Production can need a report,** says the command. The code asks whichever stage has the term.

[`reports.ts`](../../apps/server/src/releases/reports.ts) has both sides, and `release-reports.test.ts` tries them over HTTP. [The copy’s own screen](../../apps/admin/releases.md#on-a-stage) shows each, beside `findings`.

### Entries that exhibitions link to

An owner can make a collection, such as Artist, and link exhibitions to it. An artist is [an entry of its own](../persistence/README.md#a-sites-structure) with no page. To a copy it is a record like any other, **of which only the name counts.** No other field of an artist reaches a page, a copy or a review, whatever it holds.

| Situation | What a copy does |
| --- | --- |
| An exhibition links to an artist nobody has published | Stops, and names the artist: include them, or leave the link out |
| The artist is live, and the name was corrected in the draft | Keeps the live name, and lists the correction as left out |
| The correction is included | Every page that shows the name changes, and `pages` lists them all |
| The name changes after the approval | Goes out with the name that was approved |
| The name is empty | Stops, and says so |
| An earlier release comes back | Brings its own names. `included` lists each one that differs, even if nothing else does |

- **A copy holds exactly the entries its records link to,** in `linked`, each with its name. It is left out when there are none, so content from before keeps its digest. An artist who is no longer linked to goes, and needs their name again to come back.
- **[A collection that the site’s code draws](../../docs/architecture/01d-pages-for-any-collection.md) is in `entries` instead,** by its ID: `name`, the field that names an entry, and the entries, each with its name and the fields that the design asks for. They are there whether anything links to them or not. A field that only owners get, and a collection that only they can see, never are. Content without any has no such key, and keeps its digest.
- **Names have an author like other values.** Nobody approves one they wrote, and someone who can’t read the artist can’t open, approve or publish a copy that adds, changes or links to them. A name that is live already and isn’t part of the change stops nobody: every visitor has it.
- **An artist that came with the project** is pinned in `links` as before. A design asks `look` for either and can’t tell which it got.
- **An entry that is linked to and has pages too,** as when exhibitions link to each other, goes by the title the same copy has for it.
- **`kind`** on a listed value says what the site calls such an entry, as in **Artist: Iris Calloway**. It is the collection’s label now. No code here knows what an artist is.
- **An entry is compared once something links to it,** in a draft the person can read or in what is served. Others can’t go out, so they aren’t listed.

### Pages, menus and settings

[A site’s own pages, menus, details and design settings](../../docs/architecture/01b-site-parts.md) are entries too. A copy has them in `parts`, by the name each is stored under. It is left out when there are none, so content from before keeps its digest. Every field is a change like any other.

| Situation | What a copy does |
| --- | --- |
| A page goes without its title or template, or without an address that its draft has | Stops, and says what is missing |
| A menu goes to a page or an exhibition that wouldn’t be on the site | Stops, and names both. That covers every menu that is live, not only one in this copy |
| Two pages would have one address, also one that the template makes itself | Stops, and names both |
| A page’s template is newer than the page design of this copy | Stops. The newer design has to go with it, or the page stays behind |
| A page loses its address, or gets another | Asks first. `removes` has to name exactly the paths that go, as for [an earlier release](#going-back) |
| A colour, a menu or a detail changes | Every page that comes out different is in `pages` |

- **A page’s fields are those that its template shows,** the template in its draft first. A value in any other field stays in the draft and isn’t listed. A menu’s own name isn’t either: only people who edit it see it.
- **A page that is off the site, here and there,** isn’t listed. Neither is a menu that the project no longer has.
- **The refusal that asks about pages has them** in `removes`, as `[{path, label}]`, so a screen can name them and send the request again.
- **`names` has the pages that a menu goes to,** under the menu’s field. Someone who can’t see one of those names can’t open the copy.
- **To a design, every declared menu and setting is there,** empty if nobody has published it. So the first release can go out without them.
- **Going [from one stage to another](#from-one-stage-to-another), they go value by value** like a record’s fields. A menu is one value. A copy whose menu would go to a page that isn’t in it is refused, and so are two pages with one address.
- **An earlier release brings its own.** Only its page design can’t come back if a page now uses a template that it doesn’t have.
- **What another template hides is asked about only [between stages](#from-one-stage-to-another).** An ordinary copy and an earlier release have the template among their changes and the page in `pages`, with both sides to look at. Neither names the fields that stop showing, as neither does for another page design. `compare` lists the fields of the draft’s template, so words corrected on the stage aren’t listed once the draft has a template without them.

`test/release-site.test.ts` goes through all of it on an installation, also between two stages, and brings back a release from before a site had any. `test/release-stages-parts.test.ts` has three stages that each serve their own: a page and its menu brought to a Production that corrected others, a menu changed on both, a newer page design, a page taken off, words that a template hides, a whole copy, one approval for two stages and an earlier release.

### Who may do what

| Right in `releases.grants` | Lets someone |
| --- | --- |
| `prepare` | Make a copy from fields they can read |
| `approve` | Approve a copy, if they can see every value in it |
| `publish` | Make an approved copy live, if they can see every value in it |

- **Editing a draft or owning the site includes none of these.** An external agent has none, whatever rows name it.
- **A [job](../persistence/README.md#giving-people-a-job) gives them** at every destination of the site: an editor may `prepare`, a reviewer `approve` and `publish`, an owner all three. `give_acts` takes away only what the job doesn’t have, because a right that ends takes its approvals with it. `wiblet publishing` and `wiblet stages` give people with a job what it has where they set who does what, at that destination alone, and never end that. Everyone else’s rights are the commands’ to set. `wiblet allow` can make an exception for one person on one stage, which lasts until their job changes.
- **The rules** are the newest row in `releases.policies`. With `independent`, nobody approves a copy they worked on: whoever prepared it, everyone who changed that field’s draft since it last matched what was served, everyone who had a part in the draft each time it got exactly the value going out, counted from what is served and from what each earlier copy with that value started from, everyone in an earlier copy that sent that value out without the draft having it, and the person behind an agent. If a draft goes back to what is served and someone then types a colleague’s words into a new text, nothing can tell. When an earlier release comes back, that includes whoever worked on the values it brings. Without it, an owner of the site may approve their own work. In an installation, [an owner changes this under **Settings**](../../apps/server/README.md#who-has-access), which adds a row, waits for a switch under way and refuses `independent` while nobody else may approve.
- **An approval covers one copy, one starting release and one version of the rules.** It ends when any of them changes, or when the approver loses the right to approve or stops owning the site, and giving the right back doesn’t revive it. It doesn’t count while the approver can’t see every value. All of this is asked again just before the switch, and so is whether the publisher may publish and can see every value.
- **Taking a right away, or changing the rules, waits for a switch under way.** Later switches wait for it. One gap is left: if PostgreSQL drops a publish between its last check and the renaming that follows, that switch still finishes.
- **Someone who can’t see one value can’t open the copy at all.** There is no version with a part missing. The answer is `denied`, as for a copy that isn’t there. If a draft now points at something hidden from them, that field is out of their sight in older copies too, until they are given it.

**One person, one act.** `alone` in a comparison and in `destinations` says that this person has all three rights, owns the site, and the rules let them approve their own work. A screen may then offer it as one act. It is advice: the act is still a `freeze`, an `approve` and an `activate`, each recorded and each checked again here, and the last two name the digest of the copy that was made. No call does all three, so a request can’t skip one.

`waiting('test')` lists the copies built on what is served now that haven’t gone out, newest first, 50 at most. It leaves out any the person can’t open. `approved` says whether it has its approval, and `mayApprove` whether this person may give that.

### Several stages

A site can have up to three [stages](../../docs/architecture/08a-stages.md), each a destination of its own: `dev`, `test` and `production`. Each has its own folder, releases, rights, rules and approvals. The drafts are shared. [`stages.ts`](../../apps/server/src/releases/stages.ts) names them, and what each is set to when it is made.

| `releases.terms` | Says |
| --- | --- |
| `access` | `private`: only for people with a part there who can see all of it. `open`: anyone at the address |
| `search` | Whether search engines may list its pages |
| `after` | [A stage that has to serve the same pages first](#from-one-stage-to-another). Left out when there is none |
| `together` | `false` if [one approval can’t cover it and Test](#two-stages-one-approval). Left out when it can |
| `needs` | [Reports that must have passed](#reports-by-a-program-of-your-own), as the version that counts now by check. Left out when there are none |
| `fronts` | Other addresses that have to give the same release, as one of a cache in front of it. `check` asks each. Left out when there are none |

```ts
const people = releases(host, session, site, [test, dev, production]);   // the first is what a screen that knows one stage shows
await people.visit('test');                                              // an address that lets this person in once, or null
```

- **Terms share the version of the rules.** Changing either ends the approvals that haven’t gone out on that stage, and on no other. Another address does the same, and a copy made for the old one can’t go out.
- **On a private stage, someone without a part in it, or who can’t see one value it shows, is told nothing at all:** not that it exists, which release it has, its history, its copies or its pages. A value counts as seen if an open stage serves it as well, drawn with the same page design. Under another design an open stage can hold a value that none of its pages show.
- **`destinations` says of each stage whether it is `private`,** to those who have a part there, so that a screen can lead them through the link that lets them in. It says nothing of it for a test site from before stages.
- **That covers copies too.** Someone who could open a copy can’t while something newer is live that they may not see.
- **A stage whose folder can’t be read** takes nothing from the others: `served` and `destinations` give what they have. They fail only if nobody has anything to say.
- **A private stage has to be one.** Each switch asks its address first as a stranger, and stops if it gets a page, or if the program there was started for another address. No answer is fine, because then nobody else gets one either.
- **The table is what counts, and the folder follows.** Closing a stage changes the folder first and the table after. Opening one goes the other way, and reads the table again in a turn of its own, so two commands at once end as the table says. The server puts right a folder that disagrees when it starts, and so do `wiblet stages` and `wiblet stage`. The one it can’t is a test site from before whose first closing was cut short: it stays closed until `wiblet stages` is run again.
- **Taking a right away makes a new key,** also on an open stage, so every open visit and every copy that is shown there ends with it. Access that ends in another way, such as to one field of a draft, ends a visit within 15 minutes.
- **A stage is made whole or not at all:** its row, rules, terms and first empty release are one transaction.
- **A test site without terms** is one from before there were stages. It goes on as it was. Each program says which terms it heeds. Once a site has one that a program doesn’t name, that program can read, but can’t make or approve a copy: the trigger `heed_terms` refuses it, also after that older version has been started on the database. A newer server that ran on through that has to be started again.
- **`operation(id)`** names no stage, so every stage has to say that nothing of it can still come.

`release-stages.test.ts` has these, with three real folders and site programs.

### A copy, for a limited time

`preview` shows a whole copy in a window of its own, before anyone publishes it. It takes the right to open that copy here.

```ts
await people.preview({ candidateId: 'c-7' });             // { url, until }: a link that works once, within a minute. Null if they can’t
await people.preview({ candidateId: 'c-7', hours: 8 });   // 1 without a word, and 24 at most
await people.endPreview({ candidateId: 'c-7' });          // what this person opened of it, in every window
```

[`copies.ts`](copies.ts) keeps each in the folder of its stage. [One program](../../apps/site/README.md#a-copy-for-a-limited-time) shows them all, and asks these files on every request:

| It ends | Because |
| --- | --- |
| With its time | `copy.json` says until when |
| By hand | `copy.json` is gone |
| When something goes live on that stage | It names the generation it was opened on, and the pointer has another |
| When someone loses a right there, or who may look there changes | Its key is made from the stage’s, which is new then |

So no command has to remember it, and it ends the same with management and the database stopped. Publishing on another stage changes nothing here.

- **A visit lasts 15 minutes at most,** as on a private stage, and no longer than a right that ends by itself. `preview` opens the same one again, asks about the person’s rights each time, and doesn’t move its end. For a longer one, end it first.
- **Each person has their own.** Ending it leaves a colleague’s open. Taking a right away ends everyone’s on that stage, and whoever still may can open it again.
- **One browser shows one at a time.** A second one asks first, on a page under `/-/`, also if the visit to the first has run out. A yes counts only for the copy it was asked about.
- **Ended, unknown and never made give one `401`.**
- **`copy.json` is written last,** and nobody gets a link before the database has kept the row. So a server that stops half-way leaves files that nobody can open.
- **What is over is removed** when someone next opens a copy on that stage. An installation’s server looks too when it starts, and at most once a minute while someone uses its addresses about releases. It doesn’t wait for a stage that is busy.
- **`releases.previews` keeps who opened which copy and until when.** Its end can only be moved to sooner. One that a release or a lost right ended gets its time when it is removed, which is later than it really ended.
- **Not for** an external agent, a test site from before stages, which has no key, or a server without `copies`, the address of that program. [An installation](../../docs/setup.md#a-whole-copy-before-it-is-published) with Node has one. `pnpm local` and Docker don’t yet.

Making one writes all its pages in the stage’s turn, so a publish there waits meanwhile. With two exhibitions it took 40 ms, 49 at the 95th. By hand, with 300 pages of 15 KB it took 0.2 s, and with 3,000 2.2 s. `release-previews.test.ts` has these rules, each ending again with the old cookie, a used and an unused link, pages and pictures, and PostgreSQL stopped. It moves the clock instead of waiting. A stop half-way is a refused commit and a folder without its last file, not a killed server. No real browser was used.

### From one stage to another

`between` shows what would go, and `bring` makes the copy. It is approved and published like any other. Nothing is read from the drafts.

```ts
const b = await people.between({ from: 'test', to: 'production' });
await people.bring({ operationId, from: 'test', releaseId: b.from.releaseId, to: 'production', expectedGeneration: b.to.generation,
  choices: [{ recordId: 'tides', fieldId: 'opens', take: 'target' }], drops: [], removes: [], note: '' });
```

| In `between` | Holds |
| --- | --- |
| `base` | The nearest releases that both sides come from. Empty when they have nothing in common yet |
| `goes` | What only the source changed since |
| `kept` | What only the target changed since, as a live correction does, and in which release |
| `choose` | What both changed. `bring` refuses until `choices` says which |
| `design` | The same about the page design |
| `drops`, `removes` | Fields that aren’t empty and would stop showing, and pages that would go. The request has to name exactly those, a field once however many pages lose it |
| `wrong` | Why no copy can be made of this as it stands |

[`merge.ts`](../../apps/server/src/releases/merge.ts) decides, from the releases alone. It knows no people and no database.

- **A value is one field of one entry,** with what it links to. New bytes under a picture’s old ID are a change. Missing, `null` and empty are the same.
- **`fieldId: null`** is a whole entry that only one side has. Taking one away that the other side has edited needs a choice.
- **Any line can be turned round** in `choices`, also one that is kept. One that names nothing that differs is refused, because the person saw something else.
- **Names of entries that are only linked to come second,** once it is clear what links to them.
- **A copy where everything is the source’s is the source’s own bundle,** byte for byte. `brings.exact` says so.
- **Whether a field would stop showing is tried,** by drawing entries that have it with both designs, with the value and without, until three were found that show it now or fifty were tried. A loss only beyond those isn’t found.
- **A page’s template can hide a field too,** while the page design shows it on others. Every page of the site’s own is looked at for that, by what each stage’s own design says its templates show. So what was corrected here doesn’t disappear with a template from there unless someone agrees. It is asked about as well when the page goes and another one takes its address, because then no address is in `removes`. What the stage doesn’t show now can’t be lost there, so it is never named. The refusal names the field and the page.
- **A page and the design it needs can come from different sides.** If the source’s design has no such template as a page keeps here, the refusal says to keep the design or to give that page another template first. If the page comes without its design, it says to take that too.
- **A page that isn’t in the copy goes by the title one of the stages has for it,** as when its menu comes without it. Whoever can’t see that title gets `null`, as for any other value that differs.
- **`unseen` on a line** says that nobody will see the value here: the page design or the page’s template has no place for it, or the page has no address.
- **It takes `prepare` on the target, a part in the source, and seeing everything on both.** Everyone else gets `null` or `denied`. For someone who can’t see all that the stage serves now, or a value there that was left behind, a copy from there says only `brings: { elsewhere: true, drops }`: what stops showing here is for everyone who may approve it. A `base` on a third stage is `null` for someone with no part in that one.
- **Whoever worked on a value for one stage worked on it for the next.** An independent reviewer has to be someone else there too.
- **A draft that went on after the source got a value stays newer.** `heads` keeps how far it had got for each field that was brought.

`terms.after` names a stage that has to serve the very same bundle, checked, when a copy is approved and again just before it goes live. A combined result is a new bundle, so it goes there first. It is off unless [`wiblet stage production after-test`](../../docs/setup.md#three-stages) turns it on, because it holds up urgent corrections too.

`merge.test.ts` has the cases without a database. `release-bring*.test.ts` go through real stages, among them a site’s update that drops a field while Production still shows it.

### Two stages, one approval

If a copy for Test and one for Production have the very same pages, one person can approve both in one act.

```ts
const { candidate: c } = await people.candidate('c-7');                          // for Test; `c.together` is the one for Production, if there is one
await people.approve({ ...intentFor(c), also: intentFor(c.together) });          // both, or neither. Each has an operation ID of its own
```

- **The pages have to be byte for byte the same,** so whoever approves has seen both. Otherwise each is reviewed by itself.
- **`together` says what is different there:** the release it starts from, its note, how many values change, another page design, whether it goes back a release, and what would go or stop showing. It is left out unless this person could approve that copy now.
- **Each stage asks its own questions,** of its own rules and this person’s rights there. A no from one leaves both without an approval.
- **Publishing stays one act for each stage.** What happens to Test’s copy afterwards doesn’t touch Production’s approval. A change of Production’s rules or address, a newer release there, or the approver losing that right ends it.
- **Only Production with Test,** and not if `wiblet stage production apart` says so, or if Production comes [`after-test`](../../docs/setup.md#three-stages).
- **Once both are live they count as one release** when stages are compared. A value that went to both and was put back on Test since is then Test’s change, not Production’s.

`release-pairs.test.ts` has these.

### When an answer is lost

Ask `operation(id)`. Don’t send a new request. Whoever sent it may ask even after losing every right here. Sending the same publish again while the first is still switching, or once it has landed unrecorded, gets no answer either, never that nothing was done.

| It says | Meaning |
| --- | --- |
| `applied` | It happened, once. A newer release may have replaced it since |
| `not-applied` | It didn’t, and now it never can, even if the first request is still on its way |
| `unknown` | Someone still has the turn or the folder’s lock, or the folder can’t be read. Ask again later |

A server that dies after the switch leaves the database behind the folder. The next request of any kind adds what is missing from the folder’s own records. **Nothing is ever published again to find out.** If the folder is older than the database says, or can’t be read, `serving` is `null` and nothing can be approved or published until the folder is put right.

**Checking is separate from switching.** `check` reads every page and picture, and the pages that should be gone. A failed or interrupted check leaves the release live and says so. A result is dropped if something newer went live meanwhile.

**A switch is one thing, and visitors having it is another.** So `check` asks as a visitor would, and whatever stands in between may answer with what it kept. For each path it says `matched`, `earlier` with the release it came from, `different`, or `unreachable`. A page is `earlier` only if every byte is what that release had there. One that isn’t right yet is asked again for up to two seconds first, and at least once if it answered. Each address has its own time, 24 pages are asked for at once, and one where nobody answers isn’t asked for all of them. With `fronts`, each address has results of its own, and `after` counts them all.

`release-late.test.ts` has a front that lets go in time, one that doesn’t, one that lies about its release, one shared cache in front of all three stages, and every stage started afresh with the database stopped. It also serves three different sites at once, with another design, other words and other pictures on each, and compares every page and picture by itself and through that cache. Every address of a private stage gives one answer to a visit that is over, is for an earlier release or is signed with another key. `release-races.test.ts` uses real server processes: two that publish at the same moment, and one killed at each step while another stage is held at that step of its own publishing.

### Going back

`releases('test')` lists what was live, each with what its last check found. `restore` makes a copy from one of them, which needs approval like any other.

| `part` | Gives |
| --- | --- |
| `all` | That release exactly, from the stored pages |
| `design` | Today’s content drawn with that release’s page design. The content keeps its ID |

- **It is a new release with a new generation.** History isn’t rewound, and no draft changes.
- **If pages served now would go,** `removes` must name exactly those paths. The visitor then gets **Page not found**. There are no redirects yet.
- **A draft value from the withdrawn release** now counts as older than what is served. Sending it again needs `replaces`.

### Over HTTP

[`http.ts`](../../apps/server/src/releases/http.ts) maps `POST /api/release/<name>` to these calls: `destinations`, `compare`, `freeze`, `restore`, `between`, `bring`, `candidate`, `approve`, `activate`, `check`, `operation`, `history`, `waiting`, `served`, `still`, `page`, `preview`, `end-preview`, `served-page` and `visit`. The last two take a `destinationId`, which `served-page` may leave out. The body is JSON in the shape the call takes. **A `freeze` with Content-Length can have 5 MB for someone who may prepare a copy.** Everything else, including a chunked request, `bring` and `restore`, has the 200 kB of a save. Each top-level list can have 10,000 items. The whole request can have 200,000 JSON values, counting each object and list once as well as its contents. A refusal returns `413` with `error` set to `over-5mb` or `over-200kb` for the applicable byte limit, `too-many-values` for the total or `too-many-items` for a top-level list. After parsing, the server checks each list’s length against the remaining allowance before queuing its children. This avoids making another copy of a very wide list during validation. When PostgreSQL ended it, or it waited too long for its turn, the answer is `503` with `slow`. **Any other key is refused,** so a request can’t name a person, a site or a right. [The local server](../../apps/server/README.md#what-it-answers) signs the person in and decides who they are.

### Try it on this computer

After `pnpm install` and `pnpm local:fixture` from the [server guide](../../apps/server/README.md), with the Workbench stopped:

```sh
pnpm local:publishing team example   # once, in a copy with no work in it yet
pnpm local:site                      # leave it running, then open http://127.0.0.1:4321/exhibitions
pnpm local                           # in another terminal
```

| Argument | Sets up |
| --- | --- |
| `solo` (the default) | Jo prepares, approves and publishes alone, as owner of the site |
| `team` | Jo prepares. Kit, a second invented person, approves and publishes. Kit’s sign-in details go in `.wiblet-local/colleague-login.json` |
| `example` after either | Publishes **Tides** and **Banks** as `t-1` through the ordinary steps, then leaves a cover and a description in the draft that Ana, a third invented person, hasn’t finished |

If the `delivery` folder is lost later, the Workbench says it can’t read what the test site serves. Put the folder back.

Repeating it with the other argument switches between the two, which ends earlier approvals. Repeating it with the same one doesn’t. With `team`, repeat it after adding an exhibition, so that Kit can open it. Kit gets to read every entry there is then: the exhibitions with the fields added to them, and artists. What an owner keeps to the owners, a field or a whole collection, Kit doesn’t get, so a copy that has it needs another reviewer. `SITE_PORT` changes the site’s port, but only before the first run: the address is kept.

### In an installation

[`wiblet publishing`](../../docs/setup.md#publish-to-a-test-site) does the same for an imported site, while the server runs, and [`wiblet stages`](../../docs/setup.md#three-stages) makes the three. `test/release-stages-installed.test.ts` does it to an installation with a history and a template that was updated between releases. The server asks for a destination until there is one, with its own login, and only at the addresses about releases. In Docker the test site is another container, so `reach` says where the server finds it, and the check still names the address people use.

### Set it up and test it

`setUpPublishing` adds the tables after the draft setup. `addDestination` creates a destination that serves an empty site as `t-0`, `d-0` or `p-0`, with the terms it is given. Both can be repeated. The server’s login can add to the record and mark a check, but can’t change it, set rules, give rights or make a runner.

```sh
node --test --test-concurrency=1 apps/server/test/release*.test.ts
```

These use a real PostgreSQL, real files and the real test site, in a Compose project of their own. `release-world.ts` is a site whose fields are fixed in code. `linked-world.ts` is [Quarry Steps](../../projects/quarry-steps/README.md) as an import leaves it, whose owner can change its structure. `release-upgrade.test.ts` goes on with copies stored before a site had any. The [server guide](../../apps/server/README.md) says what to prepare. Servers are really killed at each step of a switch.

### The journey in a browser

```sh
WIBLET_PLAYWRIGHT=/path/to/a/folder/with/playwright node --test apps/server/browser/publish.check.ts
```

`pnpm test:journey` runs it too. Nothing in it is a stand-in: it uses the commands above, the real server, PostgreSQL and the test site as a program of its own.

1. Jo corrects **Opens**. The draft also has Ana’s unfinished cover and description. Jo reviews just the date and sends it.
2. Kit signs in elsewhere, finds the copy in the list, compares it and approves it. Visitors see no change. Jo changes the date again.
3. Kit publishes, and the server is killed after the switch, before it answers. Visitors have the approved date and nothing newer. Kit is told **Don’t know if it was published**. After a restart and a reload it says **Published and checked**, from one release.
4. The server and PostgreSQL stop, and the test site is started again by itself. It serves a page nobody had asked it for.
5. Jo brings `t-1` back, and Kit approves and publishes it. The page is byte for byte what it was, and Jo’s newer draft is still there.
6. On a phone, a new exhibition’s **Review changes** opens with the keyboard at its start. A field taken away while the review is open leaves the screen within seconds. Kit can’t prepare a copy, even at the right address.
7. With the rules for one person, Jo publishes a correction with two presses on a 390 pixel screen. The approval is recorded all the same.

It makes a copy of its own under `.wiblet-local/` and removes that, with its database, at the end. Set `WIBLET_SHOTS` to a folder to keep pictures.

[What G1B has shown and what it hasn’t](../../docs/evidence/g1b/README.md) lists each criterion, the timings and a session for someone new.

**Not built:** scheduling, redirects, open questions on a field, removing an exhibition by itself, pruning old releases and a backup that covers folder and database together. Access to a page’s design isn’t recorded, so a design’s author isn’t counted as a contributor.
