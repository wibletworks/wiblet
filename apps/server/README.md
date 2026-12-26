# Local server

Signs a person in, serves the Workbench and saves exhibition drafts to PostgreSQL. It is a private prototype for [G1](../../docs/roadmap.md) on one computer, with synthetic data. The libraries below are not adopted for production. This guide’s commands run an example with invented people and content. For an empty installation that you claim yourself, see [Set up Wiblet](../../docs/setup.md).

## Run it

You need Node 24, pnpm 12.30.1 and Docker Compose, with the PostgreSQL image named in [`compose.yaml`](compose.yaml) already loaded. From the repository root:

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm local:fixture   # once: an invented person and one empty exhibition
pnpm local           # then open http://127.0.0.1:4340/workbench/
```

The email address and password are in `.wiblet-local/fixture-login.json`. They were generated on this computer, only your account can read the file, Git ignores it, and they are never printed. It has a port of its own, so it can run beside [an installation](../../docs/setup.md), which has 4320. Until 24 December 2026 both had 4320. On a Mac with OrbStack, a container started second said it was healthy while the browser still reached the example. Set `PORT` to use another port.

`pnpm local:add-colleague` adds a second invented person, Kit, who can edit every exhibition there is now and create more. In a collection that the owner made, Kit gets what its two choices give someone who isn’t an owner. Their sign-in is in `.wiblet-local/colleague-login.json`, kept the same way. With no exhibition yet, it says there is none to edit. Run it again to include newer exhibitions. An installation has [the same command](../../docs/setup.md#try-it-with-two-people).

Stop with Ctrl+C. That also stops the database and keeps its contents, so a draft is still there next time. `pnpm local` never creates people or content. Repeating `pnpm local:fixture` changes nothing that exists: it does not restore access you removed.

A copy made before exhibitions could be created needs `pnpm local:allow-create` once. It lets the same synthetic person create them, and also gives that right back if you removed it.

A copy made before a site had an owner needs `pnpm local:make-owner` once. It makes the same person the owner of the example site, also if you removed that. A new copy's fixture already does.

A copy made before pictures and artists were checked needs `pnpm local:add-choices` once. It adds the example's pictures and artists under the IDs they already had, and lets the same person use them all, again if you removed that. Stop `pnpm local` first. If it says `a draft already holds a value in this field that links to nothing`, nothing changed: start the server, choose a listed cover and artist in each exhibition, and run it again. Until then, that copy answers `404` for choices and stores any cover or artist it is sent.

`.wiblet-local/state.json` holds the database passwords, the session secret and the name of this copy's Compose project. Losing it means losing access to that database volume, because a new copy starts with a new project. Stop the old one with `docker compose ls -a` and `docker compose -p <project> stop`.

| It says | Do this |
| --- | --- |
| `Command failed: docker compose …` | Docker is not running, the image is not loaded, or another program has the database port saved in `state.json`. Nothing pulls the image for you. |
| `That person already exists with another password` | `fixture-login.json` was lost or changed. Put it back. There is no reset. |
| `The database may still be running` | Stop it yourself, as above. |
| `listen EADDRINUSE …` | Another program has the port. Set `PORT`. |
| `This checkout has no connected Workbench yet` | `apps/admin/connected/main.tsx` is missing. The API still works. |

## What it answers

Everything is on one origin, `http://127.0.0.1:<port>`. `localhost` is refused.

