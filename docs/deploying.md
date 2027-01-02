# Deploying a website

Developers push to the website’s git repository. You bring a commit into Wiblet when you want it, and from then on the admin and a private draft website both have it. When you’re happy with it, you publish it.

| | What it shows | What changes it |
| --- | --- | --- |
| **A developer’s computer** | Their own code, as they write it | Saving a file |
| **The admin and the draft website** | The commit that’s in Wiblet, with every change that nobody has published yet | Bringing in a commit, and editing |
| **The live website** | What was published | Publishing |

- **Code comes from git. Content stays in Wiblet.** A deploy never changes what people wrote, and publishing never needs a deploy.
- **The live website runs by itself.** It has its own copy of the code and the content, so it carries on when the admin is off, updating or broken.
- **A broken build can’t go live.** The live website starts the new build beside the one that’s running and has it draw every published page. Only then does it take over, with no gap for visitors.

## Set it up

You need a server with Docker, and three addresses with something in front that does the HTTPS, such as Coolify, Traefik, Caddy or a Cloudflare Tunnel:

| Address | Goes to | Such as |
| --- | --- | --- |
| The website | Port 4800 | `www.example.com` |
| The admin | Port 4700 | `admin.example.com` |
| The draft website | Port 4801, on the admin | `draft.example.com` |

This puts everything on one server. [The website and the admin can also have one each](two-servers.md), and [Coolify has files of its own](coolify.md).

Get Wiblet’s folder on the server:

```sh
git clone https://github.com/wibletworks/wiblet.git
cd wiblet
```

It has a `compose.yaml` that runs all of it, and backs it up every day. Put the settings in a file called `.env` beside it:

```sh
WIBLET_SITE_KEY=…                                # From: openssl rand -base64 32
WIBLET_ADDRESS=https://admin.example.com
WIBLET_SITE_ADDRESS=https://www.example.com
WIBLET_TEST_ADDRESS=https://draft.example.com
WIBLET_DATABASE_PASSWORD=…                       # From: openssl rand -hex 32
WIBLET_ADMIN_DATABASE_PASSWORD=…                 # Another one
```

Then start it, and read the admin’s log for the link that makes the first account:

```sh
docker compose up -d --build
docker compose logs admin
```

