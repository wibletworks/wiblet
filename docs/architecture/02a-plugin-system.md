# 02a · The plugin system

**Authority on installation and upgrade.** Follow [Full Owner and Never expires](../specification.md#full-owner-and-never-expires). Register the typed MCP equivalent of every owner operation when its plugin becomes available. Existing Full Owner agents acquire parity immediately. Keep granular scopes unchanged. A plugin’s own service identity gains no owner privileges.

Design for [G3](07d-what-g3-builds.md) and after, 25/12/2026. **Only [offline package inspection](#offline-package-inspection) is built.** Makes [02 · Plugins](02-plugins.md) concrete, now that [the Bridge](07a-bridge-runtime.md) is where a site’s back end runs. [03](03-composition.md), [13](13-operations.md), [14](14-services.md) and [20](20-distribution.md) stay the wider picture. All of it is proposed, but where it says otherwise.

**A plugin says what it brings. Wiblet makes the tables, the screens and the checks from that, and runs the plugin’s own code only where it can’t reach anything else.**

## Where each piece goes

| Piece | Where |
| --- | --- |
| Tables, operations, jobs, secrets, its own code | The Bridge, for each stage |
| Its screens and settings | The admin, which asks the Bridge |
| Parts of a page: markup, a form, a live part | The site’s own code. A developer imports them, and [the compiler](07c-compiler.md) builds them in |
| Fields for collections | The admin |

**No plugin code runs in the admin’s server.** That server holds the drafts, the people and the right to publish. A plugin that wants to change content asks for an ordinary operation of the admin, as the person at the screen.

## A package

A folder with `plugin.json`, from this computer. No registry, account or network.

```json
{
  "id": "forms", "publisher": "wiblet-works", "version": "1.0.0", "contract": 1,
  "name": "Forms", "says": "Keeps what visitors send with a form, and shows it to whom you choose.",
  "needs": [],
  "tables": {
    "enquiry": {
      "columns": {
        "form": "form", "name": "text?", "from": "email?", "message": "long?", "more": "answers",
        "state": ["new", "open", "handled", "spam"], "note": "long?", "like": "enquiry?"
      },
      "personal": ["name", "from", "message", "more", "note"],
      "list": ["name", "message", "form"],
      "keep": [ { "in": "handled", "days": 365 }, { "in": "spam", "days": 30 }, { "in": ["new", "open"], "days": 730 } ]
    }
  },
  "operations": {
    "send":   { "by": "visitor", "do": "add", "to": "enquiry", "from": "form",
                "spam": { "trap": true, "then": { "state": "spam" } }, "same": { "days": 1, "as": "like" } },
    "read":   { "by": "read",   "do": "list", "of": "enquiry" },
    "sort":   { "by": "handle", "do": "move", "in": "enquiry", "to": ["new", "open", "handled", "spam"] },
    "note":   { "by": "handle", "do": "set",  "in": "enquiry", "columns": ["note"] },
    "export": { "by": "export", "do": "export", "of": "enquiry" },
    "delete": { "by": "delete", "do": "delete", "from": "enquiry" }
  },
  "rights": { "read": "Read enquiries", "handle": "Sort them and write notes", "export": "Take them out as a file", "delete": "Delete them for good" },
  "site": "site/", "guides": ["guides/use.md", "guides/build.md"]
}
```

**This is all of Forms,** as [07d](07d-what-g3-builds.md#forms) wants it, and it has no code. The names are provisional until a second plugin that is quite different has been built with them.

| In it | Rule |
| --- | --- |
| `needs` | Other plugins, by publisher, ID and versions. A missing one, or one that they need, stops the install before anything changes. No circles |
| `tables` | [Below](#tables) |
| `operations` | [Below](#operations). Most need no code |
| `rights` | What an owner can give to people |
| `settings` | Fields like a collection’s, one value for each stage. They count at once, not with a release |
| `secrets`, `addresses` | [Secrets](07b-secrets.md), how to try each and how a test key looks, and every address it may call. No wildcards |
| `jobs`, `on` | What it does at set times, and [after something happened](#operations) |
| `messages` | An address for a service’s messages, and how one is checked |
| `fields` | [Kinds of field](#in-the-admin) for collections |
| `examples` | Invented rows |
| `code` | One file of JavaScript, if it has any |
| `screens` | Its own pages for the admin, if Wiblet’s aren’t enough |
| `site` | Source for the site’s developer |
| `guides` | One for people who use it, one for developers. Without them it isn’t complete |

## Offline package inspection

[inspectPlugin](../../apps/server/src/plugin-package.ts) reads a stationary local folder with ordinary read access. Give it a private copy under a trusted parent that nobody can change during inspection. It writes nothing, imports nothing from the folder and contacts no service. It checks the identity, contract, guides, site path and dependency list in the example above. For tables and operations it checks names and object shape only. The meaning of those declarations and permission to use them still need separate checks.

These limits are provisional for Forms.

- Up to 256 entries, eight folders deep. Use ordinary files without links and distinct names even ignoring case. Start with an ASCII letter, digit or underscore. Dots and hyphens are also allowed inside names of up to 100 characters. No trailing dot.
- Up to 64 KiB for UTF-8 `plugin.json`, 1 MiB per file and 4 MiB in all. Two different, nonempty UTF-8 Markdown guides are required. Unrecognised top-level declarations are refused.
- The digest covers the exact bytes, including the manifest, guides and unused files. Sort relative paths with `/` separators in ASCII order. Encode the list of pairs `[path, lowercase SHA-256 hex of bytes]` as compact UTF-8 JSON, then take its SHA-256 in lowercase hex. Empty folders do not count towards this digest.

For one proposed set, call `inspectPlugins(folders)` with at most 32 folders. It returns each package once, dependencies first. Give one folder per ID. Two publishers or versions for an ID, or different bytes for one version, stop inspection. This compares just the folders supplied. Checking against earlier releases will require the destination’s own history.

In this provisional check, a dependency in `needs` looks like `{"publisher":"wiblet-works","id":"messages","version":"1.0.0"}`. Use an exact three-part numeric version. Version ranges remain undecided. If a dependency is missing or incompatible, follow the chain in the error and supply the named publisher and version. For a cycle, remove the circular requirement in the source package and inspect the corrected set again.

Run `node --test apps/server/test/plugin-package.test.ts` from the root with Node 24. The [tests](../../apps/server/test/plugin-package.test.ts) make the example in a temporary folder and remove it afterwards. On refusal, correct the folder and inspect again. There is nothing to undo.

The intended path is ordinary publish to each stage’s independent Bridge. This helper has no CLI, installation, activation or stage state. The lifecycle below is still a proposal.

## From a folder to gone

| Step | What happens |
| --- | --- |
| **Look** | `wiblet plugin look <folder>` says what it brings, what it would see and call, what is missing and what would change. Nothing is kept |
| **Install** | The operator adds it. Its bytes are kept under their digest. It is off |
| **Turn on** | An owner sees the same list in the admin and allows it, for Development first if there is one, then for each stage. Its tables are made on that stage |
| **Settings, secrets, rights** | For each stage |
| **Update** | The same again: what is new, what it asks for in addition, what happens to its tables. More than before needs a new yes, and until then the old version goes on. Test before Production, if tables change. **It is compared with every form and operation that is still open on that stage,** and one that no longer takes what they send is refused until those have ended |
| **Turn off** | At once: its forms and operations are refused, its jobs stop, its screens go, its secrets can’t be used. **Its records stay,** and Wiblet’s own screen still shows them to whoever could read them |
| **Export** | Everything it keeps on a stage, as JSON and CSV, with what the columns mean. Also when it is off |
| **Remove** | Only when it is off, and no release that is live needs it. The records stay under its name |
| **Delete its records** | A step of its own, by name, for an owner, after a full copy |

- **The same version with other bytes is refused,** and an ID that another publisher’s plugin has here.
- **A page whose plugin is off** goes on. Its form says that nothing can be sent, and its live parts show their fallback.
- A release names the exact version of each plugin its code was built with. So the seven days in which an older form is still taken hold for an update too.
- **To another installation:** the package, the export and the release go along. Secrets, people’s rights and connections are set again there. Without the package, a release that needs it is refused before anything changes, and the records can still be read from the export.

## Tables

They are declared, and Wiblet makes them. **A plugin sends no commands that make or change tables.** That way Wiblet can show, export, back up, compare and delete what is in them without knowing the plugin.

- Column types: text, long text, whole number, money, yes or no, day, moment, length of time, one of a list, address, email, a file, a member, an entry of the site, a form, a row of its own tables, and **answers**: whatever else a site’s form asks, each with its question as it was then. That is how one table fits every site’s forms.
- Rules: has to be there, unique, one of a list, at least and at most, **may not overlap** (two bookings of one room), and **at most so many at once** (twelve in a class). The database enforces each.
- An index for searching words, in the site’s language.
- `personal` marks what is about a person. Keep it out of logs and inter-plugin messages. Apply the same field permissions and redaction to equivalent human and MCP reads. People with the right to read see it. It is what deleting someone looks for.
- `keep` says how long in each state. An owner confirms it before the first real record, and can set another time for each form.
- Every table has a number, a time and a version for each row. A change says which version it saw, and an older one is refused.
- [Changes](07c-compiler.md#changes-to-tables) follow the same rules as a site’s own tables.

## Operations

Each has one name, such as `forms.enquiry.handle`, one check and one place where it happens. The admin’s screens, HTTP and any code use it. There is no other way in.

| Kind | Runs | For example |
| --- | --- | --- |
| **Declared** | Wiblet, from the lines above. No code | Add from a form, set aside what looks like spam, point at one just like it, change columns, move from one state to another, list, count, export, delete |
| **With code** | [The plugin’s own code](#a-plugins-own-code) | Work out a price, find free times |

**Who may.** `by` is a right, `visitor`, `member`, or `service` for a message that a service signed. What a person may do is the overlap of what the plugin declared, what an owner allowed the plugin and which rights that person has for it on that stage. The admin knows people’s rights and says with each request who asks. The Bridge checks it against the plugin.

**Read or act,** as [the draft preview](07a-bridge-runtime.md#the-draft-preview-runs) needs. An act has a key, so that it counts once, and a line in the record of who did what.

**Scoped alpha agents** have no plugin access. Retain those refusal tests for existing keys. Add matching allowed and denied cases against current owner policy for Full Owner.

**One plugin and another.** `needs` lets a plugin call an operation that the other declared as open to plugins, and nothing else of it. An owner sees that line when turning it on. No plugin reads another’s tables, and the database wouldn’t let it.

**What it answers** is data, a short message, a file to download, such as a calendar entry, or an allowed address to go on to, such as a payment page.

**Something happened.** After an act is stored, others can hear of it: `on: { "bookings.booking.confirmed": "remind" }`. They get the row’s number and what the plugin declared as public about it. Wiblet’s own can be heard too: a release went live, an entry is gone, a member was deleted. It is a job like any other, so it comes at least once and never holds up the act.

## A plugin’s own code

**It runs in the Bridge, one process for each plugin and stage, and in a sealed engine inside that.** G3’s Forms needs none.

| So that it can’t | What holds it |
| --- | --- |
| Take the pages down | It shares no process with them. [Pages never waits without an end](07a-bridge-runtime.md#the-parts) |
| Stop another plugin or the forms | A process each, with a limit for memory, time and calls at once. One that keeps stopping is left off, and says so |
| Read files, the environment, other plugins, keys | The engine has none of these. There is nothing in it to call but what Live offers |
| Reach a network | The same. It asks Live, which calls [an allowed address](07a-bridge-runtime.md#which-key-a-stage-uses) for it |
| See a secret | [It asks for something to be done with one](07b-secrets.md#using-one-without-seeing-it) |
| Read or change others’ rows | Its queries run with [its own logins](07a-bridge-runtime.md#the-database), which PostgreSQL holds to its own schema |
| Change something while a page is only drawn | A read has a login that can’t write |

What Live offers it: queries and a transaction on its own tables, another plugin’s open operation, a secret to be used, an allowed address, mail, a job for later, a file, a signed link that works for one thing until a moment, the time, chance, and a line for the log.

**The sealed engine is the control that was missing.** A process of Node’s own can be kept from files, but the version we use has no limit for the network, and we have no proof that its other limits hold against code that sets out to break them. An engine that brings nothing along is another matter: QuickJS, built as WebAssembly, runs JavaScript with nothing around it. It works the same in Docker, on a Mac and without root. The way in is one package, [`quickjs-emscripten`](https://github.com/justjake/quickjs-emscripten) (MIT). **It isn’t among the repository’s packages, so it needs a yes first.**

| Instead of it | Why not |
| --- | --- |
| Node’s `vm` | Node itself says that it isn’t meant for this |
| A container for each plugin | Something would need the right to start containers, which is the right to do anything on that computer |
| `isolated-vm` | A native module that has to be built for each computer and version of Node |
| Cloudflare’s `workerd` | A second runtime, large, and it says itself that it needs another wall around it |

**A second wall around it:** with Docker its process is in [the container without a network](07a-bridge-runtime.md#the-parts), and Live ends a process that doesn’t answer in time, because the engine can’t always be interrupted, such as in the middle of a search with a bad pattern. Its memory grows and doesn’t shrink, so it is started afresh now and then.

It is slower than Node, by a lot for heavy arithmetic. For “which times are free” that doesn’t matter, and the database does the heavy part. Packages work in it if they are plain JavaScript and built in.

**Until it is there and has been attacked in tests, a plugin with code can’t be turned on.** [Trusted server code](../decisions/direction.md#consolidated-decisions--23122026) stays off as decided. The site’s own live code runs [without it](07c-compiler.md#what-runs-where), because the operator brings that in themselves. **So a plugin can’t come in that way:** [what it brings for the site](#on-the-site) may hold no server function, live part, table or secret.

## In the admin

**Wiblet draws a plugin’s tables by itself:** a list with states and filters, one record, its actions, who did what, export. In [the admin’s design](../../apps/admin/ui-guide.md), by keyboard and on a phone. That is enough for Forms, and it is what stays when anything else fails.

**A screen of its own,** if a plugin needs a calendar or a chart. It runs in a frame that has no origin, no network, no storage and no cookies. It can ask the admin around it, by message, for the plugin’s operations, as the person who looks at it. Each one is checked like any other. If it doesn’t answer within five seconds, or is turned off while someone uses it, Wiblet’s own screen takes its place with what was saved.

- **What someone is typing** it hands over as they type. So after a fault that text is there to copy. Without that, it can’t be got out of such a frame.
- **An endless loop** can stop the whole admin in a browser that runs both together. Opening one is noted first, so after loading the page again Wiblet’s own screen comes.
- **Its name stands around it, outside the frame.** Wiblet never asks for a password or a sign-in there, and says so.
- That it has no network is the browser’s promise, and some have gaps, such as for looking up names. A screen gets only what its operations give this person.

**A field for collections:** a kind made of one there is, such as a credit line of at most 120 characters. It needs no code and works in the editor, over HTTP and for agents. With the plugin off, its values stay and can only be read, and the rest of the entry goes on being edited. A plugin can bring an editor of its own for it, in the same kind of frame, and the plain one is there if that fails.

## On the site

`site/` has source that a developer imports, such as the form’s markup. `wiblet plugin add <folder>` copies it into the project under one name for importing, and notes its version and digest beside it. So `wiblet check` works on a computer without the installation, and importing notices if the two differ. It is shown when the project is brought in, and a developer can restyle or replace it. So a plugin’s look never comes between a designer and the page.

- **Only what draws a page.** The compiler refuses a server function, a live part’s body, a table or a secret from there. Those go through `operations` and `code`, behind [the wall](#a-plugins-own-code).
- A script for visitors is a right of its own that an owner allows, because it can do whatever a script on that page can.
- It is drawn where the site’s code is drawn, so [both walls there](07c-compiler.md#the-two-walls) come first.

A plugin puts nothing on a page by itself.

## Tried on paper

Six that differ. “Has” is in this design. The last column is what they need and it lacks.

| Plugin | Uses | Missing, and what happens with that |
| --- | --- | --- |
| **Forms** | A table with states, a form, rights, `keep`, Wiblet’s own screen | Files, until there is a check for them. **Can be built without code** |
| **Bookings** | May-not-overlap, at-most-so-many, lengths and moments in the site’s time zone, a hold that a job ends, a live part with free times, mail, a signed link to cancel, a member or a guest, a calendar as its own screen | A field in an entry that points at a bookable thing: added as the column type “an entry of the site”, the other way round. If that entry is taken off the site, its bookings stay and no new ones are taken. **Repeating bookings** aren’t in it |
| **A shop** | Money, “at least 0” on stock, reservations, a payment service’s signed messages, going on to its payment page, Unknown after no answer, live prices | **A visitor without an account who has a cart** needs a session of their own. Added to accounts as [a guest](07a-bridge-runtime.md#website-accounts). Invoices as PDF need an engine nobody has chosen. Tax is a subject of its own. **A form that leads on to another site** is stopped by some browsers under today’s policy for pages, so it has to go through a page of ours with a link. A price in a search result has to be the live one, so it can’t be drawn when publishing |
| **Pages for members** | Accounts, a right that ends, an operation that says whether this member may see this page | Pictures and files on such a page have public addresses today, by their bytes. **They need the same question,** so a release says [which are private](07c-compiler.md#what-a-build-holds). And one can’t export such a site as plain files |
| **Search** | A job when a release goes live, an index for words in its own table with the release’s number on each row, so that going back finds the old pages, a live part | **It has to read what is published.** Added: [public data](07c-compiler.md#what-a-build-holds) in a release, which never holds what is private |
| **Comments** | A table with states, a live part with a set time, limits, accounts or a name | Text from strangers on the site’s pages: a live part escapes everything, and nothing else gets in. Someone asks for theirs to be deleted: `personal` finds it, copies for a fortnight still have it, and the screen says that |

**What none of them can do, and this design doesn’t try:** change another plugin’s way of working, put a script on every page (an analytics service wants that), send to thousands of people (consent, bounces and unsubscribing are a subject of their own), or stay connected to a browser for live updates. The last three are said in the guide for plugin authors.

What the six changed: reading and acting are two things, `personal` and `keep` are part of a table, a link that works for one thing comes from Live, a guest is a kind of account, private files in a release, and public data in a release. **The interfaces aren’t settled by paper.** Forms settles the first part, and the second plugin the rest.

## Limits

- An owner who allows a plugin an address allows it to send there whatever it can see.
- A plugin’s markup on the site is the site’s code, with everything that a page can do.
- Nothing here says that a plugin is good or safe. It says what it can reach.