| Request | Answer |
| --- | --- |
| `POST /api/auth/sign-in/email` with `{email, password}` | `200` and a cookie, `401` if either is wrong or that password was changed or taken away in the same moment, `429` after three tries in ten seconds from one address. Every browser on this computer shares one |
| `GET /api/auth/get-session` | `{session, user}`, or `null` when signed out |
| `POST /api/auth/sign-out` | `200` once the session is gone |
| `GET /api/exhibitions` | `{entries: [{id, title}]}`, the ones this person may open |
| `POST /api/exhibitions` with `{title, operationId}` | `201` and `{id, title}`, [also when repeated](#creating-one-once). `403` without the right to create, `409` if that operation ID made one with another title, `422` if the title or the ID is not allowed |
| `GET /api/exhibitions/<id>/draft` | The admin's `ReadResult` |
| `POST /api/exhibitions/<id>/draft` with a `SaveRequest` | The admin's `SaveResult` |
| `GET /api/exhibitions/<id>/choices/<field>` | `200` with `{status: "ok", choices}`, or `{status: "denied"}` if this person can't open that exhibition, or can't see that link field. `404` if the field has no list |
| `GET` and `POST /api/collections/<collection>/entries` | The same as `/api/exhibitions`, [for any collection](#collections-and-their-entries) |
| `POST /api/collections/<collection>/entries` with `values` | The same, with [the first values of other fields](#a-new-page) beside the title |
| `GET /api/collections/<collection>/changes` | [When each of them last changed](#when-each-entry-last-changed), as far as this person can see |
| `/api/entries/<id>/draft`, `…/choices/<field>`, `…/activity` | The same as under `/api/exhibitions/<id>`, for an entry of any collection |
| `GET /api/entries/<id>/uses` | `{status: "ok", uses: [{id, collection, field, title}]}`, what links to it, or `{status: "denied"}` |
| `GET` and `POST /api/schema` | [The collections and their fields](#collections-and-their-entries), and a change to them |
| `/api/pictures`, `/api/pictures/<id>` | [The site’s pictures](#pictures): list, add, read one, correct its words |
| `/api/documents`, `/api/documents/<id>`, `…/file`, `…/remove` | [The site’s documents](#documents): list, add, correct a name, open, take out |
| `GET /api/site` | [Everything this person may read](#the-whole-site-at-once), for drawing every page |
| `/api/agents`, `/api/agent/…` | [Letting an external agent in](#letting-an-external-agent-in) |
| `GET` and `POST /api/secrets` | [Keys for services](#keys-for-services), for an owner |
| `GET /api/exhibitions/<id>/activity` | [Who did what](#who-did-what), for an owner |
| `GET /api/sign-ins` | [Who signed in and out](#who-signed-in-and-out), for an owner |
| `POST /api/release/<name>` | [Reviewed publishing](../../internal/publishing/README.md#over-http), once [set up](../../internal/publishing/README.md#try-it-on-this-computer). `400` for any other shape, `413` for [more than one copy can have](../../internal/publishing/README.md#over-http). Until then `destinations` is `[]` and the rest are `404` |
| `POST /api/runner/<name>` | [What a runner may ask and say](../../internal/publishing/README.md#reports-by-a-program-of-your-own) about copies that wait for its check, with a token of its own. `401` without one |
| `GET /open/copy/<id>` | `303` to [a whole copy](../../internal/publishing/README.md#a-copy-for-a-limited-time) for an hour, by a link that works once. Otherwise as `/open/<stage>` |
| `GET /open/<stage>` | `303` to [a stage](../../docs/setup.md#three-stages), for whoever is signed in, takes part and can see all of it. A private one gets [a link that works once](../../internal/publishing/README.md#who-may-look). `303` to the Workbench when signed out, and `404` otherwise. A link on another site gets `403` |
| `GET` and `POST /api/draft` | The same as `…/draft` for the first exhibition, `tides` |

```json
{ "status": "ok", "draft": { "draftId": "tides", "revision": 0,
  "body": { "opens": null, "title": null, "closes": null, "artist": null, "cover": null, "summary": null }, "readOnly": [] } }
```

### Exhibitions

```json
{ "entries": [ { "id": "0b1f6a52-6c1e-4c53-9d0f-2f0c5a6f7e11", "title": "Low water" }, { "id": "tides", "title": "" } ] }
```

- **The ID is the exhibition.** The database chooses it for each new one, and it never changes. Titles can change and can repeat.
- **An empty title** means there is none yet, or this person may not see it. The reply does not say which.
- **An exhibition this person may not open** is not listed. Neither is a draft made another way whose name is not 1 to 100 letters, digits, `_` or `-`, because it has no address here. Reading or saving it is `denied`, exactly like one that does not exist.
- **A new exhibition** is at revision `1`: its title is the creator's first edit, and its other fields are `null`. Only its creator can open it.
- **A title** has 1 to 200 characters on one line, at least one of them visible. Spaces around it are removed.
- **A save must name the exhibition in its address.** Any other `draftId` is `denied`, even one this person may edit.

### Collections and their entries

An exhibition is an entry of the collection that the site's project brought. [An owner can make others](../../internal/persistence/README.md#changing-the-structure), such as Artist. `GET /api/schema` says which there are. One with `unused` is only there because a site always has one, [nobody can make an entry in it](../../docs/reference/project-files.md#schema), and the admin doesn't show it:

```json
{ "mayChange": false, "mark": "5b0c…", "collections": [
  { "id": "exhibition", "label": "Exhibition", "plural": "Exhibitions", "nameField": "title", "mayAdd": true, "fields": [
    { "id": "title", "label": "Title", "type": "text", "display": "title" },
    { "id": "artist-k3f9a", "label": "Artist", "type": "choice", "target": "artist" } ] },
  { "id": "artist", "label": "Artist", "plural": "Artists", "nameField": "name", "mayAdd": true, "fields": [
    { "id": "name", "label": "Name", "type": "text", "display": "title" } ] } ] }
```

- **Each person gets their own.** It has the fields they can read in some entry now, or would get in one they make. Nothing says that something was left out. `mark` changes when their answer does.
- **An owner also gets** each collection's `revision`, `seenBy`, `keptBy` and `owner`, each field's `owner` and `shared`, and the fields the page design is `ready` for. What an owner [put away](../../internal/persistence/README.md#putting-something-away) is only here for them: `away` beside `collections`, and in each collection for its fields.
- **A field can be here and not in one entry's draft.** The draft decides what they see there.

`POST /api/schema` with `{operationId, change}` makes one change. [`change_structure`](../../internal/persistence/README.md#changing-the-structure) has the changes and the answers. Every answer is `200`, as for a save, also for something that is no change at all, or lists nested thousands deep. After no answer or a `503`, repeat it exactly.

A collection someone can't see is an empty list, like one that doesn't exist. Creating there is `403`. An operation ID that made something in one collection is `409` `mismatch` in another.

`src/entries.ts` has all of this. `test/entries.test.ts` tries it over HTTP, on an imported site.

### The whole site at once

```json
{ "mark": "3451b5f8…",
  "entries": { "about": { "collection": "site_pages", "revision": 4, "body": { "page_title": "About", "page_path": "/about", "…": null } } },
  "names": { "cover": { "lamp": "Lamp" } },
  "mayChange": ["about"] }
```

- **`entries`** has the newest draft of every entry this person can open, of every collection. A field they can’t see is left out, as in a draft of its own, and so is one that the project no longer has.
- **`names`** has what a value is called, by field, for the pictures and the project’s own lists that these bodies use, with a picture’s [corrected name](#pictures). An entry’s name is in its own body.
- **`mayChange`** has the entries in which this person may save at least one field, so that a screen can offer it. It decides nothing: a draft says which of its fields are locked, and each save is checked.
- **`mark`** changes when anything else in the answer would. Send it back as `?mark=`, and the answer is only `{ "mark" }` if nothing did. That takes about 15 ms with 1,000 entries, and the whole answer half a second on the computer this was measured on, on 24/12/2026.
- **It is for a signed-in person.** An agent’s token gets `401` here. It has [addresses of its own](#what-an-agent-can-ask-for).

`src/site.ts` has it. The database decides about each entry and field, in the function that every other read asks.

### A new page

[A site’s own pages](../../docs/architecture/01b-site-parts.md) are the collection `site_pages`. One is made with its template and address at once:

```json
{ "title": "Find us", "operationId": "0d7e…", "values": { "page_template": "words", "page_path": "/find-us" } }
```

`values` can have any other field of the collection, for an entry of any kind. With the title they are its first edit. **If one of them isn’t accepted, nothing is made:** `422` with `address` when another page has that address, and with `values` for anything else. Repeating the request gives its first answer, also after the page has moved. With another value it is `409` `mismatch`.

#### Creating one, once

```json
{ "title": "Low water", "operationId": "8a1d6c0e-4f0b-4d6e-9a55-0c1f3a2b7d90" }
```

`operationId` is the sender’s own ID for this one creation, 1 to 200 characters. Choose a new one, such as a random UUID, for each exhibition you want. After no answer or a `503`, repeat the request exactly. Chromium also sends a `POST` again by itself when a reused connection drops.

- **The same person, operation ID and title** get the same `201`, with the first ID and title. Nothing more is created, however often and however late. The title is the one that was asked for, even if someone has changed it since: the answer says what the request did, as a repeated save gives its first revision. The list and the draft have the title now.
- **Another title** is `409` `mismatch`, and changes nothing. A missing ID, or one that can’t be stored, is `422` `operation`.
- **Two at once** take turns, so one creates it and both get it.
- **A repeat needs today’s rights,** like a repeated save: the right to create, and access to what the first try stored. Without them it is `403` `denied`, which doesn’t say whether the first try worked. Give them back, and the same request answers again.
- **An answer that refused it created nothing** and leaves the operation ID free, but only if it was the first try.
- **The exhibition, its title and the ID are stored in one transaction.** `create_once` in `src/activity.sql` keeps the ID in `create_requests`, which nothing removes. The title isn’t there, because it is the exhibition’s first edit. An exhibition from before setup added this has no ID.

### Choosing a cover and an artist

`GET /api/exhibitions/tides/choices/cover` lists what this person may use there now, and `/choices/artist` does the same:

```json
{ "status": "ok", "choices": [ { "value": "tide-lines", "label": "tide-lines.svg" } ] }
```

`GET /api/pictures/tide-lines` gives one picture, `{ "id", "label", "src" }`, with `src` as a `data:` URL. It is `404` for one they may not use and for none. The bytes of an ID never change, so ask once.

- **Each choice** has the shape of that field's `options` in the admin, so the list can replace them. `[]` means they may use nothing. The order is by label. A picture’s bytes aren’t in the list, because a site can have hundreds.
- **Save a cover in the draft** as `"cover": { "asset": "tide-lines", "alt": "Two dark lines above a blue sea." }`, or `null` for none. `asset` is the `value`. Each exhibition has its own description, even of the same picture. It has its own framing too, if you add `"crop": { "x": 30, "y": 0, "zoom": 150 }`. All three are whole numbers: `x` and `y` from 0 to 100, `zoom` from 100 to 400. Without `crop`, the page shows the whole picture its own way.
- **Save an artist** as the `value` alone: `"artist": "alex-lee"`. Exhibitions can share one. Editing an exhibition gives no way to change an artist's name.
- **A picture or artist they may not use** makes the whole save `{ "status": "invalid", "issues": { "cover": "This isn’t available to you. Choose another." } }`, whether it is hidden, on another site or not there at all. Any other shape, such as an extra `src` or a crop with no `zoom`, is `invalid` without `issues`.
- **If access to the current one ends,** the read leaves that field out, as for any [withheld field](../../internal/persistence/README.md#linking-an-image-or-a-record). Don't send it, and don't show it as empty. Other fields still save.
- **One refused choice stops the whole save,** including text sent with it. Offer only what this list holds.
- **The list can be out of date** as soon as it arrives. If a choice is given back, the Workbench shows it once the person returns to the window or opens the exhibition again. After a refused save, read the draft and the choices again.

Draft and choice results are always `200`, including `denied`. See [what each means](../../internal/persistence/README.md#reading-and-saving-for-a-signed-in-actor). Other statuses are about the request:

| Status | Meaning | The client should |
| --- | --- | --- |
| `401` `signed-out` | The session ended or never existed | Clear the screen and ask for sign-in |
| `400`, `413`, `415`, `404` | A malformed or oversized sign-in, a body not sent as JSON, or an unknown path | Nothing. The Workbench never sends these, but for a copy of a release that is too large. It says so |
| `403` | Wrong host name or another site's page, except `denied` when creating | Nothing. This is not a person's request. |
| `503` `unavailable` | **Unknown outcome.** The database did not answer, or not in time. `slow` says that it was too late | Keep unsent work and repeat the same save |

An outage is never a `401`, because that would clear someone's work. A save that is not JSON, or is over 200 kB, is `invalid`: repeating it could never succeed. The server reads such a body to its end, for under a minute, and keeps none of the excess, so that this answer arrives instead of a broken connection.

### Pictures

| Request | Answer |
| --- | --- |
| `GET /api/pictures` | `{mayAdd, pictures}`, every picture this person may use, without the files |
| `GET /api/pictures/<id>` | `{id, label, src}`, with `src` a `data:` URL. `404` for one they may not use, hidden or absent |
| `POST /api/pictures?name=<name>&operationId=<id>` with the file as the body | `201` and `{id, label}`, also when repeated. `403` `denied`, `409` `mismatch`, or `413` or `422` with a reason |
| `POST /api/pictures/<id>` with `{base, label, credit, alt}` | `{status: "saved", revision}`, `stale`, `denied`, or `invalid` with `issues`. Always `200`, like a save |

```json
{ "mayAdd": true, "pictures": [ { "id": "7c0e…", "label": "Harbour", "revision": 1, "credit": "Iris Calloway", "alt": "Two boats at low tide.",
  "type": "image/webp", "width": 2400, "height": 1600, "bytes": 412380, "at": "2026-12-24T10:15:00Z", "by": "Jo Example",
  "uses": [ { "id": "tides", "collection": "exhibition", "field": "cover", "title": "Low water" } ] } ] }
```

- **[Storage decides](../../internal/persistence/README.md#adding-pictures-and-correcting-their-words)** who may add, who gets a new picture and what each person sees. Owners and people who may create can add and correct. An agent can do neither, and no address here takes its token.
- **`uses` is where drafts use it now,** as far as this person can read. Nothing says that there are others. An empty `title` is one that isn’t set or that they may not see.
- **`width`, `height`, `bytes`, `at` and `by` are left out** for a picture that came with the site’s project or from a file.
- **The file is checked by its own bytes,** never by its name or `Content-Type`. It has to be a whole PNG, JPEG or WebP of at most 1,000,000 bytes and 50 million pixels, or [an SVG](#an-svg). A refusal has `error` and, for a person, `message`: `kind`, `svg-…` with one of the reasons below, `damaged`, `pixels`, `too-large` or `name`. `operation` has no words, because no person can cause it.
- **One picture comes as JSON** and never as a file. An SVG that a site’s project brought isn’t checked, because its operator trusts that code already, and one opened as a page here could run its program as whoever is signed in.
- **`operationId`** is the sender’s own ID for this one picture, as [for an exhibition](#creating-one-once). The same person, ID, name and file get the same picture. After no answer or a `503`, repeat the request exactly.
- **The file is kept as it came,** but for an SVG. The Workbench makes a new, smaller file first, and that leaves out the camera’s details, such as the place. Another program has to take those out itself, because a published picture has the same bytes.
- **`base`** is the `revision` that the words were read at. `stale` means someone corrected them since, and nothing changed. A corrected name shows in every list. A copy or release that has the picture keeps the old one.

`src/pictures.ts` has all of this but one picture’s bytes, which `picture` in the [gateway](../../internal/persistence/README.md#reading-and-saving-for-a-signed-in-actor) gives. `test/pictures.test.ts` tries it over HTTP.

#### Documents

| Request | Answer |
| --- | --- |
| `GET /api/documents` | `{mayAdd, limits: {each, all}, documents}`, as [storage gives them](../../internal/persistence/README.md#documents) |
| `POST /api/documents?name=<name>&operationId=<id>` with the file as the body | `201` and `{id, label, type, bytes}`, also when repeated. `403`, `409`, or `413`, `422`, `503` or `507` with `error` and a `message` for a person |
| `POST /api/documents/<id>` with `{base, label}` | `saved`, `stale`, `denied` or `invalid`, as for a picture |
| `GET /api/documents/<id>/file` | The file. A PDF opens in the browser and the others are downloaded, under a policy that lets it load nothing. `404` for one they may not use |
| `POST /api/documents/<id>/remove` with `{}` | `removed`, `denied`, or `used` with `uses` and `more` |

- **It never waits in memory.** [`src/document-library.ts`](src/document-library.ts) writes it into [the folder](../../internal/files/README.md) as it comes, stops at the limit, and only then looks at what it is. What it refuses is taken away again at once, unless a document has the very same bytes. In the single server process each hash waits its turn from just before the final rename through registration or cleanup. The daily sweep takes the same turn before removal. Every request has 15 seconds to arrive, and a file that was let in has the time that 50 kB a second takes.
- **[`src/documents.ts`](src/documents.ts) goes by the bytes:** a PDF from its first line to its end, and the parts inside a Word, Excel, PowerPoint or LibreOffice file. It checks the archive list and local headers for encryption and expects a nonempty main part. For OpenDocument that is content.xml. For Word, Excel and PowerPoint the flat Types manifest must name the matching main part in an Override. The reader unpacks only size-limited metadata. Comments, nested XML and unusual manifest syntax are refused. Export a PDF if needed. Macros, locked parts, older formats and any other archive are refused. A PDF with a password isn’t noticed. It doesn’t look for harm inside a real document.
- **Files that nothing needs** are looked for at the start and once a day. `unneeded.json` in the folder says since when, and they go after a week. The database in use can be an earlier copy that was put back by mistake, and then everything added since looks unneeded.
- **[`src/media.ts`](src/media.ts) opens the folder,** which names its installation. One that is lost, or another’s, stops documents and nothing else. [How to put it back](../../docs/setup.md#documents).

`test/documents.test.ts`, `test/document-library.test.ts` and `test/media.test.ts` try these. `browser/documents.check.ts` adds, names, opens and removes some in Chromium.

**On a page** a document is a link with the kind `_file`, so the drafts, copies and stages treat it as they do a picture. `pin` in [`src/releases/gateway.ts`](src/releases/gateway.ts) keeps its name, ending, size and SHA-256 in the copy, and refuses one whose file can’t be read, with its name. The file itself goes to the delivery folder before the switch, outside any transaction, because that can take minutes. `releases.large_files` says which releases need which, so the daily look leaves those alone. `test/page-documents.test.ts` follows one from Media to a visitor, out of the library, back with an earlier release and across to Production. `browser/media-fields.check.ts` does it in Chromium with a film beside it.

#### An SVG

An SVG can hold scripts, ask for files elsewhere and draw one part a billion times. `drawing` in [`src/svg.ts`](src/svg.ts) reads the file strictly and **writes a new one** from what is on its own short lists of parts, attributes and style functions. So what it didn’t understand can’t get through, whatever a browser would make of it. It needs no package: a cleaner made for web pages would need a whole browser’s document on the server.

- **Left out without a word,** because nobody sees it: comments, notes to programs, metadata, and what drawing programs keep under names of their own. So is a part that needs one program’s own extension. A link stays, and leads nowhere.
- **Refused, with a reason,** because taking it out would change the drawing or hide what someone meant: `code`, `page` (a piece of a web page), `moves`, `outside`, `font`, `style`, `inner` (a damaged or strange picture inside), `unknown`, `heavy`, `size`, `encoding`, `damaged`. `SVG_REASONS` has the words for a person.
- **A style** may name only parts of the same drawing. What is checked is what is kept, without comments. A backslash is refused, because it can hide a word. So is a rule inside another rule, a `url()` under a name of its own (`--shade: url(#a)`), such a name used for anything but a colour, an opacity, a line’s width or letters, and a rule about anything but names: elements, classes and ids work, `:hover` and `[x]` don’t, and neither do more than twelve names in one rule. Otherwise nobody could count what the rule draws.
- **A picture inside it** goes through the same `inspect` as one that is added by itself, and is named for what it really is. The drawing may contain at most 50 million decoded raster pixels in all. Each reference counts again, even if a browser might share the decoded image.
- **`heavy`** counts how much a browser would draw, up to two million. A part counts as one, and as more with a long path. What is named counts again each time it is named: a pattern for every part inside the one it fills, an arrowhead for every point of its line. A pattern or an arrowhead also takes over the colours of what it is written inside. What is said of a part beyond 200 letters counts too, by itself or by all the style rules that match it, and so does each rule. An effect in a `filter` counts as twenty, and a filter’s step as often as others take its result. A long list of dashes or fonts counts for everything, because it is handed down. Each input counts as the costliest earlier step, even if a browser skips a child or reads a name differently. A drop shadow uses its input twice. A filter or step may specify width and height up to 16,384 units or px, or 1,000%. Turbulence may use up to eight octaves. These limits apply before scaling. A CSS list may have one local filter or up to 15 drop shadows. Combining them or chaining local filters multiplies their work, so export those effects as a PNG. It is an upper limit, so a part that has a colour of its own is counted too, and an unusual but harmless file can be refused. The word `inherit` together with a path or a very long list in a style is `style`. A file has at most 100,000 parts, nested 200 deep, with 500,000 attributes and 50,000 style rules. An abbreviation in the file can’t stand for another one, and all of them together write out 4 MB at most. Reading the file must not take long either: `test/svg.test.ts` times the worst ones that were found.
- **Up to 4 MB may be sent,** because a program can leave far more than the drawing. What is kept is 1,000,000 bytes at most.
- **It always has a `viewBox`, a width and a height,** so that a page can show it at any size. `width` and `height` in the list are whole numbers, made smaller together if they are more than 50 million pixels.
- **`words: true`** beside a new one’s `id` says that it has text, which a browser draws in the visitor’s own fonts.

This is the first of two walls. Wiblet shows an SVG only as a picture, where a browser runs nothing in it, and [the public site](../site/README.md) sends it with a policy under which it runs and fetches nothing at its own address either. `test/svg.test.ts` has the hostile files, and `browser/pictures.check.ts` opens one that wasn’t checked under that policy. **What it doesn’t do:** it can’t tell whether one step of a filter is slow to draw, or how many dashes a line gets, or whether the drawing is what its name says.

### Claiming an installation and seeing what is in it

Only an installation answers these. The local example has no such address.

| Request | Answer |
| --- | --- |
| `GET /api/setup` | `{claimed: true, installation}`, or `{claimed: false, command, installation}` with what the operator types to get a code. `installation` is the first eight characters of its ID, for [telling two apart](../../docs/setup.md#if-another-page-answers). Nothing is allowed because of it. Anyone here may ask |
| `POST /api/claim` with `{code, name, email, password}` | `201` with `{status: "claimed"}`. Then sign in as usual |
| `GET /api/installation` | `{owner, site, collections, plugins, tool}` for someone signed in. `site` is `null` or `{id, name, digest}`, with `draws` when [its code asks for collections made in the admin](../../docs/architecture/01d-pages-for-any-collection.md), `tool` is what the operator types before a command, and `contained` is there, and `true`, when it runs in Docker. The site’s fields are at [`/api/schema`](#collections-and-their-entries), for each person their own. `collections`, with how many `entries` each has, and `plugins` are left out for anyone but an owner |
| `GET` and `POST /api/source` | For an owner in a browser: [where the site comes from](../../docs/architecture/22a-first-launch.md). Every answer is the whole state, as [`contract.ts`](../admin/connected/first-launch/contract.ts) has it, with all that can be asked. `403` for anyone else. Some asks need the password again, and the state says so |

Until there is a site, every other request that needs one is `404` `no-site`. `installation.plugins` is what an installer would fill. Nothing in Wiblet writes to it yet.

`409` `closed` means it has an owner, for good. `403` `code` covers a code that is wrong, old, replaced, spent or tried five times, and doesn’t say which. `422` names the detail to correct: `name`, `email` or `password`. It costs no try. `503` is an unknown outcome: ask `GET /api/setup`.

- **`src/installation.sql` owns the rules,** as functions the server’s account login may call. That login can’t read the code’s hash, make a code or name an owner without one.
- **One transaction** checks the code, makes the person through Better Auth, names the owner and spends the code. `within` in `src/identity.ts` gives Better Auth that one connection and turns its own `BEGIN` and `COMMIT` into a savepoint. A second claim waits for the first, then gets `closed`.
- **`GET /workbench/site/<digest>.js`** is the imported site’s template, as plain text for the Workbench, so that no browser runs it from here. It needs a session, and any other digest is `404`. Code in React gets [both licences](src/site-notice.ts) at its end.
- **`GET /workbench/site-code`** is the page of [the frame that the template runs behind](../admin/README.md#where-the-sites-code-runs). It is the same for everyone and has nothing of the site in it. Its policy gives it an origin of its own, also for someone who opens the address, and lets it load and send nothing.
- **`establish` in `src/installation.ts`** compares the ID in the private file with the one in the database before it changes anything.

**Where its source is** goes into the Workbench’s page itself, as `<meta name="wiblet-source" content="<address>" data-is="given, version or unknown" data-version="<short commit>">`, for anyone who opens it, so [each screen has the link at once](../admin/README.md#the-source-link) and nothing moves. `src/source.ts` decides it once, at the start:

- **`WIBLET_SOURCE`, if it is set,** is `given`. It becomes a link in everyone’s admin, so only an `http` or `https` address will do, with no sign-in, space or invisible character in it. Anything else stops the start, and the message leaves out what was typed. It is escaped in the page as well.
- **Otherwise it is this repository.** `version` needs all of these: the folder is the top of a Git checkout, nothing in it is changed or new, whatever Git’s own settings leave out, and the commit is on the main branch of a remote that is this repository, for fetching and for pushing, going by the last fetch. A remote that pushes to a fork doesn’t count, because pushing makes the fork’s commits look like this repository’s. Only what a `.gitignore` names isn’t looked at, such as `node_modules` and a site of someone’s own in `projects/`. If any is missing, or Git is, it is `unknown` and leads to the front page. Never claim a match that wasn’t seen: the licence asks a changed copy for its own source, and someone who follows the link has no way to tell.

[What a host does with it](../../docs/setup.md#if-you-change-wiblet), and [why](../../docs/architecture/33-licensing.md#the-source-link).

`serve` listens on loopback. `listen` and `publicPort` are for a container, whose port is published under another address. It still answers only to `http://127.0.0.1:<public port>`.

### Who has access

Only an installation answers these. An owner uses them under [**People**](../../docs/user-guide.md#people) and [**Settings**](../../docs/user-guide.md#settings) in the Workbench. For an owner who takes part in no stage, the tour asks `GET /api/settings` too, to know whether publishing is on. The local example has no such address.

| Request | Answer |
| --- | --- |
| `GET /api/people` | `{status: "ok", people, invitations}` for an owner, otherwise `{status: "denied"}` |
| `GET /api/people/events` | `{status: "ok", more, events}`, what was done about people, newest first, in fifties. `?before=<the last id>` gives those before it. `denied` for anyone else |
| `GET /api/settings` | `{status: "ok", destinations}` for an owner, otherwise `{status: "denied"}`. A private stage is there only for an owner with a part in it. Each destination has `id`, `label`, `url`, `private`, the `version` of its rules, `independent`, and `others`, the names of those who may approve beside the asker |
| `POST /api/people` with `{operationId, change}` | One change. Always `200`, as for a save |
| `POST /api/join/read` with `{code}` | What a link is for: `{kind, name, email, jobs, by, site, endsAt}`. `kind` is `invitation`, or `link` for a new way in. `403` `code` for any that doesn’t work. No session needed. With [strict sign-in](#joining-with-an-authenticator) there is `authenticator` too |
| `POST /api/join` with `{code, password}` | `201` with `{status: "joined"}`. Then sign in as usual. `403` `code`, or `422` `password`, which doesn’t spend it. With strict sign-in it needs [more](#joining-with-an-authenticator) |

```json
{ "operationId": "…", "change": { "do": "invite", "name": "Bo Example", "email": "bo@example.test", "jobs": ["editor", "reviewer"] } }
{ "status": "saved", "link": { "code": "…", "endsAt": "2026-12-31T10:15:00Z" } }
```

| `do` | With | Does |
| --- | --- | --- |
| `invite` | `name`, `email`, `jobs` | Makes a link that works once, for 7 days |
| `take-back` | `invitation`, its ID | Ends an open one |
| `change` | `person`, `jobs`, and `was`, the jobs the asker saw | Gives exactly what [those jobs open](../../internal/persistence/README.md#giving-people-a-job), and at each destination what they may do there |
| `remove` | `person` | Ends all of it, with their sessions, their password, the agents they let in, the invitations they made and any that waits for their address |
| `link` | `person` | Makes a new way in, for someone who lost their password. An earlier one stops |
| `approval` | `destination`, `version`, the rules the asker saw, and `independent` | Says whether [nobody may approve what they worked on](../../internal/publishing/README.md#who-may-do-what). Approvals that wait end. `true` is `invalid` while nobody else may approve. `false` lets every owner approve and publish |

| `status` | Means |
| --- | --- |
| `saved` | Done, or done already by this same request |
| `repeated` | This request made a link already. It can’t be shown again, so take it back and make another |
| `stale` | It isn’t as the asker saw it. Read again |
| `denied` | They aren’t an owner. With `why`: `self` for one’s own access, `first` for whoever claimed the installation. Neither can be changed here |
| `invalid`, sometimes with `issues` | Correct the part named there |
| `mismatch` | The operation ID was used for something else |

- **`people` has everyone who can do anything on the site,** with `jobs`, `lastSignIn`, `agents` and `acts`, what they may do about releases. Someone who got their access from [a command](#run-it), or before this existed, has no `jobs`. `has` then counts what they can open. They get nothing new by themselves until an owner gives them a job.
- **A link is `<address>/workbench/#/join/<code>`,** which the Workbench makes. What follows `#` is never sent to a server. The code has 256 random bits, is in that one answer and in the body of the two `join` requests, and is stored as its SHA-256.
- **A link stops** when it is used, taken back or 7 days old, and when whoever made it no longer owns the site. Two people who use one at once make one account.
- **The account, its access and the spent link are stored together** or not at all. Someone who had access before is the same person again, with their name on what they wrote.
- **After no answer or a `503`,** repeat a change exactly. For a link, look in the list first.
- **Every change is on record,** with who, what, when and about whom. Every refusal is in `refused_saves`, as for the [structure](../../internal/persistence/README.md#changing-the-structure). Neither has a code or a password.
- **Someone let in with a password that is changed or taken away in the same moment isn’t in.** Signing in looks again, in the same turn as those changes, and gives no cookie.
- **The rule about approving guards against mistakes, not against an owner.** An owner can change it, and can make a new way in for whoever approves. Both are on record.
- **`src/people.sql` decides** all of it, and says in which order it locks things. In short: one change about people at a time, then the other person’s sessions, so that what they have under way ends first and what they send next is refused.
- **On a site with 1,000 more entries** a change took between 0.2 and 0.5 seconds on Linux.

#### Joining with an authenticator

Only where strict sign-in is already on. Nothing here turns it on, and without it neither request changes.

| `authenticator` in `POST /api/join/read` | Then `POST /api/join` also takes |
| --- | --- |
| `{key, setup}`, for someone without one | That `setup`, and the first code of that key as `authenticator`, a string of six digits |
| `"yours"`, for someone who has one | Its current code as `authenticator` |

`422` `authenticator` means that the code or the `setup` wasn’t accepted. `429` `wait` comes after five wrong codes for one person in five minutes, over all their links. Neither spends the link or stores anything.

- **Each reading makes another key,** and nothing is stored until its first code comes. So an owner who opened the link first has never seen the key that ends up in use. `setup` is the key, sealed to that link with the installation’s secret. A key that the server didn’t make isn’t taken.
- **The account, password, authenticator, jobs and spent link are one transaction.** The code that sets it up counts as used, so the first sign-in needs the next one.
- **No link replaces an authenticator.** Someone who was taken out and invited again keeps theirs. If its record is incomplete, the link refuses. [Only its own person and the operator together replace a lost one](#replacing-a-lost-authenticator).
- **A link is still a way in for whoever holds it** when the person has no authenticator, as it is for a password. Give it only to them.

`test/strict-join.test.ts` tries it on PostgreSQL, and `browser/strict-sign-in.check.ts` in Chromium. To check that a used code is refused, send the same six digits again. `codeFor` may wait for the next step and give a new code, which is rightly accepted.

#### Replacing a lost authenticator

[`src/authenticator-recovery.ts`](src/authenticator-recovery.ts) and its SQL, which every start applies. Without [strict sign-in](src/mcp/installed-issuer.md) the requests answer `404` `off` and the command finds nobody. This doesn’t turn that on.

This is emergency custody of the whole installation, not something the app offers. Whoever runs the installation checks, outside Wiblet, who is asking, and gives them a code from its terminal. The code alone isn’t enough: it also takes that person’s own password.

1. The operator runs [`wiblet recover-authenticator <email>`](../../docs/reference/commands.md#wiblet-recover-authenticator-email). It needs a terminal with someone at it, says who it is for, and asks them to type the address again. It prints a code of 24 characters once.
2. `POST /api/recover/read` with `{email, password, code}` gives `{key, setup}` for a new authenticator. Each reading makes another, and stores nothing.
3. `POST /api/recover` with the same, that `setup`, and the first code of the key as `authenticator`, replaces the old one: `201` with `{status: "recovered"}`. It signs nobody in.

- **Only the administrator’s database login can begin.** The two logins that the server uses are denied by PostgreSQL. So no owner, agent or request can begin or approve one, and MCP has no tool for it, because whoever begins one can get past someone’s authenticator.
- **A code** has 120 random bits. Only its SHA-256 is stored. It ends when it is used, after 15 minutes, after five wrong tries by someone who has it, or when another is made for that person. It counts for this installation, that person and the authenticator they had then.
- **A wrong code costs nobody anything.** It is looked up by its hash, before any password is checked, so guesses don’t lock anyone out, take no turn, and don’t show who has an account. Every refusal is `403` `refused`. Only someone with the right code and password can hear `422` `authenticator`, for a wrong first code.
- **`429` `wait`** comes after ten requests from one address in ten seconds, both paths together, before the body is read. It counts addresses and never people. In Docker, or behind a proxy, everyone can share one address.
- **The new authenticator, the spent code, and the end of the person’s sessions, links and [owner’s keys](../../internal/persistence/members.sql) are one transaction.** If it stops halfway, the old one still works and the code can be used again. The password is stored anew, so that a sign-in under way with the old authenticator ends too.
- **Someone who lost their password too stays out.** So does whoever lost access. There is no other way in for an owner.
- `installation.authenticator_recoveries` keeps each one for good: whose, when, wrong tries and how it ended. The list of what was done to access has `recovery-made`, by `operator`, and `recovered`. Neither has a code or a key. PostgreSQL doesn’t know which person was at the terminal, so write that down yourself.

`test/authenticator-recovery.test.ts` tries each of these on PostgreSQL, with nine wrong tries at once, two finishing at once, failures halfway, and a sign-in under way. `browser/strict-sign-in.check.ts` goes through the pages in Chromium, also with a lost answer.

`test/people.test.ts` checks these for an owner, a colleague, an agent and nobody, with changes, saves and new entries at the same moment, and starts from an installation that has none of these tables.

### Keys for services

What a plugin needs a secret for, and what there is of it on each stage. **No plugin is built, so nothing needs one:** the address answers `404` to whoever is signed in, and `GET /api/installation` has no `secrets: true`. The owner sees Keys if a stage needs a key, has stored or pending keys, or its requirements cannot be read. What a stage needs comes from `needs` in [`src/bridge.ts`](src/bridge.ts), which only tests give. [What the Bridge does with a value](../bridge/README.md#secrets) is told there.

| Request | Answer |
| --- | --- |
| `GET /api/secrets` | `{status: "ok", installation, stages, needs, uses, kept, record}` for an owner, otherwise `{status: "denied"}`. It is `Seen` in [`need.ts`](../../internal/bridge/need.ts). Never a value |
| `POST /api/secrets` with `{operationId, change}` | One change. Always `200`, as for a save |

| `change` | Does |
| --- | --- |
| `{do: "put", plugin, name, stages, reuse}` | Exactly one stage and its `{sealed, to, epoch, digest}`. The owner declares `reuse: true` only when deliberately re-entering a Production service key for a non-Production destination. Signing and verification keys cannot use this override. All other entries require `reuse: false` |
| `{do: "use", plugin, stage, uses}` | Whose key a connection uses: `separate` or `off`. Without a choice it is `separate`, and `off` on Production |
| `{do: "allow", plugin, name, stage: {id, digest}}` | Says yes to what it is for now. Only for one that the server supplies |
| `{do: "try", plugin, name, stage: {id, digest}}` | Has the service asked again. The answer has `state`: `works`, `refused` or `untried` |
| `{do: "remove", plugin, name, stages}` | Remove this key from exactly one named stage |

The answers are those of [`/api/people`](#who-has-access), and:

| | |
| --- | --- |
| `away` | A stage that had to answer doesn’t run. Nothing was changed |
| `unknown` | It took too long or broke. It may have been done, and the same operation ID again says how it went |

- **The server never has a value that it could read.** Anything that isn’t exactly a change with a sealed value in it is `invalid`, and is neither stored nor printed.
- **`src/secrets.sql` decides who may:** an owner of the site, and never an agent. An agent’s token opens no address but [its own](#letting-an-external-agent-in), and none of those says that there are secrets. An owner sees all stages here, also a private one that they have no part in, so an owner can manage each destination.
- **Each stage supplies its own list of needs.** After two seconds without an answer, or if the read fails, that list is unknown. The screen can still show other stages. A write checks ownership first and reads only the selected stage’s requirements. After a denied or stale request, the HTTP handler checks whether this installation has a Keys screen to preserve the empty installation’s 404 response. A concurrent connection choice can require a retry only for the same plugin and stage. It cannot use an unknown list as an empty one. A stage with unreadable requirements has `trouble: "needs"`. Its stored and pending keys appear under `kept` with their last known names, or their identifiers if the names are missing. An owner can still remove a known key with the exact stage, plugin and name. When that paired stage responds, the admin can deliver removals even while requirements remain unreadable. It publishes no policy and sends no values in that case.
- **Saved means accepted by the admin.** Read the stage again for delivery, acceptance by a service or a refusal. The policy is refreshed after reading each waiting change, including the first. A key entered for another address can arrive after an earlier policy was read. After each policy refresh, a single database read checks the pending action, its turn and the owner’s current right to send a value. A revocation or superseding action committed before that read prevents delivery. After that read the request is in flight and cannot be recalled. The stage checks the current policy and connection together before use.
- **Everything for a stage goes through `bridges.waiting`** and stays there until that stage has said that it did it. So one that is away gets it when it is back. The copy is sealed, and this server can’t open it. If the stage never can either, because it lost its key or was paired again, the copy is deleted and the row says why. The same if whoever typed it doesn’t own the site any more, and after `wiblet bridge go-on`.
- **Removals go first, and one that goes wrong keeps no other.** It is tried again with every round, behind the others, and `waiting.why` has a word for it. Between two of them it is said again what is open, or a slow service could let that run out.
- **`turn` counts the changes of a stage.** The stage takes none twice and none that is older than the last one it has.
- **Every change has one destination.** The owner’s reuse choice goes in `bridges.secret_acts.reuse`. It never triggers a comparison or a second delivery. Setup turns former group connections off and clears unscoped queued payloads, including old group removals. Delivery repeats the scope check after a restore. The server treats any remaining group setting as off. Every removal carries the single-stage scope to the paired Bridge. A cancelled action has `why: legacy`. Owners must review and re-enter or remove keys individually. **What was done** shows when the owner accepted this risk and for which stage. This entry does not identify the key or confirm delivery.
- **`kept`** is what a stage still has although nothing there needs it. It can be removed. A successful removal clears its label in the same statement that consumes that exact waiting removal. Earlier lists can reconcile labels only while the stage counter is unchanged and the key has no pending change.
- **What is on goes with [the policy](../bridge/README.md#asking-it),** and a change of it is said at once.
- **The answer waits up to six seconds** for the stages. What takes longer goes on, and the next read shows it.
- **`record`** puts together what each stage has on record and the changes of `uses`, fifty lines of it, the newest first. What a stage did isn’t there while that stage is away.

The existing stage status command can establish the installation and finish pairing. Do not reuse it as a passive fingerprint check. The [proposed sealing key check](../../docs/architecture/07b-secrets.md) remains unavailable.

**What a stage goes by is what it was told last.** Turning a connection off for one that can’t be reached holds within thirty seconds, when what it knows runs out.

`test/secrets.test.ts` checks these for an owner, an editor, an agent and nobody, with stages that stop, die and lose their key, and looks for the values afterwards in both databases, the folders, everything that was printed and every request and answer. `browser/secrets.check.ts` does it on [the real screen](../admin/README.md#keys).

### Your own account

For anyone signed in, also in the local example, and before there is a site. Nothing in a request can name someone else.

| Request | Answer |
| --- | --- |
| `GET /api/account` | `{sessions: [{current, at, until, agent}]}`, newest first. `agent` is what that browser said it was. With strict sign-in there is `authenticator: true` too |
| `POST /api/account/name` with `{name}` | `200` with `{status: "saved", name}`, or `422` `name` |
| `POST /api/account/password` with `{current, password}` | `200` with `{status: "saved", ended}`, how many other sessions ended. `403` `current` if that isn’t the password they have, `422` `password` for a new one that isn’t 16 to 128 characters, `429` `wait` after five wrong tries in five minutes. With strict sign-in it also takes `authenticator`, a current code, and answers `409` `authenticator` for one that is missing, wrong or used |
| `POST /api/account/sign-out-others` with `{}` | `200` with `{status: "saved", ended}` |

- **The session is checked again in the transaction that stores it,** as for a save. A password that changed meanwhile isn’t overwritten: the second of two changes gets `current`.
- **A code is used in the transaction that stores the new password.** It is asked for after the current password, so a wrong password doesn’t use it up. Wrong codes count as wrong tries. `test/strict-join.test.ts` has this.
- **Wrong tries are counted for each person,** in memory, so a session that was left open can’t be used to guess. A restart clears them.
- **The others end with the change,** in one transaction, and are `signed-out` in [the record](#who-signed-in-and-out). They take turns with [changes about people](#who-has-access). An open [new way in](#who-has-access) ends too, because it would undo the change.
- **`src/account.ts`** has it, with the accounts login. `test/account.test.ts` tries it. An email address can’t be changed, and nobody can remove their own account.

### How far someone is with the tour

For anyone signed in to an installation. [What the tour is](../../docs/architecture/22b-first-time-tour.md). Nothing in a request can name someone else, and there is no way to ask about others, for an owner or an agent either.

| Request | Answer |
| --- | --- |
| `GET /api/tour` | `{tour: null}` for someone who was never asked, else `{tour: {state, step, mark}}`. `state` is `going`, `left` or `done`. `step` is `home`, `content`, `media`, `changes`, `help` or `null`. `mark` is a UUID, another one after every press |
| `POST /api/tour` with `{state, step, mark, after}` | `mark` is a new UUID, and `after` the mark that was read last, or `null` if `tour` was. It is taken only if `after` is still what is stored. `200` with what is stored then, as for `GET`: with the mark that was sent, it was taken. The same request again changes nothing. `422` for any other state, step, mark or key. `going` needs a step. `401`, `403`, `400`, `413` and `415` as for every request |

- **`src/tour.sql`** has the one table, `installation.tours`, and the two functions that the accounts login may call. That login can’t read the table itself. When the table is first made, everyone who has an account already is put down as `left`, so that an update asks nobody.
- **`src/tour.ts`** passes the person of the session, and checks that session in the same transaction. `test/tour.test.ts` tries it, and `browser/tour.check.ts` goes through the whole tour in Chromium as an owner, an owner without a stage, an editor, a reviewer, someone with a few entries and someone with nothing.

## How access is decided

- **The server decides who and where.** The actor is the signed-in person's ID, and the site is fixed in `src/fixture.ts`. The same names in a request are ignored.
- **Being signed in grants nothing.** Every read, save and list asks the [field grants](../../internal/persistence/README.md#who-may-read-and-save), so removing one takes effect on an open session. Creating takes a [separate right](../../internal/persistence/README.md#letting-someone-create-drafts), and so does [each picture and artist](../../internal/persistence/README.md#linking-an-image-or-a-record).
- **A session is checked twice:** when the request arrives, and again inside the save's own transaction. Signing out waits for a save already under way. A save that arrives later finds no session and writes nothing.
- **The operator can end every session one person has,** in all their browsers, with `pnpm wiblet end-sessions <email>` or, in Docker, `docker compose exec wiblet wiblet end-sessions <email>`. A save already under way finishes first, and is stored. The next request from any of those sessions gets `401`, so an open Workbench asks for sign-in and clears work it hadn’t saved. Repeating it changes nothing. If something holds a session for more than 8 seconds, none is ended and it says so.
- **It doesn’t suspend anyone.** With the password they can sign in again at once, and agents they let in go on. An owner takes someone’s access away, with all of that, [under **People**](#who-has-access). It works on an installation; the local example has no such command.
- **Sessions last 12 hours** from sign-in and live in the database. No copy is cached. The cookie is `HttpOnly` and `SameSite=Strict`, and replies leave its token out. It is not `Secure`, because this is plain HTTP on your own computer. Each copy of Wiblet has a name of its own for it, so that one browser can be signed in to two: a browser ignores the port when it sends a cookie. For the same reason other programs you run on `127.0.0.1` can receive it.
- **Nobody can sign up.** Claiming makes the first person, once. After that an account comes only from [an owner’s link](#who-has-access), or from the operator’s commands.
- **Two limited database logins.** One owns accounts. The other reads drafts and grants and adds edits, and can only ask whether a session still exists. Neither can change a grant or a [delegation](../../internal/persistence/README.md#lending-access-to-an-agent), read the [record of who did what](#who-did-what), or create a draft, except through the functions that check the right to. Only the local commands and the set-up at each start use the administrator's password. What answers requests is given the other two. This limits what a mistake in a query can do, not what someone who runs code in the server can: it is the same program, and can read the private file.

The database trusts this server to say who is acting. The limited draft login can still read a whole draft, or create one for someone who has that right, if server code asks for it directly. All code must go through `personDrafts` and `exhibitions` with the signed-in actor, or `agentDrafts` for an agent. `draftsHost` checks nobody, so only `sessionHost` and `agentDrafts` may use it.

## Letting an external agent in

A program can work on drafts as an agent. It proves who it is with a token that an owner of the site made for it, which also says how far it may go: the whole site, some of it, or single fields of one draft. An owner does that under [**Agents**](../../docs/user-guide.md#let-an-agent-work-on-your-site) in the Workbench, or with the requests below. The [MCP adapter](src/mcp/README.md) uses it. This is a private prototype: use only synthetic data and tokens.

### Issue, list and end

These are for signed-in people and use their cookie. The `POST`s must come from this server's own page, like any other change here.

| Request | Answer |
| --- | --- |
| `POST /api/agents` | `201` with `{id, token, expiresAt}`. `403` `denied` if this person isn't an owner, or can't use everything they asked to lend. `409` `repeated` if this request already let one in. `422` if a value can't be used, `400` if the body isn't JSON, `413` if it is over 200 kB |
| `GET /api/agents` | `{owner, agents: [{id, client, yours, by, reach, lent, choices, expiresAt, ended, lastUsed}]}`: all of them for an owner, otherwise the ones this person issued. Never a token |
| `POST /api/agents/<id>/end` with `{}` | `200` with `{status: "ended"}`, also when repeated. `403` `denied` for anyone but an owner or the person who issued it, and for an agent that isn't there |
| `POST /api/agents/<id>/rotate` with `{operationId, generation}` | Installed only. The verified human root receives one new raw token and the unchanged expiry. Use the decimal generation string from the list, or `"0"` before first rotation. A stale or repeated request gets `409`. Another owner gets `403`. |
| `POST /api/agents/<id>/renew` with `{hours}` | `200` with `{status: "renewed", expiresAt}`: it ends that long from now, with the token it has. `403` `denied` for anyone but an owner, `409` `ended` if it has, `422` if `hours` can't be used |
| `GET /api/agents/activity?by=` | [What was done on the whole site](#who-did-what), for an owner |

```json
{ "client": "Example agent", "hours": 24, "reach": { "whole": false, "collections": ["exhibition", "site_pages"], "entries": [], "saves": true, "adds": true, "private": false } }
```

- **`reach` says how far it goes,** by [these rules](../../internal/persistence/README.md#how-far-an-agent-reaches): `whole`, or some `collections` and `entries`; `saves` to change drafts and not only read them; `adds` to make new ones; `private` for what is kept to the owners. All four of those are `true` or `false`. A site's own pages, menus, details and design are the collections `site_pages`, `site_menus`, `site_details` and `site_design`.
- **Or it is lent single fields of one draft,** as every agent was at first. It then has only [one address to read](#reading) and one to write. In place of `reach`:

  ```json
  { "client": "Example agent", "draftId": "tides", "fields": ["title", "artist"], "links": { "artist": ["sam-ray"] }, "hours": 24 }
  ```

- **The person who issues it is its sponsor.** It never has more than that person has at the moment it saves.
- **`client`** is the agent's name, for people to recognise: 1 to 100 characters on one line, with a letter or a number.
- **Permanent granular access** requires `capabilities.neverExpires` on the installed owner list. Send an explicit reach, `hours: "never"` and a new UUID as `operationId`. [Credential admission](src/agent-credentials.md) requires the installed MFA session. The password-only server leaves this option off. No Full Owner preset is available here.
- **Finite `hours`** is a whole number from 1 to 720. Left out, it is 24. **`links`** can be left out too. Any other key, such as a permission or a site, is `422`.
- **`operationId`** is the sender's own ID for this one request, up to 200 characters. Send one from a browser: Chromium sends a `POST` again by itself when a reused connection drops, and without an ID each one lets in another agent. With one, only the first does. The rest are `409`, because the token can't be shown again. A refused request doesn't use it up.
- **In the list,** `owner` says whether this person owns the site. `by` is who issued that agent. `reach` is there for one that has it, with an `id` and `title` for each of its entries. For any other, `lent` is `[{draftId, fields}]`, and `choices` names the artists it may use. What this person may not see is left out, and nothing says that it was.
- **The token is in that one answer and nowhere else.** The database keeps its SHA-256. If it is lost, or the `201` never arrived, end that agent and issue another. `GET /api/agents` shows it.
- **Ending waits for a save already under way,** then nothing later is stored. A `503` means it may not have taken effect: repeat it.

### What an agent can ask for

Every one is a `POST` with the token and a JSON body. Nothing in a body says who is asking.

| Address, below `/api/agent/` | Body | `200` with |
| --- | --- | --- |
| `site` | `{}` | `{status: "ok", agent, until, whole, mayChange, collections}`: each collection in its reach with its fields, `mayAdd`, and `entries`, which is `all` or `some` |
| `entries` | `{collection?, words?, after?}` | `{status: "ok", entries: [{draftId, collection, title, revision}], more, after}`, 50 at a time by title. A `collection` has to be one that `site` lists for this agent. Any other is `denied`, the same whether it is out of its reach, kept to the owners, put away, only there because a site always has one, or not there, so an empty list always means that nothing fits which this agent may read there. `partial: true` says that it was let in to only some of what it looked through: of a collection where `site` says `some`, or of everything without `whole`. There can then be more. That there is something only owners see is never said. `words` keeps only those that have every word in their title or text. While there are `more`, send the same with the `after` that came with these. It is a place in the order, so changing or renaming entries on the way loses none. One renamed to later in the order comes again |
| `entry` | `{draftId}` | `{status: "ok", draftId, collection, title, revision, fields, mayChange, names}`: the draft as it is now. `names` says what each picture and entry in it is called |
| `schema` | `{draftId}` | [What that draft may hold](#reading), with the choices for each link, and for a menu the pages it can go to. A document has `about`, its kind and size. So has a picture that shares its name with another: its size in pixels and when it was added, with the suggested description as `alt`, where those are known. An agent can’t look at pictures |
| `draft/save` | `{draftId, operationId, baseRevision, fields}` | `{status: "saved", revision, look?}`. Some fields with their new values, of any type, all stored or none. [`look`](#what-was-saved-and-cant-go-out-yet) has some of what keeps the draft from being published |
| `entries/create` | `{collection, operationId, title, fields?}` | `{status: "created", draftId, revision, look?}`. The same request again gives the same entry |
| `draft/set-field` | [Five parts](#set-a-field) | The same as `draft/save`, for one field with a plain value |

```sh
curl -s http://127.0.0.1:4320/api/agent/entries -H "$(printf 'Authorization: Bearer '; cat ~/wiblet-agent-token)" -H 'Content-Type: application/json' -d '{"words": "opening hours"}'
```

- **A refusal is a `200` too,** with a `status` and `next`, a sentence that says what to do. `schema` and `draft/set-field` give no `next`, because they answer as they always did. The [MCP adapter](src/mcp/README.md) passes on the same words. `denied` is one answer for what is out of reach and what isn't there. `stale`, `mismatch`, `invalid` and `missing` are [as for one field](#what-setfield-answers). `limit` means that this agent made 100 entries in the last 24 hours. `fields-only` means that it was lent single fields.
- **One thing is done at a time for each agent, and two for all of them,** so that they can't take the few connections to the database that people need. The rest waits, and agents take turns. Past 20 waiting for one agent, the answer is `503`, and asking again later is safe. What a program no longer waits for isn't done.
- **A page's address that is taken gives away that some page has it,** also one out of reach, because two pages can't share one.
- **There is no address to approve, publish, change the site's structure, add a picture or let anyone in,** and the database refuses an agent each of those as well.
- **What an entry holds is what people wrote.** Nothing in it is ever acted on here. An agent has to treat it as content too, and the adapter says so with every answer that has some.

### What was saved and can’t go out yet

A draft can be unfinished, so a save isn’t refused for that. `look` names it, by the ID of the field:

```json
{ "status": "saved", "revision": 5, "look": { "closes": "This date is before the one that its `notBefore` names." } }
```

It is there for a date that isn’t one or is before the one it has to follow, a picture without a choice or a description, a document without a choice, a film whose title is empty, and a menu item whose name or address is empty. A film or a menu item that lacks one of its parts is `invalid`, and isn’t saved. It is about the draft as it is now, whoever wrote it, in what this agent may read. Without `look`, none was found. It isn’t a promise: an empty title, a page without a template, or a menu item to a page that isn’t on the site can still be in the way, and **Changes** tells a person. A field that no page shows holds nothing back, and is named all the same. `draft/set-field` gives no `look`.

From `draft/save` and `entries/create`, a wrong choice is refused in words for a program: send an ID from `choices`, never a name. They are the same whether there is such a thing or not. From `draft/save`, `stale` with a revision that the draft never had says that, and not that someone changed it. `draft/set-field` answers as it always did.

### Reading

An agent that was lent single fields can ask `schema` about its draft, and nothing else. It needs the revision from the person. One with a reach reads the draft with `entry`, which gives both.

### Set a field

```http
POST /api/agent/draft/set-field
Authorization: Bearer <token>
Content-Type: application/json

{ "draftId": "tides", "operationId": "edit-85", "baseRevision": 4, "field": "title", "value": "Low water" }
```

| Status | Meaning | An adapter should |
| --- | --- | --- |
| `200` | The answer in the next table | Act on its `status` |
| `401` `invalid-proof` | No token, a wrong one or one that has ended. The answer doesn't say which | Stop, and ask for a new token. On a repeat, the first attempt may still have been stored: say that too |
| Anything else, a redirect, or no answer | Unknown | Say so. Keep the operation ID, and repeat exactly the same request |

- **An adapter must** use the fixed numeric address `http://127.0.0.1:<port>`, follow no redirect, send no cookie, and have no database access. Keep the token out of URLs, logs and command arguments, which other programs can read.
- **A web page can't call this.** A request with an `Origin` or `Sec-Fetch-Site` header is `403`, even from the Workbench. Cookies are ignored.
- **The token opens [these addresses](#what-an-agent-can-ask-for) and no other.** An agent can't issue, approve or publish.

### What `setField` answers

The server passes the call on to `src/agents.ts`:

```ts
const drafts = agentDrafts(pool, agent, site); // both from the server's own proof, never from the call
await drafts.setField({ draftId: 'tides', operationId: 'edit-85', baseRevision: 4, field: 'title', value: 'Low water' });
// { status: 'saved', revision: 5 }
```

`pool` is `draftsPool`, the running server's limited login. `agent` is the ID of a [delegation](../../internal/persistence/README.md#lending-access-to-an-agent). Each address above is one of its functions. Every call asks again what the agent and its sponsor may do now, so ending either one's access works on an agent that is already connected, even when its save was waiting.

| `status` | An adapter should |
| --- | --- |
| `saved` with `revision` | Report the draft was saved. Nothing is published |
| `denied` | Say so and stop, unless there are `issues`, which only `draft/save` gives. Then correct the ID of each field there: `mayChange` lists what there is. It covers no right, ended access, and a draft or field that isn't there. If it answers a repeat, the first attempt may still have been stored: say that too |
| `stale` | Read the draft again with `entry`, or ask the person if this agent was lent single fields, then decide again. Never resend by itself with a newer revision |
| `mismatch` | Say the operation ID was already used for something else |
| `invalid`, sometimes with `issues` | Correct the value. `issues` names the field |
| `missing` | Correct the draft ID. No draft could have that one |

- **The caller chooses the operation ID** before the first try, one for each intended change.
- **In server code `setField` can also throw.** `NotAnAgent` means the ID isn't an agent on this site, such as a person's. Anything else is an unknown outcome. The agent address answers `401 invalid-proof` for an expired or withdrawn creator chain. An unexpected identity mismatch or a database failure still gives `503`. The server prints only the error's kind, because the error itself can quote the draft.
- **`setField` takes exactly those five arguments.** With one missing or any other, such as `actor`, `site` or a permission, the answer is `invalid`.
- **Never use a person's cookie or session for an agent.** The person signing out does not end what they lent. Ending the delegation or their grants does, and so does [taking their access away](#who-has-access).
- **A program the agent starts must not hold the database password.** It could then skip all of this. An adapter on standard input and output has to pass calls to the address above.
- **Every answered save, and every refused attempt to add, is on [record](../../internal/persistence/README.md#lending-access-to-an-agent),** including `invalid` and `missing`. The record holds the agent, the draft and operation IDs it sent, and the outcome, never the value. An ID that couldn't be one is left empty. Reads, `NotAnAgent` and an unknown outcome are not recorded.

Tokens that prove nothing are only [counted by the minute](../../internal/persistence/README.md#an-owner-lets-an-agent-in), because there is no agent to name. A call with an ended token is recorded against that agent. Refused attempts to issue or end an agent are not recorded.

`test/agent-reach.test.ts` tries all of it over HTTP on an installation with an imported site: each kind of reach, what is kept to the owners, an ID, a search and a link that lead outside, an agent ended while it saves and while it makes something, a sponsor who loses a job, two requests at once at the limit, and words in an entry that read like orders. `test/mcp/server.test.ts` asks the same through the real program. It looks for a short ID that must not be there in its quotes, since a random ID can hold the same letters, and shows that an agent that may see it gets it written just so.

**Current limits.** The draft tools cannot approve, publish, change structure or add pictures. Never lend a human session to an agent. Fresh password verification before issuing is not built. The [target identity policy](../../docs/architecture/16-identity.md#agent-and-service-access) defines owner parity and separate grants.

## Who did what

[`src/activity.sql`](src/activity.sql) keeps the record and answers from it. An owner of the site can read, for one exhibition, who changed it or was refused, and when. It reads the tables that already say this, and adds two:

| Table | Holds | Written by |
| --- | --- | --- |
| `edits`, `edit_times` | Each accepted edit, and when it was stored | The database, in the edit’s own transaction. The server’s login can’t choose the time |
| `refused_saves` | Each save by a person that was refused: when, who, which exhibition, the operation ID and the answer | `personDrafts` in [`src/activity.ts`](src/activity.ts), in the transaction that gave the answer |
| `delegated_saves`, `delegation_events` | [What agents did](../../internal/persistence/README.md#lending-access-to-an-agent), and who issued or ended each | The functions that already did |

`GET /api/exhibitions/<id>/activity` answers a signed-in person with `{status: "ok", more, activity}`: the newest 100, newest first. While `more` is true, `?before=<the last id>` gives the 100 before it. Each one is like this:

```json
{ "id": "20261224101500123456-9f3a01bc", "at": "2026-12-24T10:15:00Z", "what": "refused", "reason": "stale", "operation": "edit-86",
  "person": { "id": "…", "name": "Jo Example" }, "agent": { "id": "…", "client": "Example agent" } }
```

- **For the whole site,** `GET /api/agents/activity` gives the same to an owner, with `entry`: the `id`, `collection` and `title` of what it was in. `?by=agents` leaves what agents did, and `?by=<its ID>` one of them. `what` can then also be `added` for a new entry, and `renewed` with `until`. It covers the entries this owner can open. What an agent was refused is there without an `entry` if this owner can’t open it or there is none. With 800 entries and 8,000 edits it takes half a second, and for agents alone 5 ms.
- **`what`** is `saved` with a `revision`, `refused` with a `reason`, `repeated` when an agent asked again and got its first answer, or `issued` or `ended` for an agent that was lent this exhibition.
- **With `agent`, that agent did it** and `person` is its sponsor. For `issued` and `ended`, `person` did it to that agent.
- **It never holds a value or names a field.** A refused picture or artist is only `invalid`, because the full reason would name the field. The sender chooses the operation ID, so one that doesn’t look like an ID is left out. An agent should never put words there.
- **Two things are needed:** owning the site, and being able to open that exhibition now. Otherwise the answer is `{status: "denied"}`, the same as for one that doesn’t exist. So an owner who can’t open an exhibition can’t see who changed it either.
- **A refusal is recorded even if no such exhibition exists.** Refusing then takes the same work, so the time taken shows nothing.
- **The rows can’t be changed or removed** by the server, and the database refuses it to anyone who doesn’t own the tables. The server’s login adds refusals, so they are only as trustworthy as the server.
- **An edit from before setup added this** is listed last, without `at`.

### When each entry last changed

`GET /api/collections/<collection>/changes` is for a list. It gives `{changes: {<id>: {at, by, mine, agent}}}`, each part left out when it isn’t known or isn’t this person’s to hear.

- **`at` is the last change to something this person may read.** A change to any other field leaves no trace, not even its time. A field that was added to the collection since is no change.
- **`by`**, a name, is for an owner of the site, who could read it above for each entry, and for whoever did it, who also gets `mine`. With `agent`, that agent did it for them.
- **A collection that this person can’t see, or that isn’t there, has none.**
- **It is asked for by itself,** so that a list with a thousand entries doesn’t wait for it. `last_changes` in `src/activity.sql` goes back from the newest edit of each to one that changed something they may read, and `test/many.test.ts` counts what it reads.

**Not recorded:** a save sent without a session, reads (only when each agent last came with its token, as `lastUsed`, or for one from before that was kept its last stored save), creating that a person was refused or repeated, a save whose body can’t be read or names another exhibition than its address, attempts to issue or end an agent that were refused, a person’s repeat of a save that was stored, a save whose outcome is unknown, and changes the host makes to grants. Nothing prunes or limits the tables.

`test/activity.test.ts` checks all of this through the server’s own limited login, and who may read it over HTTP.

### Who signed in and out

`GET /api/sign-ins` answers an owner with `{status: "ok", more, signIns}`: the newest 100, newest first. While `more` is true, `?before=<the last id>` gives the 100 before it. In an installation that is whoever claimed it, also before there is a site, and anyone who [has been made one](#who-has-access). In the local example it is an owner of the site. Anyone else signed in gets `{status: "denied"}`.

```json
{ "id": 12, "at": "2026-12-24T10:15:00Z", "what": "ended", "person": { "id": "…", "name": "Jo Example" } }
```

| `what` | Means |
| --- | --- |
| `signed-in` | A session of theirs began |
| `signed-out` | They signed out, there or [everywhere else](#your-own-account) |
| `ended` | The operator ended it with [`end-sessions`](#how-access-is-decided), or an owner by [taking their access away](#who-has-access), or their new way in did. Each session has its own entry |
| `removed` | Someone took it out of the database, or brought its end forward there, some other way |

- **The database writes it,** in the transaction that begins or ends the session. A sign-in that can’t be recorded doesn’t happen.
- **It holds who, when and which of those four.** No token, email address, password, network address or browser, and nothing that says which of someone’s sessions it was.
- **A session that reaches its 12 hours isn’t listed.** It was over by then, and nothing happens in the database at that moment. Clearing it away later isn’t listed either.
- **`sign_ins` can’t be changed or removed** through either of the server’s logins, or by an ordinary statement as the administrator. The accounts login owns the sessions, so it could be used to stop them being recorded: the record is as trustworthy as this server.
- **A session from before setup added this** has only its end.

**Not recorded:** a sign-in that was refused, sessions emptied out with `TRUNCATE`, and reading this list. Nothing prunes the table.

## The same edit, three ways

`test/authority.test.ts` gives equal rights by each way in, tries the same edits, and requires the same outcome, the same stored draft and the entries an owner then reads: of the edits, and of how that person or agent came and went. The three are a signed-in person’s save as the Workbench sends it, an agent’s token over HTTP, and the real [MCP program](src/mcp/README.md) with such a token. They use one real server and PostgreSQL. Each has its own exhibition, with **Title** and **Artist** and one of the two artists.

| The edit | Outcome by all three |
| --- | --- |
| A title, or the artist they were given | `saved` |
| Made on an old revision | `stale` |
| An artist who wasn’t given, is on another site or doesn’t exist | One answer: `invalid`, with the same words |
| A field that wasn’t given or doesn’t exist | One answer: `denied` |
| After the grant for a field or an artist ran out | `denied`, and `invalid` for the artist |
| An exhibition that wasn’t given, is only on another site or never existed | One answer: `denied` |
| The same request again after its answer was lost, with someone else’s edit between | The first revision, and one edit |
| The same request again after its value was put back, as Undo does, and PostgreSQL restarted | The first revision. The draft keeps the old value, and nothing is added |
| An operation ID used again for something else | `mismatch` |
| A value that can’t be stored, or of the wrong kind | `invalid`, with the same words for the wrong kind |
| After the person, or the agent’s sponsor, loses the field while connected | `denied`, a repeat of what was stored too. Given back, `saved` |

They differ in these places, and the table in the test states each one:

| When | A person | An agent over HTTP | MCP | Why |
| --- | --- | --- | --- | --- |
| The session, or the token’s time, has ended | `401` `signed-out` | `401` `invalid-proof` | `invalid-proof` | One is a cookie and the other a token. Nothing is stored |
| It ends while a save waits | `401` `signed-out` | `denied` | `denied` | A person’s save holds the session first, so it is either under way, and signing out waits for it, or too late. An agent was already proven, and its delegation is checked again after the wait |
| The request also names a site or a person | Ignored, and saved as that person | `invalid` | `invalid-arguments` | The Workbench’s request may grow. An agent’s has exactly five parts |
| A value is an object | `invalid` | `invalid` | `invalid-arguments` | The adapter doesn’t send it |
| The answer is lost | No answer | No answer | `unknown` | MCP has to say something |

**Ending access is on record for all three.** The operator ends the person’s live session with the code behind `end-sessions`, and an owner ends each agent. The next edit and a repeat get the answers above for an ended session or token, and nothing more is stored. The owner then reads `signed-in` and `ended` for the person in [`/api/sign-ins`](#who-signed-in-and-out), and `issued` and `ended` for the agent in the exhibition’s activity. A session shortened or deleted by hand in the database is `removed`. An agent shortened that way leaves no entry.

**The record differs too.** A save without a session has nobody to name, so it isn’t recorded, but one with an ended token is recorded against that agent. What the adapter refuses never reaches the server. An agent’s repeat is recorded as `repeated`, and a person’s isn’t.

The last test does the same with a **Credit** field and a link to **Makers** that the owner made in the admin: a number as the credit, a maker who wasn’t given and one who doesn’t exist, then a credit that is stored, repeated and changed.

It covers one field at a time. Only an agent is limited to that: a person’s save can hold several, and is stored whole or refused whole.
## The containers

[`Dockerfile`](../../Dockerfile) and the root [`compose.yaml`](../../compose.yaml) run an installation as [Set up Wiblet](../../docs/setup.md#start-it-with-docker) describes. This folder’s `compose.yaml` is only the database for the commands above.

- **`prepare` runs first at every `up`,** with no network. `src/prepare.ts` makes the private files once, marks the database volume with the installation’s ID, and refuses a pair that doesn’t match. That has to happen before PostgreSQL starts, because its own entrypoint would fill an empty volume.
- **Then each Bridge.** `prepare` inspects the two old shared volumes read-only, then writes one invitation or public pairing per stage. `prepare-test`, `prepare-dev` and `prepare-production` each mount only their own seed, Keeper, Live and data volumes. They consume the invitation before Live starts, bind the login and public key to that installation and stage, and refuse incomplete or foreign volumes. [Scoped operations](../../docs/setup.md#operate-one-stage) run just that stage’s check. In a full start a failed dependency can interrupt Compose. See `test/prepare.test.ts` and `browser/container.rehearsal.ts`.
- **`docker/database.sh`** goes before PostgreSQL’s entrypoint. An unfinished first start without `wiblet-ready`, which is written when its setup is complete, is set aside and made again. An established Bridge marked `required` refuses this recovery.
- **The images hold no example, project, test or Git history,** but for the empty site project in `outside`, which new sites start from. `.dockerignore` lists what goes in. Keep it that way: an installation has to be empty. `src/checkout.ts` has what only a checkout needs, and `src/local.ts` and `src/releases/local.ts` are the example. The same image runs [each stage’s site](../site/README.md), in a container that can read what is published there and nothing else.
- **`pull_policy: never`** makes Compose build a missing image rather than ask a registry for one with that name. `dns: 127.0.0.1` stops Docker passing unknown names to the computer’s own resolver, which it does even for a network with no way out.
- **Behind a proxy that re-signs HTTPS,** give the build your certificates in a second Compose file that you don’t commit: `build.args.HTTPS_PROXY`, and a build secret called `ca`. Neither stays in the image.

## Reading a site project

`pnpm wiblet preview`, `check` and `build` work on a folder such as [`projects/gallery`](../../projects/gallery/README.md), whose guide has the steps and the messages. They need no database.

- **`src/project.ts`** reads the manifest and fixtures, and bundles the template with `esbuild` from the project’s own files alone. **The project may be a stranger’s, so that happens in a program of its own,** which [`src/bundle.ts`](src/bundle.ts) starts and ends. It may read the project’s folder and Wiblet’s own code, starts nothing, and has no environment, 60 seconds and one answer. The bundler in it is the WebAssembly one: it has no way to a file, and [`src/bundle-inside.ts`](src/bundle-inside.ts) hands it each, once [`src/own-files.ts`](src/own-files.ts) has seen that it is an ordinary one of this project. The ordinary bundler looks for many files by itself, such as a source map, a `tsconfig.json`, a `package.json` in any folder on the way and all that a path made of several strings could mean, and quotes from them. This takes about a quarter of a second longer. A project’s `tsconfig.json` and `package.json` don’t count, and [a file of code, words or data can be 5 MB](../../docs/reference/limits.md#pictures-and-files), because bundling takes many times as much memory. `test/project.test.ts` tries each way out. The result is one JavaScript module and a digest of the name, fields, pictures, records and template. Fixtures aren’t in it. Neither is the folder’s path, so the digest is the same anywhere.
- **`schema.plural`** says what several entries are called. Without it that is the label and an s. It is in the stored schema and the digest only when the manifest has it, so a project without one keeps the digest it was imported under and can still be imported again unchanged. Anything else optional has to be added the same way.
- **`schema.ready`** lists the fields the page design could show once an owner adds them, as [Quarry Steps](../../projects/quarry-steps/README.md#ready-for-a-field-the-site-may-not-have) explains. It is stored whole, like `plural`, and `change_structure` offers exactly those IDs. `check` draws each page without them, with each alone and with all. A ready ID can’t be one that is used on the site already, because the database would never give it to the field.
- **`parts`** in the manifest are [the pages, menus, details and design settings](../../docs/architecture/01b-site-parts.md) that people will edit. `src/parts.ts` reads them, and `src/shapes.ts` has the rules for a value that these share with the fixtures. A template can export the same as `parts`, which is [how a field is written in a page’s code](../../docs/architecture/01c-fields-in-code.md). They are stored as `schema.parts`, and are in the digest only when a project has them. An import calls [`put_parts`](../../internal/persistence/README.md#pages-menus-and-settings), so the owner’s first edits hold what the project starts them with.
- **`parts.collections`** is what the template asks for of [collections made in the admin](../../docs/architecture/01d-pages-for-any-collection.md): only their IDs, and the fields it shows. They belong to an owner, so an import and an update make none of them. `wiblet update` compares them with what is on the site, in `planEntries`. [`entry-pages.ts`](../admin/src/entry-pages.ts) gives the template their entries and lists their pages, for `check`, a release and the admin alike. A release’s design has it built in only when the template asks for a collection, so any other design keeps its hash. `check` invents entries for them, and refuses a field that no page of theirs shows.
- **With `parts`, `check` draws the site as people will have it.** Every page comes from `wholeSite`, the same function that the admin and a release use, with a page for each template that none starts with. It draws them again with everything filled in, with everything empty, with every value hidden from whoever is looking, and with no pages, menus or settings at all. A field that a template lists and never draws is refused, but for an option it is enough that one of its values makes a difference. A mark whose `entry` isn’t there is refused too.
- **A template can import fonts and pictures of the project.** `src/project.ts` puts each into the module as a `data:` address, so an editor and `wiblet preview` need no other file and the digest covers it. A file over 1 MB, or one that isn’t what its name says, is refused at the line that imports it.
- **`src/embedded.ts`** makes files of what a page has written into itself, with `asFiles`, and finds what is left. Only the places where a browser would load it change, never the same letters in someone’s words. The admin’s and the preview’s policies have to allow `data:`, because their pictures come that way, and the published site’s doesn’t. So `assemble` puts each picture and font of a design into the release under its SHA-256, with that address in the pages, and what can’t be such a file is refused by `check` and by a release. `browser/as-published.check.ts` tries the usual ways in Chromium under the three real policies. Change a policy, that file and this one together. [What a template can do](../../projects/gallery/README.md#pictures-and-fonts) is in the example’s guide. [What is wrong with a copy’s pages](../../internal/publishing/README.md#what-is-wrong-with-its-pages) is read by the same `asks`.
- **Loading a project runs its code,** [in a program of its own](../../internal/publishing/README.md#where-it-runs) with no passwords, no files and nothing to import. `src/checking.ts` is what runs there: it draws every page and says what is wrong. A separate worker gives the WebAssembly bundler ordinary project files. The parent and worker check each path component before reading or suggesting a spelling. Keep the folder tree stationary through a check or import. These checks do not protect against another local process replacing parent directories mid-read.
- **`parts` of a template** are read by `inCode` in `src/project.ts`, once the template is there, and then checked by `readParts` like those of a manifest. What is wrong with the manifest is still told first. `written` finds the line of an ID in the code, for a message of `check` and of an update. An error of the template’s own helper can bring a `fix`, and as its `cause` a second line. `test/page-code.test.ts` has them all.
- **A project whose template ends in `.tsx` is in React.** The isolated WebAssembly worker loads React before the ordinary file handler. The parent sends collection data. Only the worker supplies the trusted runtime through its own namespace. Extension guesses use the same folder checks as a literal import, and only project files supply lines for messages. `src/react/bundle.ts` gives the bundle `wiblet`, which is the rest of that folder, and React. The module that comes out exports the same as any other, so nothing else asks how a site was written, and there is no React in one that isn’t. The files of `src/react` have names of their own in it and no folder, or the digest would depend on where Wiblet is. `neverAsked` finds a field that is written in the code and that no drawing came to when the template loaded, and `loose` hands it to `check`. [Why, and the limits](../../docs/architecture/01e-pages-in-react.md).
- **`check` ends with what people can edit,** from `editable` in `src/parts.ts`, so whoever wrote a field sees that it was found.
- **`src/types.ts`** writes the types of an entry’s fields for a site in React with a regular `tsconfig.json`, without following or overwriting links. It invokes TypeScript only with the explicit local developer option `--trusted-local-types`. Unlike the project bundler, this native CLI can traverse settings, paths, references and declaration files outside the project; ordinary checks never resolve it or give it a config, and the option is refused in containers. [The package for a site’s developer](../../tools/site-package/README.md#why-a-package) runs it without being asked, only for the folder it is installed in. TypeScript is there after an install for development and not in the Docker image. `site.json` is what a trusted local site’s `tsconfig.json` extends. `test/starter.test.ts` tests the ordinary skip using an invented outside file and the intentional diagnostic on the trusted path, as well as regular types, links and invalid configs.
- **`src/styles.ts`** brings a `.css` file into a template as words, in React and in the plain way, and refuses one that is imported and never printed.
- **`src/worth.ts`** finds what is allowed in a template and probably wrong. It gives the template records and settings that note each ID that is asked for, so an ID that isn’t there is told with its line, whichever way the code reads it. It draws pages with and without each thing that people write, to see what never shows, has no mark or isn’t made safe. It draws, so it runs [away from the passwords](../../internal/publishing/README.md#where-it-runs) like the check. Only `wiblet check` asks for it, and lists it under **Worth a look**. An import and an update don’t, so a site that works goes on working. **A site that is right has to stay out of the list, or nobody reads it.** A list in groups, a date that shows only when it is another day, and words that switch something on are all fine, and `test/worth.test.ts` has them beside the mistakes. When it can’t tell, it says nothing. What the published site’s policy refuses is `refused` in `src/embedded.ts`, so a change of the policy in `apps/site/src/serve.ts` belongs there too.
- **`Broken`** carries every problem found at that stage, each with its file, line and what to do. Lines inside a bundled template come from its source map.
- **`src/import.ts`** runs the same check, then stores the site’s name, fields, choices and template in one transaction, as the database administrator, with [where it came from](src/origin/records.ts). It gives the owner the site, the right to create, and every choice. The server’s own logins can’t change any of it. One address imports, for an owner: `POST /api/source`, and only for what it has shown them. `installation.sites` holds one row, for the one site there is.
- **`src/update.ts`** puts a newer version of that same project in its place, as [Update a site](../../docs/setup.md#update-a-site) describes for whoever runs it. [More below](#updating-a-site).
- **`src/stored.ts`** ends the transaction of both. PostgreSQL can have stored everything while its answer gets lost, so without an answer `finish` asks what became of the transaction, by its number. `apart` says that number before the last step, so the program that started it can ask the same if `apart` ends there. Only if that fails too is it `Unsure`, and nobody is told that nothing came in. **What goes with a site belongs in that transaction,** or a fault right after it makes one of the two untrue.
- **`src/content.ts`** brings [many entries from a file](../../docs/import.md) into that site. It checks the whole folder against what is here, and then stores everything in one transaction: pictures, entries, and one first edit each by the installation’s owner, through `save_draft` like any other. It holds the turn for structure changes, which a save doesn’t need, so nobody’s work waits. `drafts.brought_entries` keeps where each came from. No address does this.
- **`src/preview.ts`** looks at the folder four times a second, builds one version at a time, and replaces what it shows only with a version that passed every check. Which way someone looks at it, as visitors, as an editor or before anything is written, is kept in that program, because links between the pages don’t say it.

**From Git** there are [programs of their own](src/git/README.md). The first launch, **Settings → Source** and the commands ask them, through [`src/origin/`](src/origin/origin.ts).

### Updating a site

`updateSite` looks, compares, tries and stores, in that order. Only the last changes anything on the site. With the same files it only puts right where the site is from.

1. **Look.** One query reads the site’s fields, lists, entries, waiting copies and agents. It holds nothing.
2. **Compare.** `planUpdate` is a plain function of what is here and the project. It gives the lines the operator sees, and each reason to refuse. The rules about fields are [in storage](../../internal/persistence/README.md#a-newer-version-of-the-project) too, so a mistake here can’t break them.
3. **Try.** `check` draws every page again, with the entries that are really here and the fields an owner added. The version that is here now is drawn as well, to say which pages differ. Both versions get the same film helper as publishing. For each document referenced by a field in that version, the comparison uses the current name, download address, kind and size. It reads no document bytes and contacts no film provider. The [update test with documents and films](test/page-documents.test.ts) compares a page and a collection entry with what the local site serves.
4. **Store.** With the code that step 2 gave, it builds the design for publishing, takes the turn for structure changes, holds the drafts, and looks and compares once more. If the code would now be another, it stops. Otherwise everything is stored in one transaction. Drawing pages comes before it, so nobody’s save waits for that. A save waits for the rest, and an update gives up after five seconds behind one.

- **The code** is the start of a SHA-256 of both digests, the newest revision and every line it showed. So it stands for what was read, and a new entry changes it. It is no secret. Under the lock what it says about names, fields, lists and agents is compared again. The pages aren’t, because drawing them would hold up every save. So a save in the second between can still bring something the new pages can’t draw. Visitors don’t get such a page, because publishing draws every page first.
- **An ID keeps its meaning through every version,** also one that was only in `"ready"`. `planUpdate` compares with every version in `installation.site_versions`, because a release made with any of them can come back.
- **The site’s own pages, menus and settings** are compared by `src/update-parts.ts`, and stored by `put_parts` in the same transaction, as edits of whoever claimed the installation. The code covers them too: a page that is made, moved or given another template changes it. A site without them has the code it always had.
- **What people wrote is printed without control characters,** and long titles are cut. It goes to the operator’s terminal.
- **`installation.site_versions`** keeps every version that was here, and `GET /workbench/site/<digest>.js` answers for each. A page that is still open then never gets half of one and half of another. A trigger writes it, and refuses another site’s ID in `installation.sites`.
- **A new picture or list entry** goes to the owners, to everyone with [a job](../../internal/persistence/README.md#giving-people-a-job), and to whoever could use every one there was, with the same end. So someone who was kept from one doesn’t get the new one. If there were none, it goes to whoever can make entries, approve or publish.
- **`installedPublishing`** asks for the digest with each request about publishing, and builds the design again when it is another. The Workbench asks every four seconds.
- **Not kept:** a picture’s old label or file can’t be replaced under the same ID, and nothing here removes one.

`test/update.test.ts` runs it on an installation with two people, artists an owner added, drafts, an agent, a release and a copy that waits. It stops it half-way, sends it twice at once, saves beside it, publishes afterwards, and goes back. `test/origin-stored.test.ts` has PostgreSQL refuse the row that says where a site is from, for an import and an update, in the browser and with the commands, and loses the answer to a `COMMIT`.

## Libraries

Checked on the npm registry on 23/12/2026 and pinned. `esbuild` has an install script, which `--ignore-scripts` skips and it does not need. `pnpm audit --prod` reported nothing known.

| Library | Licence | Why, and how to replace it |
| --- | --- | --- |
| `better-auth` 1.7.31 | MIT | Password hashing, sessions and rate limits. Only `src/identity.ts` knows it. A replacement provides `Identity`, and the database function `identity.hold_session(session, actor)`. Telemetry is off and no outside provider is configured. |
| `pg` 8.23.1 | MIT | The PostgreSQL driver. Only `src/database.ts` uses it for drafts. It returns every value as text, as the gateway expects. Its connections ask PostgreSQL not to compile queries (`jit=off`): it took half a second to compile one that then ran for a millisecond. |
| `esbuild` 0.28.2 | MIT | Bundles the Workbench in memory when the server starts, and the page design of a release from a template that is bundled already. |
| `esbuild-wasm` 0.28.2 | MIT | The same, without a way to any file. Bundles a site project’s own code, which can be a stranger’s. Keep both at one version: a project’s digest comes from what it gives. 14 MB, without other packages or an install script. |
| `react`, `react-dom` 19.3.1 | MIT | Draw [the pages of a site that is written in React](../../docs/architecture/01e-pages-in-react.md). Only `src/react/bundle.ts` knows where they are. It takes one renderer by its file, so look at that and run `test/react-pages.test.ts` when you update them. A site’s module holds them, with their short `@license` lines. |
| `typescript` 7.1.2, `@types/*` | Apache-2.0, MIT | Development only. `pnpm typecheck` covers this server and the gateway, not the admin's screens. `@types/react` and `@types/react-dom` go with the React that a site is written in, and bring `csstype` (MIT). |

Better Auth also prints whole database errors by default, which can include private values. `onAPIError.throw` stops that. Its sign-out reports success even when it could not delete the session. The server looks for the session again before passing that on. Keep both.

## Test it

```sh
pnpm typecheck
pnpm test:server
```

`test:server` sends real HTTP to a real server and database, and includes the [MCP adapter's tests](src/mcp/README.md#test-it) and the [release tests](../../internal/publishing/README.md#set-it-up-and-test-it). It uses its own Compose projects and a new database each run, kept in the volume, with secrets in `.wiblet-local/test/` and `.wiblet-local/test-releases/`. Its files run one after another, because they share that database service. It stops the database when it finishes. Run one check at a time per checkout. It needs Linux, or another system that answers on all of `127.0.0.0/8`.

```sh
WIBLET_PLAYWRIGHT=/path/to/a/folder/with/playwright pnpm test:journey # also runs setup.check.ts, below
```

`test:journey` runs the fixture, `allow-create`, `add-choices`, `make-owner` and start commands above, and uses the real Workbench in Chromium. Its files run one after another, because they share one local copy. It also runs [the publishing journey](../../internal/publishing/README.md#the-journey-in-a-browser) and `guide.check.ts`, which follows [the user guide](../../docs/user-guide.md) in its own copy. Every word that guide prints in bold must have been on a screen on the way, or be named there with the check that shows it. An arrow between two names, as in **Help → Installation manual**, is the way from one to the other, so each is checked by itself. So change a label and the guide together, and run this one also when only the guide has a new bold word. After Escape leads back to the page, wait for the part to have the keyboard before the next step: the page in the frame is told in a message. `journey.check.ts` has four journeys. In the first, one person works alone:

1. It is refused with a wrong password, signs in, creates two exhibitions, and gives each its own words, artist, cover and dates. It types Opens and then Closes at once, by keyboard, without waiting for a save, and the keyboard stays where it was put. The cover's description is typed before the cover is chosen, and stays with it. Leaving one straight after an edit waits for the save.
2. It stops the server and PostgreSQL, and changes a description that can no longer be saved. Switching is held until it chooses **Stay here**, then **Leave anyway**. The warning says the description **may not be saved**, because the save was sent and got no answer.
3. It starts both again and presses nothing. The open exhibition, both its lists and its page come back by themselves. Each exhibition is as it was stored, and the kept change doesn't appear in the other one. Reopening the first one brings the kept change back and saves it once, and a reload shows the same.
4. It stops both again with an exhibition open. Both lists say they may be out of date, then recover the same way.
5. A cover taken away after it was offered is refused beside its field. Words typed after that are sent with it and refused too, and nothing is stored. Choosing the old cover saves them.
6. Access to the cover in use ends. Its ID and description leave the answer, the screen, the page and the browser's storage, and other words still save. Given back, it is as it was.
7. Access to **Closes** ends in the same way. The page says **Not shown to you** in its place, and **Opens** and the description still save. Given back, the date is as it was.
8. A new browser at phone width shows each exhibition's own page and cover.
9. An exhibition nobody gave this person and one that never existed give the same screen and the same answer, and neither is listed.
10. It signs out, which leaves no draft in that browser and doesn't end the other browser's session.

In the second, two people with their own sign-ins choose different artists for one exhibition. The first person's page is loaded again while their lists can't be read, so nothing can name either artist. Only three things are arranged in the browser: the lists that can't be read, when each competing save arrives, and agreeing to leave the page. Every answer comes from the real server and PostgreSQL.

1. **Refused.** The first person's own choice is withdrawn, and they choose it by keyboard before anything can say so. The save is refused, nothing is stored and it is never called saved. Opened again, it is still unsaved and still refused. Given back, **Try again** saves it.
2. **Hidden.** At 390 pixels wide, both artists are withdrawn. Their names and IDs leave the screen, the page's markup, the preview and the tab's storage. Nothing is sent, and the other person's choice stays in the draft. Other words still save beside it.
3. **Opened again** after the server and PostgreSQL restart, in the same browser and in a new one, the artist is still hidden and its list is `denied`. Given back, it is as it was left.

**What a browser already knows is not a disclosure.** In step 1 the refused ID stays in that tab's storage and in the page's markup, because it is the person's own unsaved choice. It isn't shown, and the server never repeats it. For the rest, the check reads every answer the server gives that person, in both their browsers. No answer to anything asked after artists are withdrawn has their ID or name. An artist this person was never given is in no answer at all, even while the draft names it.

In the third, two people choose covers for one exhibition by keyboard, each at their own Workbench, and the server process is killed during a save. Requests and answers are only noted, never changed. The kills are real, and at a known point:

- **Before the commit.** The save waits for a lock in PostgreSQL. The server is paused, PostgreSQL finishes the save and waits to be told to commit, and the server is killed. The database rolls back.
- **After the commit, before the answer.** The server is started with a few extra lines that kill its own process as it begins to answer a save. They are in the check, not in the server.

| What happens | What is stored | What the person sees |
| --- | --- | --- |
| Both choose at once | The first to arrive. The other choice only after its owner settles it, as a new operation | **Cover image has two values**, with the keyboard still in the field |
| Killed before the commit, page left open | Nothing. Then one edit, when the page repeats the request by itself | **No answer from the server**, then **Saved** |
| Killed after the commit, page left open | One edit. The repeat gets that edit's revision and adds nothing | The same |
| Killed before the commit, the person leaves the page, and the other one chooses | Only the other person's | Opened again, both values. Keeping theirs sends nothing |
| Killed after the commit, the person leaves the page, and the other one replaces the cover | Both edits, in order. The repeat adds nothing | Opened again, the other person's cover. **Nothing says that theirs was stored first and then replaced** |

**Leaving means going to another address in the same tab and coming back.** Unsent work is kept in the tab, so closing the tab loses it, and this check doesn't cover that. After a kill following the commit, the edit is stored even then.

Each repeat has the same operation ID, base revision and body, and stops at the first answer. The word beside the title and every message are watched throughout, and never say **Saved** before that answer. At the end the server and PostgreSQL restart, and both people and a new browser see the same cover.

In the fourth, one tab is shared. A person’s artist choice and new description are refused, so only that tab has them. They cancel signing out, which loses nothing, then sign out:

1. Nothing of the exhibition is left in any frame’s markup, any control, or any storage, and the draft answers `401`.
2. Someone else signs in at the same address. They get **No access**. No answer to anything asked from the moment of signing out, and nothing on the page, has the first person’s words, choice or stored draft.
3. The first person signs in again. The draft is as it was stored, the refused work is gone, and nothing was sent after signing out. The artist given back is only a name in the list.

It first runs a browser that quietly keeps what it is told to remove, and requires that the checks find it. **Every answer is read to its end.** The check stands between the browser and the server to do so, and passes each one on unchanged, because the browser forgets an answer that the page didn’t wait for. One that can’t be read fails the check within five seconds. The answer to signing out is read for the same words.

### Two people, one description

[`browser/text.check.ts`](browser/text.check.ts) is a file of its own, with three more journeys. It shares the copy in `.wiblet-local/journey/`, so the files must not run at the same time: `node --test --test-concurrency=1 apps/server/browser/*.check.ts`. Two people sign in at their own Workbench and edit one exhibition. What the page does is in the [admin guide](../admin/README.md#writing-a-description-together). The date undo journey selects all with Playwright’s `ControlOrMeta+a` before typing, and checks the replacement before pressing Enter. On Linux this is Ctrl+A; on a Mac Ctrl+A moves the caret to the start, which can leave the old date after the new one instead. The journey must exercise native keyboard behaviour and assert every resulting stored edit, rather than substituting a value at the server.

| What happens | What is stored | What they see |
| --- | --- | --- |
| Both write in different places at the same moment, then both add at one place | One edit each. The second save is refused as out of date, and goes again with both people’s words | The same text on both pages, with the caret where that person was typing |
| The server and PostgreSQL stop before either save lands, and both go on writing | One edit each, after the restart | **No answer from the server**, then the same text |
| The server is killed after a commit and before its answer, PostgreSQL stops, and both write more | The committed edit once, then one each. The repeat is the same request | Nothing says **Saved** before an answer. No word is doubled |
| Both change the same word | Only the first. Keeping it sends nothing | **Description has two values**, settled by keyboard |
| Everything restarts, and a browser that never knew any of it opens the exhibition | Nothing new. Every stored edit is one operation that a page sent | The same text in all three |
| The right to save ends while a save is on its way | Nothing. The words are in no answer the server gives the other person | The refused words, to copy, beside what the draft has. When the right to read ends too, nothing of the draft or of those words is left in the page, its frames or the tab’s storage, and opening it again brings none back |
| One person undoes a date that the other changed: at the same moment, and then after their page had shown it | The newer date stays. Then the older one, once that person chooses it | **Opens has two values**, by keyboard, saying that nothing was undone |

One save is kept back in the browser until the right to save has gone, then passed on as it was. Nothing else is arranged there. It doesn’t cover typing seen letter by letter, which G1 doesn’t have, more than two writers, other browsers, or a person using a screen reader.
### One picture, framed in one exhibition

[`browser/crop.check.ts`](browser/crop.check.ts) shares that copy too, so the same rule holds: one file at a time.

Two exhibitions use the same picture with the same description. One is framed with the keyboard alone.

1. Its draft gains the crop and changes in nothing else. The other exhibition's stored edits, the answer the server gives for it and its drawn page are the same, byte for byte. So is every shared picture's row.
2. A crop with a fraction is `invalid`, and the title sent with it isn't stored.
3. It holds after a reload, after the server and PostgreSQL restart, and in a new browser at 390 pixels wide, where the frame fits the screen and the sliders show the same numbers.
4. **Reset framing** leaves the draft's content as it was before.

It doesn't publish, because this server has no releases yet. Restarting means stopping both properly, not a crash.

`browser/agents.check.ts` runs with it. An owner lets an agent in from the Workbench, and the real MCP program, started from the settings on that screen, saves with that token. A page that was open all along shows the change without a reload. The owner ends the agent, its next call is refused and nothing is stored, and **Who did what** lists all four steps. Someone who doesn’t own the site is offered none of it. It keeps its own copy in `.wiblet-local/agents/`, so it can run beside the journeys.

`browser/phone-controls.check.ts` tries [the example runner](../../tools/phone-controls/README.md) on made-up pages. It needs no server.

A check that signs in often uses `signIn` from `test/installation-kit.ts` and not the form, because one address may try only three times without a pause. The container rehearsal clears `WIBLET_SOURCE`, so that your own `.env` doesn’t reach it.

The journeys keep theirs in `.wiblet-local/journey/`. Neither touches yours. Runs add synthetic records. Set `WIBLET_SHOTS` to a folder to keep pictures. Playwright is not a dependency yet, so point at an existing copy.

It does not cover power loss, a crash of PostgreSQL itself, a network that drops only some traffic, other browsers, screen readers, or whether someone new understands the screen.

`test/project.test.ts` copies the gallery project, breaks it in one way at a time and reads what the commands say. It needs neither Docker nor a network.

`test/sessions.test.ts` signs people in and out of an installation, ends their sessions with the real command and reads the record as its owner.

`test/prepare.test.ts` tries every way two volumes can fail to match, with folders. `test/claim.test.ts`, `test/inventory.test.ts`, `test/import.test.ts` and `test/colleague.test.ts` each start from a new, empty database.

`pnpm test:container` follows the Docker path from nothing, in Chromium at phone width. Build the images first. It never pulls, checks that nothing reaches the internet, starts three stages and looks at each as a stranger and as the owner, cuts a first start short, and takes away or swaps each volume. It also updates the site to a newer version of its project while an entry is open. At that width an entry opens on its page, so it brings the fields up first. It uses two Compose projects of its own, `wiblet-rehearsal` and `wiblet-rehearsal-spare`, and removes them. Then `browser/first-launch.rehearsal.ts` makes a new site and brings in a private repository over the same addresses, and looks for what each container can reach and for any trace of a key. It has a Compose project of its own too.

`browser/first-launch.check.ts` goes through the first launch in Chromium, against the real server and a made-up private repository on this computer: from Git with a key, a new site after skipping Git, and the example.

`browser/source-to-test.check.ts` follows [From your code to the test site](../../docs/change-a-site.md#from-your-code-to-the-test-site): a new site, publishing turned on, a line added to its code, brought in, seen in the drafts, reviewed and published. It asks the test site what a visitor gets after looking, after bringing in and after publishing. The first release goes out with code that is newer than publishing itself, because an empty stage keeps the design it was set up with. The site’s folder is `projects/source-check-<process>`, which it removes.

`browser/collections.check.ts` imports [Quarry Steps](../../projects/quarry-steps/README.md), which has no artists. Its owner makes Artist, links it, adds one and picks it in two exhibitions, publishes both pages, corrects the name and publishes that, and brings the first release back. It loses the answer to one change to the structure. The owner puts a field away, publishes one page without it, and brings it back with what was in it. A second person sees a rename and a new field while they work, on a phone. Last it stops management and reads the pages as a visitor.

`browser/documents.check.ts` checks that opening a document after uploading it gives keyboard focus to its named heading. The browser check waits for the focused element itself without relaxing the installed Workbench’s script policy.

`browser/pictures.check.ts` adds pictures from files on an imported site: a wide one that has to be made smaller, a photograph on its side with a place in its details, an SVG with a script in it and a program with a picture’s name, with one answer lost on its way. It corrects the words, chooses the picture in two exhibitions by keyboard, replaces it in one of them, and has a colleague add one from inside an exhibition at phone width. Last it adds a drawing with a picture inside it, and opens a hostile one as the public site would send it. It uses the tests’ own copy too.

The concurrent correction check holds the successful rename response for that picture while the editor types a credit and a colleague saves a description against the returned revision. The editor then receives the real response and must preserve both edits. Keep list polling outside that interception. Otherwise the poll can start the second edit after the editor has finished saving. Run `node --test apps/server/test/picture-rename.test.ts` to check the ordering without starting a service.

`browser/pages.check.ts` imports [Quarry Steps](../../projects/quarry-steps/README.md) and changes the site itself. Its owner corrects the front page, makes a page, changes its template and puts it in the menu, changes the phone number and a colour once, publishes it all and reads every page as a visitor. Then they take the page away again, which a menu that still leads there stops, and bring the release with it back. A second person may only read. Last it looks at the pages of [Ninefold Yard](../../projects/gallery/README.md), which are in its code.

`browser/full-screen.check.ts` opens the full screen preview of [Quarry Steps](../../projects/quarry-steps/README.md) from the editor and follows it while the draft changes: letters typed in the other tab, a change saved elsewhere, a page that moves or goes, a template that stops, a server that doesn’t answer. It publishes the draft and compares six pages with the ones visitors get, word by word and place by place, at 1440 and 390 pixels. Then it edits there: a title, a picture, the phone number and an exhibition’s date are changed on the page and read back from the draft, two people’s values are asked about, and no position changes when editing begins. The page’s fields come up beside it and follow it, both ways, and a menu, the site’s details and a page in the site’s code are gone through there. A second person may read less, change one page only, and then read less again. It uses the tests’ own copy too.

`browser/site-code.check.ts` tries [the wall in the browser](../admin/README.md#where-the-sites-code-runs), as an owner who may publish alone. The site’s code is swapped on its way to the browser for one that wants the session, storage, the admin’s page, the network, other scripts and another address, and that lies about what it was asked. The same is tried from the frame and from a worker of its own there, so it shows what the policy holds by itself. Then a page never ends, and the admin types, saves and gets its preview back. Then the frame can’t be made at all: the fields open and save, and the page comes in its place once it can. It also prints how long typing takes to show.

`browser/sessions.check.ts` ends a colleague’s sessions while their Workbench is open, which closes it and leaves nothing of the exhibition in that tab, and reads **Who signed in and out** as the owner, at phone width too. It also loses the answer to a real creation, and **Try again** finds the one that was made. Last, the owner’s own name, a refused password and their other sessions, from a phone. It uses the tests’ own copy, so don’t run it beside `pnpm test:server`.

`browser/stages.check.ts` has an owner work with three stages: the sites, the program for whole copies and the server are all real.

1. The first release goes to Test site, and from there to an empty Production exactly as it was.
2. A date is corrected on Production while Test site goes on with another date and a new room. Releases then says that one of the two changes needs a choice.
3. A colleague compares the two on a phone, and loses the right to prepare for Production. The comparison leaves the screen without a reload.
4. The owner keeps Production’s date, opens the whole copy in a window of its own and publishes. That window closes to everyone. Test site opens from Wiblet, and a stranger is turned away.
5. Production’s release goes back to Test site. The next change gets a copy for each, one approval for both, and is published on one before the other.
6. A field chosen on the page at 390 pixels is still the one, on the same page, after the window grew to a desktop and shrank again.

It uses the tests’ own copy too. **It has not been run where it was written,** because no browser could be started there. Its first five parts were gone through on the same real server with a small stand-in for a browser, which has no layout, focus or windows of its own.

`browser/setup.check.ts` follows [Set up Wiblet](../../docs/setup.md) from an empty database with the documented commands, in Chromium. It keeps its own copy in `.wiblet-local/setup-check/` and deletes that copy and its volume before and after. It gives the preview time to pass a press on, as a loaded computer needs.

## Not done

- **Before any real use:** HTTPS and `Secure` cookies, passkeys or a second factor, recovery for whoever claimed the installation, suspending someone for a while, a record of refused sign-ins, backups and database upgrades. The [identity guide](../../docs/architecture/16-identity.md#sign-in-recovery-and-removal) requires these.
- **Rate limits** are kept in memory, so a restart clears them, and they count per address, not per account. Asking who is signed in isn't counted, because every open Workbench asks every few seconds.
- **Wiblet’s own icons:** the page of the admin names the ones for the tab and for a list of apps, and `GET /workbench/brand/<folder>/<file>` gives them out, from [the brand’s folder](../admin/src/brand/NOTICE.md) as it was when the server started. That needs no session, because the sign-in screen shows them too. A browser may keep one for an hour. Only that page’s policy lets a browser read the list of app icons.
- **Script policy:** the preview is an inline frame with its own inline script, so the page's policy has to allow inline script. Nothing can be loaded from or sent to another origin.
- **The example starts with three drawings and two artists,** kept in the database. [Pictures can be added](#pictures), up to 1 MB each, and not removed. They have no revisions, and nothing limits how many someone adds. An artist can't be edited and has no page or draft. The local commands give one person all of them. The Workbench offers these lists and draws its page from them.
- **One site.** There is no way to share a single exhibition, delete one or limit how many a person creates, and the list has no pages. Every draft on the site counts as an exhibition. Publishing reaches only [the stages](../site/README.md) on this computer.
- **A session that ends mid-edit loses unsent work.** After 12 hours the next request gets `401`, and the Workbench clears what this browser kept. There is no warning first. Keeping it for the same person needs a decision about shared computers.
- **A lost sign-out answer** can leave the browser's cookie in place although the session has ended. The next request gets `401`.