[The admin on a server](on-a-server.md) has the rest of its settings. Before you count on it, [copy the backups somewhere else](backups.md#copy-them-somewhere-else).

To try it on your own computer first, run `npm install` and then `npm run server` in Wiblet’s folder. That needs git and Node 24 but not Docker, and it keeps everything in `.wiblet/server`. The addresses are `http://localhost:4700`, `4800` and `4801`.

## Connect the repository

An owner opens **Settings**, **Repository** in the admin and gives the repository’s address. That’s the only step. Wiblet gets the newest commit, builds it, starts the draft website, and fills the admin with the website’s pages, collections and starting words. The screen shows how far it is. Visitors see nothing until you put it live.

- **A private repository** needs Wiblet’s key. The screen shows it, with a link to where GitHub takes it. Leave **Allow write access** off. The key can only read that one repository. Wiblet keeps checking for an hour, and carries on by itself once the key is there.
- **The branch** is the repository’s main one unless you say. **Repository** can change it later, and the folder and the repository’s address too.
- **The folder** is only for a website that isn’t at the top of its repository.

Commit `package-lock.json`, because Wiblet installs exactly what’s in it.

> **Building runs the repository’s code on your server.** Connect only one whose authors you trust. The build doesn’t get any of Wiblet’s settings, and packages can’t run install scripts. The draft website can only open its own files.

## Push, bring it in, publish it

1. **Push to the branch.** Wiblet looks for new commits every minute, and **Commits**, under **Publish**, lists them, marked **New in git**. Nothing else changes, unless an owner has [new commits come in by themselves](#have-new-commits-come-in-by-themselves). The very first one always does, when you connect the repository.
2. **Bring one in.** Press **Bring it in** beside a commit. If Wiblet has built it before, it says first which pages and fields the admin would gain or lose, and it’s there in seconds. Otherwise it’s built first: Wiblet installs the packages and runs `npm run build`. If that fails, the screen shows what it said, and everything stays as it was.
3. **Open the draft website** from the bottom of the menu. It always shows exactly what’s in the admin: the same commit, what’s published, and each draft as if it were published too, a second or two after someone changes it. A page that’s open there loads again by itself when it changes, for new words and for new code. If you’ve typed something on it, it stays as it is and offers a button for that. [Its plugins run too](plugins.md#try-a-plugin-before-its-live), with data of their own. A label in the corner says **Draft website**, and whether the page itself has a draft. It’s private, and [only people who are signed in to Wiblet, and your guests, see it](#who-sees-the-draft-website). If the code fails on something that’s live, the screen says which page. It doesn’t say so for a draft.
4. **Publish.** The **Publish** screen compares what’s in Wiblet with what’s live: the code, with its commits and what it does to the pages, and every page that has changes. One button puts all of it live, new code and its new pages in the same moment, and one undo takes all of it back. The first time, that’s the whole website at once. The code isn’t built again, so what you looked at is what visitors get. [More about publishing](using-the-admin.md#publish-everything-at-once).

**Code that takes pages off the live website** says so before anything happens. When visitors would get “not found” at addresses that work now, the commit’s own page and **Publish** list every one of them, and publishing takes a second press. If a page that’s waiting has the same address, such as a guide that moved from the code into a collection, tick it as well and the address stays. An address with a redirect isn’t counted. Agents and the API are told the same, and have to say how many pages go with `takes_off`.

An agent can do all of this too, except connect a repository, and so can your own programs over [the API](using-the-api.md). It can also read the website’s code there, as can anyone who’s signed in to Wiblet, so keep passwords out of the repository. Publishing needs an agent that may publish.

## Who sees the draft website

People who are signed in to Wiblet, and [guests that an owner gave a code](signing-in.md#let-a-guest-see-the-draft-website). Open any address of the draft website, such as one that somebody sent you:

- **If you’re signed in,** you get the page.
- **If you aren’t,** you get Wiblet’s sign-in page, and then the page that you wanted. A guest types their code there.

That page is at the admin’s address, so whoever should see the draft website has to be able to reach both.

It follows Wiblet. Once someone signs out or is removed, or a guest’s time is over, their browser can’t open the draft website any more, and nobody else notices. Search engines are told to stay out, and they only ever get as far as the sign-in page.

An agent or a script gets a link in `test.link` from `deploys`. It works for five minutes, and lets the browser that opens it in for 30 days, or until the agent is removed. Anything else that asks the draft website for something without being let in, such as a program that checks whether it’s up, gets the status 403 and isn’t sent anywhere.

## Have new commits come in by themselves

Under **Settings**, **Repository**, an owner can turn on two things for a push to the branch. Both are off until then.

- **Bring the new commit in by itself** does what **Bring it in** does, within a minute or so of the push. The admin and the draft website go along with the code. Visitors see nothing of it.
- **Put its code live too** publishes that code once it’s in. It needs the first one.

**Only the code goes live, never a draft.** Every change that nobody has published stays a draft, on the same page too, and visitors keep the words that people wrote and published. Where the code has new words for something that someone changed, theirs stay and [the choice waits](building-a-website.md#when-both-have-something-to-say).

**If it isn’t safe with nobody looking, it stays.** The live website is as it was, and **Publish** has the commit with the reason, for someone to publish or not. That’s when:

- it doesn’t build, or a page fails with it
- visitors would lose something: a page, a collection, a field with words in it, or commits that aren’t on the branch any more
- visitors would see something empty: a new page or collection that nobody has published, or a new field with nothing in it, or whose words are still a draft
- nothing has been live yet, because the first time is yours

Good to know:

- **Several pushes close together:** only the newest goes live. It never goes while someone is publishing.
- **It stops when you go back.** Bring in another commit than the newest, or undo a publish with code in it, and both are paused. Wiblet doesn’t go past what you chose until an owner turns them on again, on the same screen.
- **Undo works as always.** **Publish** and **Went live before** say what went live by itself, and from whose commit.
- **A commit that doesn’t change the website,** such as one with only a readme in it, comes in and nothing goes live.
- **What’s already waiting when you turn it on** stays there. It goes along with the next push, or when someone publishes it.

Agents and scripts can see how both are set, in `itself` from `deploys`. Only an owner can change them.

## Go back to an older commit

Bring it in like any other. The **Publish** screen then says what visitors would no longer see and which commits they’d lose, and leaves the pages unticked. **To undo what you just published,** there’s a quicker way: **Undo all of it** on the same screen.

- **Nothing that people wrote is lost,** whichever way you go. [What the code has no place for](#the-admin-has-the-pages-of-the-commit-in-wiblet) is kept.
- **A commit that doesn’t build** changes nothing, and neither does one whose Wiblet is too old or too new for this admin.
- **Pull requests are one step each,** under their own titles. The list has the branch as it was after each one.
- **In a bigger repository,** every commit is listed, and the ones that only changed files outside the website’s folder say so. They still matter if the website uses files from there.
- **The list goes back 300 commits.**

## The admin has the pages of the commit in Wiblet

The pages and fields in the admin are the ones in that code, and previews are drawn with it. So you can write a new page before its code is live.

- **A page or field that’s only in the newer code** waits for that code. The page says so, and is published together with it. Everything else can still be published at any time.
- **A page that the code in Wiblet doesn’t have** isn’t in the admin. Visitors still see it until that code goes live, and **Pages** says which ones those are.
- **Nothing that people wrote is lost.** Words in a page, a field or a section that the code doesn’t have stay in the draft, out of sight. So does what a field said before the code made it another kind, such as a link that’s now a text. They’re back when you go back to code that has them.
- **Words that people changed stay theirs.** If the new code has other ones for the same field, **Publish** shows both, and the code goes live without waiting for an answer. [How that’s decided](building-a-website.md#when-both-have-something-to-say).
- **Publishing a page sends only what you can see and changed.** What visitors see in parts that this code doesn’t have stays as it is.
- **Plugins** work on the draft website and in the admin as soon as their code is in Wiblet, and say that they’re not live yet. [Try them there](plugins.md#try-a-plugin-before-its-live), and give them their live keys. Visitors get them when that code goes live.

## Nothing is published that would break the website

The admin’s server draws the drafts, with the code in Wiblet and a copy of what’s live. The live website never draws one.

When someone presses **Publish**, Wiblet tries it out there first, with the code that’s live. It draws the page as visitors would get it, and then every other page, because others may show it too. If any of them fails, never finishes or runs out of memory, nothing is published, and the message says which page and why. A page that was broken already doesn’t stop you from publishing others.

That happens in a process of its own, with limits on its time and memory. The code there can only open its own files, and it gets none of Wiblet’s settings, nor the live website’s.

### Pages that need one of the website’s settings

Some code can’t draw a page without a setting, such as a shop’s address. Wiblet never copies the live website’s to the admin’s server, so give each one a test value for the draft website, [on its plugin’s page or under Secrets](plugins.md#settings-and-secrets). Drafts are drawn with it, publishes are tried with it, and the draft website runs with it.

**Without a test value, you can still publish the page.** The live website draws just that page itself first, with its own settings. If that fails, nothing is published. This finds errors, but not a page that never finishes, because the live website can’t stop itself. You can’t see drafts of it until it has one.

A test value can also be in the settings that the admin is started with, with `WIBLET_STAND_IN_` in front of its name, such as `WIBLET_STAND_IN_SHOP_URL=https://shop.example`. That one wins. With Docker, `admin.env` beside `compose.yaml` is a place for it.

Wiblet needs its own copy of both for this, which it keeps from when it built them. If that’s ever lost, it says so, and putting a build live brings it back.

## When something goes wrong

- **Pages that failed for visitors** are at the top of **Commits**, under **Publish**, as the live website counted them since it last started.
- **If the live website stops by itself,** it starts again within a second or so. Its own log says why it stopped.
- **If the repository can’t be read,** nothing new is built and everything else carries on.

## The website’s database

Plugins such as [Forms](plugins.md#forms) keep things in a Postgres database, version 15 or newer. The website’s pages don’t come from it, so they work even while it’s off. A website with no plugin that keeps anything doesn’t need one.

`compose.yaml` runs one beside the website. To use another, give the website’s container its address, and give nothing else that address:

```sh
WIBLET_DATABASE_URL=postgres://website:password@db.example.com/website?sslmode=verify-full
```

- **Back that one up where it runs.** `website-backup` keeps saving the one from `compose.yaml`, unless you change its `PG…` settings too.
- **Give the website a database of its own,** not one that something else uses. Its user has to be able to make roles, because each plugin gets one that keeps it to its own tables: `CREATE ROLE website LOGIN PASSWORD '…' CREATEROLE`, then `CREATE DATABASE website OWNER website`.
- **A new build makes its tables before it goes live.** If it can’t, or there’s no database, it doesn’t go live and Wiblet says why.
- **Going back to an older build keeps every answer.** Tables only ever get more in them, and an older build doesn’t mind. If a plugin had to change them in a way that an older build can’t work with, that build says so and the one that’s running stays.
- **[Back it up](backups.md).** What visitors sent is only here, and neither git nor the admin has a copy.
- **The draft website has its own,** in the admin’s data folder. It takes a few hundred MB of memory once a plugin uses it. To run it on a server too, set `WIBLET_TEST_DATABASE_URL` for the admin, and never to the live one’s address.

### From before there was one

Until now, each plugin kept a SQLite file in `plugins` in the website’s data folder. A build with a database brings what’s in them across by itself, each row once, and says in its log how many. That includes what visitors sent while an older build was running in between.

The files stay where they are, so an answer that’s deleted later is still in there. Once you’re sure that you won’t go back, delete that folder.

## Settings

The website’s container takes `WIBLET_SITE_KEY`, `WIBLET_SITE_ADDRESS`, `WIBLET_DATABASE_URL`, `WIBLET_DATA`, `HOST` and `PORT`. What your own code and plugins need goes [in the admin’s Settings](plugins.md#settings-and-secrets), or in `website.env` beside `compose.yaml`. The draft website only gets [its test values](#pages-that-need-one-of-the-websites-settings).

`WIBLET_SITE_ADDRESS` is the address the sitemap and each page’s canonical link point at. Give it before the website goes live: until it has one, the website leaves those out rather than taking the address from the `Host` a request carries, so no one can point your pages at another domain.

[The admin’s own](on-a-server.md#settings) are in its guide. Its container also takes these, for [drawing drafts](#nothing-is-published-that-would-break-the-website):

| Setting | What it’s for | Unless you say |
| --- | --- | --- |
| `WIBLET_PREVIEW_TIMEOUT` | How long one page may take to draw, in milliseconds | 8000 |
| `WIBLET_TRY_TIMEOUT` | How long all the pages may take together, before something is published | 60000 |
| `WIBLET_PREVIEW_MEMORY` | How much memory it gets, in MB | 512 |
| `WIBLET_PREVIEW_IDLE` | How long it stays ready after the last draft, in milliseconds | 60000 |

It takes `WIBLET_TEST_ADDRESS`, `WIBLET_TEST_DATABASE_URL` and `WIBLET_TEST_PORT`, which is 4801 unless you say. Without an address for the draft website, nothing can be connected.

## What isn’t here yet

- Wiblet looks for commits every minute. There’s no address for GitHub to tell it about one.
- There’s one draft website, for one branch.
