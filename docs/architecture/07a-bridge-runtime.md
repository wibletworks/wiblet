# 07a · What the Bridge is made of

Design for [G3](07d-what-g3-builds.md) and after, 25/12/2026. **Built so far:** [the pages](../../apps/site/README.md), and [Live and Keeper](../../apps/bridge/README.md) with their database, paired and with nothing open. The rest isn’t. [07](07-bridge.md) says what the Bridge is for. This says how it works. Beside it: [secrets](07b-secrets.md), [the compiler](07c-compiler.md) and [the plugin system](02a-plugin-system.md).

**The admin holds what people write for the site. The Bridge holds what the site’s visitors do.** Each has a database of its own, and each record has one home.

## What is decided, and what this chooses

| | Status |
| --- | --- |
| The Bridge hosts the published site and its back end, on every self-hosted installation | [Decided by the owner](../decisions/direction.md#the-bridge-runs-the-published-site--25122026) |
| It has a database of its own | Decided by the owner, the same day |
| PostgreSQL is the only kind of database, for small installations too | [Decided](25-technology-stack.md#25b--owner-decisions) |
| No new submissions while cut off, except for forms an owner named as low-risk, for a short time | [Decided](23-security.md#confirmed-product-decisions--23122026) |
| The admin’s server is one more place that keeps a copy of the Bridge’s data | [Decided](../decisions/direction.md#bridge-loss-and-operating-contract--25122026) |
| Everything else here | Chosen, with its reason. It can change until something rests on it |

## Who holds what

| Record | Home | The other side |
| --- | --- | --- |
| Pages, entries, menus, media, drafts, history | Admin | The Bridge has what is published, as files |
| People who work on the site, what each may do, approvals | Admin | The Bridge is told who asks and what they may do, with each request |
| Form entries, website accounts, orders, bookings, comments | **Bridge** | The admin shows and changes them by asking the Bridge. It keeps no list of its own |
| Secrets for the site’s back end | [Bridge](07b-secrets.md) | The admin knows names, never values |
| Sealed copies of the Bridge’s data | Admin, as [one more backup](#backup) | It can’t read them once the owner has taken the key out |

One home means that nothing has to be handed over, so nothing can be handed over twice. It costs one thing: **with the Bridge down, the admin can’t show an enquiry.** It says so, and never shows an old list as if it were today’s. This settles for these records what 07 left open between an inbox that is fetched and live records that stay.

## The parts

For each stage:

| Process | Does | Has no way to |
| --- | --- | --- |
| **Pages** | Is the web server. Serves the release from its folder, asks who may look at a private stage, and passes `/-/` on to Live | Write a file, or reach the database, the Bridge’s keys or the admin |
| **Live** | Everything that isn’t a file: takes forms, runs jobs, keeps secrets, sends mail, talks to the database and to the admin | Publish, read a draft or change what is served |
| **Code** | Runs [the site’s own live code](07c-compiler.md#what-runs-where), and [one more for each plugin that has some](02a-plugin-system.md#a-plugins-own-code) | Reach anything but Live, which gives it what it may have |
| **Keeper** | Alone holds the database server’s own password. Makes databases, logins and declared tables, makes full copies, and restores | Be reached by a visitor, by code or by the admin. It takes a few kinds of request, which Live writes into its own stage’s database, and commands that an operator types |

**What holds them apart depends on the installation:**

| | With Docker | With Node |
| --- | --- | --- |
| Pages | The `site` container there is now: one folder, read only, no secret, no database | A process of its own |
| Live | A container of its own, `live`, with the stage’s private volume, its published folder to read, and the way to the database | A process of its own |
| Code | A container of its own, `code`, **without any network.** It comes with the piece that needs it | A process with Node’s own limits. **They don’t cover the network** |
| Keeper | A container of its own, from the same image | A process of its own |
| Memory and processes | A limit for each container, so none can use up another’s | Only Node’s limit for its own memory |
| Reading each other’s files | No | **Yes.** They run as the same person on the computer |

So a fault is kept in its place in both, and hostile code only with Docker. The admin says which one it is. They talk through sockets and not through ports: **one folder for Pages and Live, another for Live and Code.** Who is calling is known from which socket it came through, never from what it says. So Code can’t speak as Pages, or put a socket of its own where Pages looks.

- What stops is started again, with a longer wait each time.
- Two Lives on one database do no harm. Every promise below is kept by the database, in the transaction, and not by there being only one.

**A fault in the back end can’t take the pages down.** Pages never waits for the database. It waits for Live only when a page has something live in it, for a set time, and then shows what the developer put there for that case.

## The database

**Target under the [owner decision](../decisions/direction.md#separate-bridges-per-stage--25122026).** Each enabled stage has a PostgreSQL server, data volume, Keeper, Live, private network, keys and sockets of its own. Pages reads only its release. Code joins that stage when needed, with a sandbox per plugin inside the runtime. Ordinary publishes switch approved releases without rebuilding images or starting a container per plugin.

One authoring installation signs calls independently for each pairing. It has no Docker socket. An operator can start, stop, rebuild, migrate or roll back one stage without changing another stage’s containers, images, schema, credentials or release. Check this by stopping Development during a migration and comparing Production’s process start times, pairing, records and served release before and after.

Sharing PostgreSQL saved two idle servers but coupled restarts and recovery. Budget for a Keeper and server **per running stage**. Bound CPU, memory and process counts separately. A shared machine still shares disk pressure, kernel, Docker daemon and hardware failures. The admin remains a common trust boundary. Node processes under one account can read one another’s files. Separate hosts need authenticated encrypted transport with the same signed stage binding and are future work.

**Transition from the shared server.** Until a verified migration exists, keep the old installation intact. Never substitute an empty store for a paired or lost one. Rehearse offline with synthetic data first. Quiesce writers, snapshot the whole installation, restore each logical database separately with new server credentials, and retain its database identity, Live and admin pairing, epoch, keys, policy, records and release. Compare them and retry an existing receipt before cutover. On mismatch keep writes closed and return to the untouched snapshot. Once writes resume, rollback needs reconciliation.

**Who sets it up:** [Keeper](#the-parts). At the first start it makes its stage’s database and login and writes the login into that stage’s private folder. When a plugin is turned on, Live asks it for that plugin’s schema, logins and tables. Keeper makes them from the declaration and takes no commands for the database from anyone. Neither Live nor the admin ever has the server’s password.

**One database for each stage,** with its own logins and passwords. No login opens another stage’s. Each login has a limit for connections, time and temporary space.

Inside a stage’s database:

| Schema | Holds | Who gets in |
| --- | --- | --- |
| `live` | The Bridge’s own: attempts, jobs, outbox, journal, sealed secrets, accounts, files, plugins, policy | Live |
| `site` | Tables that [the site’s own code](07c-compiler.md#tables) declares | The site’s login |
| `p_forms`, `p_…` | One for each plugin | That plugin’s two logins, and no other |

**Two logins for a plugin and for the site’s code: one that can only read, and one for acts.** Neither can create, change or drop a table, or see another schema’s rows. **PostgreSQL enforces that,** not our own checks. A setting that a login could change by itself doesn’t count as a limit, so Live also:

- takes one statement at a time, which selects, inserts, updates or deletes, and none that begins or ends a transaction or changes a setting;
- ends what takes too long, by its own clock.

Functions for locks and temporary tables are taken away from these logins.

### Something is taken once

A visitor’s act has a *key*. Pages makes one before it passes a form on, unless the form came with one. **Every page that says “try again” carries that same key.** So a slow answer can’t make two enquiries out of one.

Live writes the attempt, the record, what has to be done next and the line in the journal **in one transaction, and confirms after it.** The same key again gives the first answer. The same key with other words changes nothing, and the answer says that the first one arrived and offers to send this as another.

- **A confirmation is an address of its own,** which the browser is sent on to. Loading it again, going back or restoring a tab sends nothing.
- What stays after a record was deleted: the key, the receipt’s number and time, and a digest made with a key of the stage, so that nobody can guess short words from it. Ninety days, then that goes too.
- **What this can’t promise:** a double click on a first page, someone who fills in the form twice, or a connection that breaks before the first answer makes two attempts with two keys. Both are kept, and the second [is marked](07d-what-g3-builds.md#sending-one).

### Room

Each stage has a limit for everything it holds, 2 GB unless an owner changes it, counted by what is in the rows. Each plugin has a share of it, and what looks like spam a small one of its own. Near a limit, the admin warns. At it, new acts for that plugin are refused with words that say so. A reserve is left for reading, answering and deleting.

Lines in the journal go once a full copy that has them has reached the admin. The admin has a limit for its copies too. At that one it keeps the newest and says so, and publishing goes on.

## The link with the admin

**The admin calls, always.** The Bridge holds no address and no login of the admin. Whoever breaks into the public side finds no way further in. It isn’t a proxy: it takes [the calls below](#the-calls) at a socket that only the admin and that stage’s Live share, and nothing else. On another host, HTTPS takes the socket’s place.

With Docker the socket is in a small volume for each stage. Each stage’s private network holds its database, Keeper and Live. Only the database listens there, so they have nothing of each other’s to reach, and the admin isn’t on it. It doesn’t lead to the internet. A way out for Live comes with the first connection to a real service, as another network.

### Pairing

Each side makes a key pair of its own (Ed25519, which Node brings). They exchange the public halves once. From then on every request and answer is signed, with its contents, the time and a number that is good once. Requests can overtake each other, so nothing depends on their order. The keys are files in the private folders and not in a database, so restoring a database can’t undo a pairing.

**On one server they pair by themselves.** The first start puts a single-use token in both private folders. If the answer to the first call is lost, the same admin key can ask again. After that the pairing is closed to anyone else.

**Nothing starts over by itself.** The database has a random name of its own, which is also in the private folder and with the admin. If one of the three is another, or is empty where it wasn’t, or the journal is behind what the admin has already copied, then this is [a lost Bridge](#when-the-bridge-is-lost): it stays closed, and the copies of the earlier one are kept until a person decides.

`wiblet bridge pair <stage>` starts a new pairing with the next number, its *epoch*. It shows a code, good once and for ten minutes, that an owner types in the admin. It keeps the database and everything in it, sealed secrets too. With Docker, it runs in that stage’s `live` container, not in the admin’s. The guide gives the line to copy.

### The calls

Each is allowed by itself, and answers only the paired admin for that stage.

| Call | Does |
| --- | --- |
| `status` | Versions, epoch, the highest policy number seen, room, waiting jobs, what the release needs and hasn’t got |
| `policy.publish` | What is open now, and until when |
| `release.check`, `release.activate` | [Before and at a switch](07c-compiler.md#publishing-it) |
| `records.read`, `records.act` | [A plugin’s operations](02a-plugin-system.md#operations), for the person the admin names, with what that person may do |
| `secrets.put`, `secrets.remove` | [Secrets](07b-secrets.md) |
| `plugins.set` | Which are on, which version, and what an owner allowed |
| `backup.read` | Sealed copies |

The Bridge checks each `records` call again: the operation has to be one that the plugin has, an owner allowed and this person may use. It keeps who did what.

### The policy

What visitors may do now, for one stage: which forms and operations are open, which are low-risk and for how long, and [which connections are live](#which-key-a-stage-uses). It is signed, numbered and good for thirty seconds. The admin sends a new one every ten.

The Bridge never renews one and never takes an older number. **When it runs out:**

- Everything a visitor could change closes, but for what an owner named as low-risk. That goes on for its own time, counted from the last policy.
- **Nothing leaves any more.** Jobs that send something wait. A service’s own messages are taken and kept, and what they set off waits too.
- What is waiting is shown when the admin is back.

The admin says beforehand how long something could go on after someone closes it.

A policy has two numbers, for two questions.

**Is it fresh? The *moment*** comes from the Bridge. It gives one out, the admin puts it in the policy, and the thirty seconds count from when it was given. So the clocks of two computers may differ. Live keeps with it the time on the wall, the time since the computer started, and which start that was. The longer of the two counts. After a restart of the computer, or if the clock was put back, everything is closed until a new policy comes. All of it is in the database, so a restart of Live forgets nothing.

**Is it the latest? The *policy number*** is counted in the admin’s database and never starts again, also not with a new pairing. Before its first policy after a start, the admin asks for the highest that the Bridge has seen.

**If the admin’s database was put back from an older copy,** that number is higher than its own. Then nothing opens until a person has looked at the list of who may do what and which forms are open, because yesterday’s list may let someone in again.

## Stages, and the testing ground

**The owner decided on 25/12/2026 that the testing ground before publishing stays, and that everything can really run in Development and in the live editor’s preview,** with the same keys as Production or with others ([in their words](../decisions/direction.md#the-bridge-runs-the-published-site--25122026)). How, below, is proposed. What [08a](08a-stages.md) built holds, on a Bridge for each stage.

| | Development | Test site | Production |
| --- | --- | --- | --- |
| For | Trying things while writing and building. The draft preview runs on it | Everyone who has to see it first | Visitors |
| What it runs | At its address, a release. Beside it [the draft preview](#the-draft-preview-runs), with the newest code and the drafts as they are now | A release | A release |
| Who gets in | People allowed in | The same | Anyone, unless it is set to private |
| Database | Its own | Its own | Its own |
| Each connection to a service, at first | Separate, and nothing real until a key is there | The same | Off, until an owner allows it |
| Mail, at first | Caught, and shown in the admin | The same | Off, the same |
| Jobs at set times | Off, until someone turns them on | On | On |
| Its records can be emptied | Yes | Yes, on purpose | No |

**An installation starts with the Test site alone,** and `wiblet stages` adds the other two, as today. Running drafts for real needs Development. Until it is there, the draft preview shows a live part’s example, and says how to turn the rest on.

**The databases stay separate whatever someone picks.** No setting shares records between stages.

### Which key a stage uses

A *connection* is one plugin’s access to one service: its secrets and the addresses it may call. Separate is the default. Only an owner may [override it](../decisions/direction.md#separate-bridges-per-stage--25122026) for one connection on one stage.

| | Means |
| --- | --- |
| **Separate** | A key of its own, such as the service’s test key. Without one, the connection does nothing and says so |
| **Same as Production** | Enter it again for this stage alone. A mistake here can change real orders at the external service. Production’s Bridge stays unchanged |
| **Off** | Nothing |

For mail there are three more for Development and Test: **Caught** and shown in the admin, **Only to me**, which is whoever set it off, and **Really send**.

- **The gate is in Live and not in the code.** Everything that leaves goes through one place, which asks the signed policy. Code can’t see which it is and has no other way out.
- **[How one key serves two stages](07b-secrets.md#one-key-for-several-stages)** without anyone reading it.
- **It shows.** The preview and the stage’s screen name each connection that is live, all the time and not only once: **Live: Mail, Payments**.
- **A test key can’t be a real one by mistake.** A plugin says how its service’s test keys look. Under Separate, a value that doesn’t look like one gets a question first.
- **The same key has the same power.** A mistake in Development can then do at the service what Production could, such as cancelling a real order. The screen says that where someone picks it.
- What Development and Test really send says where it came from: a line in a mail, and a mark on what is made at a service, if the plugin can put one there.

### The draft preview runs

The editor goes on drawing the page in the browser while someone types, as now, so typing doesn’t wait for anything. What is live on that page is asked of the Bridge through **an entrance of its own.** It isn’t the stage’s public address. It takes only calls that the admin signed for one person who is signed in, and names the build to use. So the newest code runs without being published, and the stage’s address goes on serving its release. `wiblet update` makes the tables that the new code needs there.

**Drawing never changes anything here.** Live code has two kinds of operation:

| | May | Runs when |
| --- | --- | --- |
| **Read** | Look things up. Its transaction in the database is read-only | The page is drawn. While typing at most every 300 ms, and the same question isn’t asked twice |
| **Act** | Change something, send, pay | A person sends a form or presses a button on the page. Never by drawing, loading, scrolling or editing |

An act carries a mark that the preview made for that press. A drawing has none, so it can’t set one off, whatever the page’s code does.

**A read can still ask a service something,** and with Production’s key that counts against its limits there. While drawing, this is off for a shared key until someone turns it on for that connection. How often it asked is shown.

**A draft can’t cause something real by itself.** Nobody may have looked at it, and an agent can have written it.

- A draft grant by itself permits no preview interaction, connection selection or code import. Under [Full Owner and Never expires](../specification.md#full-owner-and-never-expires) expose the owner’s preview and interaction operations with the same explicit effect, confirmation and stage checks. Text alone never initiates them.
- **What would really leave is held, and then asked about.** Code runs, and when it wants to send something over a live connection, Live keeps that exact request and doesn’t send it. The admin shows it, around the page and not on it: what, to whom and with which connection. A yes lets that through and nothing else. The same holds for a job that the press set off, whenever it runs.
- **If the code needs the answer to go on,** the act ends as **Waiting for a yes** and nothing of it is kept. After the yes it runs again with the same key. If it now asks for something else, that is held too. An act that only leaves something to send is kept, and the sending waits.
- This is for drafts. A release on Test was approved by a person, so it sends as its connections are set.
- If the page has changes of an agent that no person has saved over, the question says so.
- Someone can say yes for the next fifteen minutes to the same recipient on the same connection, but never for a payment.
- On the stage’s own address there is no admin to ask in. What it would send with a live key waits in the admin’s list.
- Jobs at set times are off in Development, so nothing goes out while nobody is there.
- Code that asks for something new gets it only after a yes, on Development too.

### Messages from a service, with a shared key

A service sends its messages to the addresses that its account lists. Each stage has an address of its own and checks the signature. With a shared key, both may get everything.

- What a stage starts at a service carries that stage’s mark, where the service has room for one.
- **Production takes everything but what has another stage’s mark.** Much has none: a refund made on the service’s own site, or something from before.
- **Development and Test take only what has theirs,** and Development takes nothing until someone turns it on. The rest is put aside as **Not from here** and does nothing.
- The key that makes a request count once has the stage in it, so two stages never cancel each other out.

### What moves on, and what never does

- **The release that was tested is the one that goes on,** with nothing built again. One exception comes from G2 and is on purpose: if Production was corrected in the meantime, [the two are joined](08a-stages.md#bringing-work-from-one-stage-to-another). That is another set of pages, so someone looks at it again, and `after-test` makes it go through Test first.
- **Bringing work along never brings records, keys or the choice of connection.** A release holds none, no call reads one stage’s records for another, and no login opens both. The same is true of [a copy that is shown for a limited time](08a-stages.md#a-copy-for-a-limited-time): it has pages, and what is live in it shows its example.
- **Invented records:** the site’s code and each plugin bring examples, and **Fill with examples** puts as many as you ask for on Development or Test. **Empty Development** takes everything out, also what came from examples. There is no “copy from Production”, because those are real people’s.
- **A change to tables runs on Test before Production,** always. [How](07c-compiler.md#changes-to-tables).

## Work in the background

A job is a row: which operation, for whom, when, how often it was tried. Live takes one with a lease, does it and marks it. If Live dies, the lease runs out and the job is taken again.

- **At least once, never “exactly once”.** Each job has a key, and what it does in the database is done once with it.
- **What leaves the computer** is written down before it is tried. If no clear answer comes, its state is **Unknown**. It isn’t tried again by itself, unless the service promises that the same key counts once. A person decides.
- A plugin can ask for something to be done at a time, or every hour, day or week in the site’s time zone.
- A job that keeps failing stops after ten tries and is shown in the admin.

## Mail

One service for the whole site, as [14](14-services.md) says. A plugin says what it wants to send, to whom by reference, and with which words. It never sees the mail provider. Until there is one, and where it is set to be caught, mail is kept and shown in the admin as **Not sent**.

The provider is a plugin with a secret and one address it may call. Plain SMTP needs a library that isn’t in the repository, so it waits for a decision.

## Files from visitors

Off until something needs it. A file goes to the stage’s own folder, is named by its bytes and isn’t public. It is **held back** until a check has passed. Type, size and number are limited before that. Someone in the admin gets it as a download from the Bridge, never shown as a page of the site. Without a program that looks for harmful files, the Bridge takes none.

## Website accounts

[Members of the website are separate from people who work on it](16-identity.md#website-accounts-without-admin-accounts). They are a part of the Bridge that an owner can turn on, and not a plugin, because several plugins need the same person. The Bridge is their only home, which 07 proposed.

- A plugin learns a member’s number and whether they are active. It gets a name or an address only if it asked for that and an owner allowed it.
- A sign-in on Test means nothing on Production.
- With the admin away, members who are signed in go on for the time that an owner set, and nobody new gets in after that.
- **A guest** is a visitor who has something here without an account, such as a cart or a booking. They get a number and a cookie that ends, and nothing else is known of them. Someone who signs in later can take what is theirs along.
- **A page for members only** is never kept in a shared cache. Pages asks Live before it gives one out, and refuses if Live doesn’t answer. [The release says](07c-compiler.md#what-a-build-holds) which pages and which of their pictures and files these are.

How someone signs in, and whether to build it, is the owner’s decision. The design needs only that there is a member.

## Backup

Two things together, for each stage:

1. **A full copy,** once a day: what each table looks like, and every row as a line, all from one moment. Keeper writes it. Wiblet knows every table here, because each was declared, so it can make them again on a newer PostgreSQL and another kind of computer. `pg_dump` would do it too, but it has to be exactly the right version, isn’t in the app’s image and isn’t on a Mac, and the restore would have two formats to deal with instead of one.
2. **The journal.** Triggers on every table write each changed row into `live.journal`, in the same transaction as the change. **What changes a table itself is a line too:** making or altering one, turning a plugin on, emptying a stage. The admin asks for what is new every five seconds. So an enquiry is in two places within seconds.

The Bridge seals both before they leave ([with the same method as secrets](07b-secrets.md#how-a-value-is-sealed)). Restoring makes the logins and an empty database, puts the full copy in, then every line after it in order, changes to tables among them. At the end it sets each counter above the highest number used and **compares every table with what was declared** before anything opens.

- **No line can hide.** Two transactions can finish in another order than they began, so “the last number I have” would miss one that was still open. The admin remembers a *snapshot*, PostgreSQL’s own note of which transactions were finished, and asks for what has finished since. The full copy carries its snapshot too, so what is in it and what comes after fit without a gap.
- **A snapshot counts only together with [the database’s name](#pairing).** A restored database has a new name, an empty journal, and stays closed until its first full copy has reached the admin.
- A change to a table that can’t be part of a transaction, such as an index that is built while others write, leaves a line when it begins and one when it is done. A restore finishes what had only begun.
- One transaction that stays open holds this back, for that stage. That is one reason why [long ones are ended](#the-database). The admin shows how far the copies are behind.
- **The key that opens them** isn’t on the Bridge, or it would be lost with it. It is in the admin’s private folder until the owner takes it out as a file to keep elsewhere. **Until then, whoever has the admin’s server can open the copies,** and the screen says so. This is the first version’s answer to the open question in [31](31-recovery.md), which wanted it never to be there. An owner who never takes it out would otherwise have copies that nobody can open.
- Copies are kept for fourteen days, and the last ones of a Bridge that was lost until a person lets them go. What someone deleted is gone from them after that, and the screen says so where one deletes.
- **On one server this isn’t an independent copy,** and [the admin says that](31-recovery.md#what-each-copy-protects). A copy somewhere else is part of backing up the whole installation, which doesn’t exist yet.
- Instead of the journal, PostgreSQL can archive its own log. It covers everything without triggers, but only for the whole server, and a failing archive can fill the disk. The journal is measured against it before the first real site.

### When the Bridge is lost

1. Pages are files in another place, and go on.
2. An operator types one line that the guide gives. It has the admin hand the copies and their key to Keeper, which makes a new database from them. Then the two are paired again, with the next epoch.
3. **It starts closed.** It opens when a person says that the old one is gone, or when the old one’s last policy and the longest low-risk time are over.
4. **Every job that isn’t finished in the copy waits for a person,** also one that looks as if it had never been tried. The old Bridge may have done it in the last seconds. Nothing is sent again by itself.
5. The admin says from when to when something could be missing: from the last line it got until the loss. It never says that nothing was lost.
6. **The same holds whichever way a database came back,** also if someone put back a volume and then paired again. If the whole computer was put back from a backup, everything agrees and nobody can notice. The operator types `wiblet bridge was-restored` then, which the guide for restoring says first.
7. If the old one turns up, the admin reads what it took in the meantime, lists it for someone to add, and doesn’t open it.

**If the admin is lost** and the Bridge isn’t, all records are still there. What was decided after the admin’s last backup has to be decided again, such as who was taken off the site. So [nothing opens until someone has looked](#the-policy).

## Versions

| Meets | Rule |
| --- | --- |
| Admin and Bridge | Each says which versions of the calls it speaks. They use the newest that both do. Each release of Wiblet speaks the one before it too, so the two can be updated one after the other |
| Bridge and its own tables | Updated when Live starts, after a full copy. Only additions, so the version before still works. Removing something waits for one more release of Wiblet |
| Bridge and a site’s release | A release says what it needs. A Bridge that lacks it refuses before the switch, and the current release stays |
| Bridge and a plugin | [A number for the contract](02a-plugin-system.md#a-package) |

## Moving, and the second shape

| From | To | What it takes |
| --- | --- | --- |
| Everything on one server | The Bridge on another host | HTTPS between the two. A pairing code that a person types. The release sent through the link instead of a shared folder. Then: restore there, close the old one, take the last lines of the journal, point the address, open |
| That | An edge such as Cloudflare in front | A way to put the files there and check that they arrived. The edge passes `/-/` to the Bridge. A live part is put into the page by the edge, or by a small script. Private stages stay with the Bridge |

Page code and records are the same in all of them. Nothing of either is built in G3.

## Limits

- **One computer is one computer.** Its loss takes admin, Bridge and both copies.
- Whoever controls the Bridge’s server can read everything on it, secrets in use too.
- Records aren’t encrypted on the disk by Wiblet. Encrypting the disk is up to the host.
- Behind Docker or another proxy every visitor can seem to come from one address. Then only the limits for a whole form count, unless the operator says which header to believe.
