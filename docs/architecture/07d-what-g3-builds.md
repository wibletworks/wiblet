# 07d · What G3 builds, and in which order

Plan for [G3](../roadmap.md#g2g5--earn-the-next-capability), 25/12/2026. **Built so far: [piece 2](../../apps/bridge/README.md).** Rests on [the Bridge](07a-bridge-runtime.md), [secrets](07b-secrets.md), [the compiler](07c-compiler.md) and [the plugin system](02a-plugin-system.md). Read against `main` at `f716132`.

**A visitor sends a form, and it is never lost and never there twice.** Someone finds it in Wiblet and answers it. What an enquiry is comes from a plugin that anyone could have written from the guides.

Everything runs on one computer with made-up data. No mail or anything else really leaves it, and no secret is a real one.

## Forms

### In the page’s code

A developer writes a form where it goes, once, in the way that [the fields of a page](../editable-pages.md) are written. The names are settled when that way is on `main`.

```ts
const enquiry = form('enquiry', {
  to: 'forms.send',
  fields: { name: line('Your name'), from: email('Email'), message: long('Message'), day: date('Which day?') },
});
```

`name`, `from` and `message` have a column in the plugin’s table. `day` hasn’t, so it is kept [with its question](02a-plugin-system.md#tables). The form goes into the page as a whole, or in parts for markup of one’s own. It works without a script. An unknown target, a second form with the same name, or a kind of field that its column doesn’t take, is refused with the file and line.

**The address in the page is `/-/forms/enquiry/<digest>`,** on the site’s own address. [Today’s policy for pages](../../apps/site/src/serve.ts) forbids forms altogether, and has browsers hide which page a form came from. So a page with a form gets a policy of its own:

- It may send to its own address, and to those the project lists.
- It tells its own site, and nobody else, where a request came from. **Live takes a form only from the site itself,** and refuses one that another site had someone’s browser send, or that doesn’t say.

**A new `<form>` that sends somewhere else stops the copy,** unless the project lists that address. Otherwise a visitor would write into nothing. One that was there already is said and doesn’t stop anything, [as with other findings](08a-stages.md#findings-and-reports).

### Sending one

| It is | The visitor gets |
| --- | --- |
| Right | A page that says it was received. The site’s own, if the form names one |
| Not filled in right | The form again, with what they wrote and what to correct beside each field |
| Not possible, or no answer in five seconds | A page that says **we can’t confirm that it was received**, with what they wrote and a button to try again |

These come from the Bridge, are kept by no browser and work without a script. The last two carry [the same key](07a-bridge-runtime.md#something-is-taken-once), so trying again never makes a second one.

“Received” is [an address of its own](07a-bridge-runtime.md#something-is-taken-once), so loading it again sends nothing.

**The same words twice from the first page,** which everyone gets alike and so has no key of its own: both are kept, and the second says **Maybe the same as** the first. Throwing one away could lose a real one. “Never there twice” is a promise for one attempt, and this is two.

**Too much:** 32 KB in all and 5,000 characters in a field are the most. Files are refused, with words that say so, and nothing is kept of them.

**A flood doesn’t close the form,** or one person could shut it for everyone. After five in a minute from one address, where addresses [can be told apart](07a-bridge-runtime.md#limits), or sixty for the whole form, the rest is still taken, but set aside.

- **Set aside in a rush** is a list of its own with a number beside it, because a real one can be in there. It is kept as long as any other. If [its share of the room](07a-bridge-runtime.md#room) is full, further ones in a rush get “we can’t confirm”, and aren’t taken. Those that come at a normal pace still are.
- **What fills in a field that people don’t see** is spam, and is kept for a month or until its share is full. **Nothing else that was confirmed is ever pushed out.**

**While the admin is away,** a form closes within thirty seconds, unless an owner named it as low-risk.

### Enquiries

Under **Enquiries** in the admin: New, Open, Handled, Spam. Someone can move one between these, write a note, export or delete it. The stage stands beside each one that isn’t from Production.

**Received means kept, not sent.** There is no mail in this version. A number beside **Enquiries** says how many are new.

Forms is a package in `plugins/forms`. It is tried as anyone’s would be: copied out of this repository, installed from its folder, with no import of anything here. **If it needs a change to Wiblet that another plugin couldn’t use, that is a failure.**

## Order of work

Each is merged by itself after an independent review, and leaves `main` usable.

| | Piece | Shows |
| --- | --- | --- |
| 1 | **The server’s wall around a site’s code.** Loading, checking and drawing in a process for each call, with Docker in a service without a network. One call for a copy | A page can’t read Wiblet’s passwords or start anything. It stands without the rest. [Built for releases](../../internal/publishing/README.md#where-it-runs). `check`, `import` and `update` are to join |
| 2 | **The Bridge has a live side:** Live, Keeper and their database beside the pages. Paired, with a policy, and nothing open. [Built](../../apps/bridge/README.md) | Pages go on, whatever is wrong with the rest. An emptied database is noticed |
| 3 | **Taking something once, jobs** with their timer and **Unknown,** and **backup** with a lost Bridge. With made-up forms, as `apps/intake` has now, which then goes | Cases A to F. What can be missing after a loss, measured |
| 4 | **Secrets.** Needs 5 before a real one is typed | A value can’t be read back, moved or left out |
| 5 | **The browser’s wall around a site’s code** | A page can’t act as the person who looks at it |
| 6 | **Plugins:** look, install, turn on and off, update, remove. Declared tables and operations, rights, Wiblet’s own screens | What a plugin can’t do. No code yet |
| 7 | **What a build holds,** its check with the Bridge, and **forms** in a page’s code. The Forms plugin | The first enquiry, from a page to an answer |
| 8 | **Components and packages** | A developer builds as usual |
| 9 | **The site’s own tables, server functions and live parts** | Someone who knows nothing of the Bridge gets a live part working |
| 10 | **Jobs of plugins and of the site, caught mail, and the draft preview that runs it all** | Development really runs. A draft does nothing by itself |
| 11 | **Scripts for visitors** from `'use client'` | Their weight, and the page without them |
| 12 | **A plugin’s field, its own screen, and its own code** in the sealed engine, if the owner says yes to that package | Broken and hostile plugins |
| 13 | **Someone else’s plugin,** evidence, timings | The guides are enough |

8 waits for [the owner’s word](#questions-for-the-owner), and with it the way that 9 and 11 are written. **G3’s own gate needs 1 to 7, 12 without the engine, and 13.** The rest is what the owner asked for beyond it.

**Not before the owner says so:** website accounts and a bookings plugin. They are the second test of the design, and would come after 12.

**Moving an installation over (piece 2):**

| It has | After the update |
| --- | --- |
| Docker | `docker compose build` and `docker compose up -d`, as for any update. The page services keep their names, ports and volumes, and stay as closed off as they are. New for each stage: a container for Live and a volume that only it has. New for all: the Bridge’s database and its volume, Keeper, and with piece 1 the service that draws |
| Node | The same commands and addresses. `wiblet site` looks after its stage’s live side, and the first of them starts Keeper and the Bridge’s database, with a lock so that two don’t. They go on until the last of these sites stops. Stopping the admin with Ctrl+C stops nothing of this, so forms go on. `wiblet site copies` has none of it, because [a copy is only pages](08a-stages.md#a-copy-for-a-limited-time) |
| A site program that still runs the old version | It keeps serving. What is live waits until it is started again, and the screen says that |
| Receipts from trying `apps/intake` | They stay in the admin’s database as they are. They were made up, and nothing reads them |

No table is altered.

## Budgets

Set before any code, on the kind of computer G2 was measured on. A miss is reported as one.

| Wait | Budget, 95th |
| --- | --- |
| A page without anything live, with Live or the database stopped, hanging or flooded | As now: 5 ms, and 50 ms for the first after a start |
| A page with a live part | 100 ms. After 500 ms its fallback |
| Pressing **Send** to the answer | 100 ms |
| Fifty at once | 500 ms, and every confirmed one is there |
| Sent to seen in the admin | 10 s |
| **Enquiries** with 10,000 in it | 500 ms |
| Drawing a release behind the wall | 800 pages still go out in one copy, and a small site takes no more than a fifth of a second longer |
| Typing to preview, on a page with a live part | 50 ms, as now. The live part may follow later |
| Looking at a plugin | 1 s |
| Typing to preview, with the page in a frame of its own | 50 ms, as now |

| Weight | Budget |
| --- | --- |
| What a form adds to a page | 5 KB of HTML and no script |
| React for a page with an island | 60 KB, compressed, once for the whole site. A page without one gets none |
| One stage’s Bridge with nothing to do | 200 MB for Pages and Live together, and 60 MB more for Code |
| The Bridge’s database and Keeper with nothing to do | 160 MB, for all stages |

## What has to be shown

| Case | How |
| --- | --- |
| A to F in [07](07-bridge.md#scope-and-proof) | With real processes, killed at each step. In B, “one management record” is the sealed copy, because the enquiry itself has one home |
| Pages go on | Live killed, hung and flooded. The database stopped, full and gone. Pages asked for all the while |
| Taken once | An answer that is late, lost, or asked for again after the record was deleted. The same key with other words |
| A lost Bridge | At a random moment, with forms coming in, many times. What is back is compared with what was confirmed. Rows 1, 2, 5, 6 and 7 of [31](31-recovery.md#when-the-bridge-is-lost) |
| An older admin | Its database put back from an earlier copy, with a re-pairing since |
| Nothing starts over | The database’s volume emptied, or put back from an earlier day, with the folder still there. And the other way round. Closed, said, and the copies kept |
| A line that hides | Two transactions that finish in the other order, while the admin copies. A table made, altered and emptied after the last full copy, then a loss |
| Clocks | The admin’s five minutes off, a computer that slept, one that started again, and a clock put back |
| A flood | A hundred a minute, with real ones among them. Every confirmed one is there afterwards |
| Out of its transaction | A read that sends `COMMIT` and then deletes. A login that lifts its own limit |
| From another site | A form there that sends to ours. One that doesn’t say where it is from. The confirmation loaded again |
| Another installation | It can’t claim, read or change anything. Nor can a copied request |
| Three stages | The same form and key on each. No read across, by any login. The same release on two |
| Development really runs | A shared key and a separate one. Drawing a page a thousand times does nothing. An agent’s change does nothing. A live send from a draft asks first |
| Secrets | [Its own list](07b-secrets.md#what-has-to-be-shown) |
| The wall on the server | A page that tries the environment, a file, a program, an import put together while running, the console’s way to a socket, an endless loop and all the memory. A call to a local port, with Docker. With Node, each way out that we know |
| The wall in the browser | A page that tries to publish, to read the session or what is typed, as an owner, and one that never ends |
| Tables | Each kind of change, killed halfway, with the old release live. One refused on Test never reaches Production |
| An old installation | Moves over with Node and with Docker, with its releases, visits, addresses and people |
| Old page, new plugin | A submission from before an update, sent twice after it, is there once |
| Plugin rules | Too few rights, a wrong version, changed bytes, a missing part, a missing plugin that another needs, more rights in an update: each refused before anything changes |
| Plugin limits | Every way out of the table in [02a](02a-plugin-system.md#a-plugins-own-code) tried by a plugin that wants out |
| An update that doesn’t fit | Forms 2, whose form asks for something else, while a page with the old one is live. Refused |
| Off in the middle | While someone types on a plugin’s own screen, and while forms come in |
| `studio.credit`, as in [02](02-plugins.md#acceptance-cases) | Off, the title can still be changed and the credit only read. Its own editor crashes, and the plain one is there |
| Restyled and moved | Another look for the form, in another site, then all of it in a second installation. Then without the plugin |
| Sorting and deleting | Spam apart, files refused, one deleted for good, and gone from the copies when they run out |
| Who may | Every operation as owner, picked reader, editor, agent and nobody, over HTTP and on the screen |
| Without a mouse or a script | Sending, correcting and trying again. Reading and answering an enquiry by keyboard |
| Someone else’s plugin | An agent that knows nothing of this repository builds one from the guides alone. What it had to guess is a fault in the guides |

An automated check doesn’t stand in for a person. **A new developer** has to build a small plugin from the guides, and **someone who runs a site** has to find and answer an enquiry.

**Where this differs from [the gate in the roadmap](../roadmap.md):**

| The gate says | Here |
| --- | --- |
| Turn Forms’ own screen off in the middle of a task | Forms has none, because Wiblet’s is enough. A test plugin with a screen of its own stands in |
| Restore the combination on another host | A second installation on the same computer. Nothing may leave it |
| Editor checks include that a thread of comments goes on | Not in G3. Wiblet has no comments on drafts yet |

**Stop, and say so in the roadmap,** if something confirmed is gone, one thing shows up twice, anything crosses from one stage to another, a fault in the back end stops a page, a secret turns up anywhere, a draft causes something real without a person, Forms needs a change only it can use, a plugin gets at what it wasn’t allowed, or it can’t be done by keyboard.

## Questions for the owner

**These decide what gets built, or can’t easily be changed later:**

| Question | Suggestion |
| --- | --- |
| [How a site is written](07c-compiler.md#as-usual) | React with TypeScript, as decided on 23/12, with today’s plain way kept for good. Not Astro or Next.js underneath, because neither can draw a page at every letter in the editor. It costs something: [a few things work differently](07c-compiler.md#what-isnt-like-other-react-projects) than in other React projects, and most ready-made UI kits don’t fit |
| [A new package for plugins’ code](02a-plugin-system.md#a-plugins-own-code), `quickjs-emscripten`, free and open | Yes. Without it a plugin can only do what it can declare |
| Website accounts and a bookings plugin as the second test | Yes, after forms |

**About forms:**

| Question | Suggestion |
| --- | --- |
| Who may read an enquiry? | Owners, and people an owner picks. Being an editor isn’t enough |
| How long is it kept? | A year after it was handled, spam a month, and nothing for ever: one that nobody handles, two years. An owner can set another time for each form |
| Files with a form? | Not in the first version. Taking them safely needs a program that checks them |
| Something about privacy under every form? | Yes. A form doesn’t go live without a line that says what happens with it, or a link to a page that does |
| May an enquiry form go on while the admin is away, and for how long? | Yes, for an hour. That covers a restart or an update |

## Not in G3

Accounts and bookings before the owner’s word, real mail and any real service, the Bridge on another host, an edge, a second Bridge as standby, PostgreSQL’s own log as a backup, files from visitors, plugins from a registry, and paid ones. [07a](07a-bridge-runtime.md) and [02a](02a-plugin-system.md) say how most of them fit.

## What the reviews changed

**A first, smaller plan** had an independent review. It found a slow answer that made one enquiry two, records that finish in another order than they began, an older admin database, submissions left behind by a new pairing, names without their answer, and a disk that fills. Then the owner widened the job, and records got one home on the Bridge, so most of what could go wrong in a handover is gone.

**This design** had two, one for what loses or leaks, and one for the compiler and plugins. They tried parts of it. The largest corrections:

| Found | Now |
| --- | --- |
| A backup without tables that were made after it, and a line that could hide | [The journal has changes to tables, and copies go by snapshot](07a-bridge-runtime.md#backup) |
| An emptied database looked healthy | [Three places know its name](07a-bridge-runtime.md#pairing) |
| Pages, Live and Code in one container are no wall | [A container each](07a-bridge-runtime.md#the-parts), and what Node can’t hold is said |
| Pairing again made every secret useless | [The pairing isn’t sealed in](07b-secrets.md#how-a-value-is-sealed) |
| A site’s code runs in the admin’s own page, with the person’s rights | [A wall in the browser too](07c-compiler.md#the-two-walls), before secrets and plugins |
| A plugin could bring server code as part of the site’s | [Refused](02a-plugin-system.md#on-the-site) |
| Loading the confirmation again sent it again. A flood shut the form | [Above](#sending-one) |
| Test had to have run “exactly that change” | [Numbered steps](07c-compiler.md#changes-to-tables) |
| Forms couldn’t be written in its own plugin file | [All of it is there](02a-plugin-system.md#a-package) |

**A third** went over those corrections and found fourteen more things in them. The largest: nobody could make a full copy or a plugin’s tables, which [Keeper](07a-bridge-runtime.md#the-parts) does now. A flood could push out a real enquiry. A code’s process could speak as the page server. And a restored admin could still open yesterday’s list.
