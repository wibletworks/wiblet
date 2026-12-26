# 22a · The first launch, and a site from Git

Design, 25/12/2026. **Built, but for the plugins that a site needs, and the last step under [Order of work](#order-of-work).** [What is where](../../apps/server/src/git/README.md). The owner asked for “an onboarding experience for the first app launch, starting a new website project, initialising it, or importing from a git repo etc (support adding SSH keys for private stuff)”, and added: “you can add a SSH key that has auth to a private repo on github or something”, and later that Git can be skipped, and that a repository is checked for being “actually compatible with wiblet”. Extends [22](22-installation.md#from-clean-host-to-a-working-site), [21](21-source.md) and [23](23-security.md).

**You open Wiblet, make it yours, choose where your site comes from, and see its first page. Nobody has to know a command but the one that proves you are at the computer.**

This is the first time that Wiblet reaches the internet, takes code from outside and holds a key to somewhere else. So the walls come first here, and the screens after.

## What someone goes through

| Screen | What it asks | Goes on when |
| --- | --- | --- |
| Welcome | The code from `wiblet claim`, as today | They typed one |
| You | Name, email, password | The code is right too. Then they are the owner, and signed in. If it isn’t, they are back at the code, and what they typed stays |
| Where your site comes from | **Start a new site**, **Bring one in from Git**, **Use a folder that is here**, **Try the example** | They choose. Back always leads here until a site is in |
| *New* · Name it | A name. The folder and the ID are made from it, and the folder is shown. [When the name gives no ID](../reference/commands.md#wiblet-new-name) | The folder is there |
| *Git* · Address | An address, as the host shows it | Wiblet has read the list of branches |
| *Git* · Is this the right server? | Only for a server that Wiblet doesn’t know: its fingerprint | They say yes |
| *Git* · A key | Only if it is needed: **Add a key you have** or **Make a new key**, side by side, or one that is here already | The key opened the repository |
| *Git* · Branch and folder | Filled in. Only asks when there is a choice | |
| *Git* · This isn’t a Wiblet site | Only for a repository without one. What it looks like instead, another branch, or a new site | They look again, or start a new one |
| *Folder* · Which one | The folders in `projects/` that hold a site | They choose |
| Is it all right? | The check, as `wiblet check` does it. What is wrong has its file, line and mend, and **Check again** | It is sound |
| Here it is | The site’s name, its first page as visitors would see it, how many pages, and which commit | They say **Bring it in**. The admin opens, and Home has what people do next: edit a page, invite someone, turn on publishing, connect an agent |

- **Coming back carries on.** Each answer is kept on the server as it is given, never in the browser. A key or a passphrase isn’t kept as typed.
- **Git can be skipped** at each of its steps, with **Skip, start a new site**. That leads to the name of a new site, made from the empty project that comes with Wiblet, with no network and no Git account. A key that was added stays. What was typed and not sent is gone.
- **It shows once.** An installation that has a site, however it came there, never shows it.
- **The Wiblets keep company** where it is calm: the press and its workers on the welcome, one of them at a new site, at a fetch and at the end. None where a key, a password or something wrong is on the screen.
- **An installation keeps the site it was given first,** as before. So the example says, before it is brought in, that this Wiblet will then be for trying things out.
- **A project’s site can be brought in from the browser now.** Until here only a terminal could. [What makes that all right](#bringing-in-from-the-browser) is below.

**What comes after it is for each person, and not for the installation:** [the first look round](22b-first-time-tour.md), which everyone is offered who is new to the site, whoever invited them.

## Who may do what

| Program | Has | Hasn’t |
| --- | --- | --- |
| `wiblet`, the admin | The database, the sealed keys, what was fetched | A way to the internet, a way to open a key, a way to write in `projects/` |
| `fetch`, new | A way to the internet, Git, SSH | Any key or secret, the database, any content, `projects/`, a port |
| `keys`, new | A secret for each key, and the key itself while it is lent | A network, the sealed keys, the database |
| `make`, new | `projects/`, to write a new folder in, Git, the starter | A network, a secret, the database |
| `apart`, new | The files of one site, the admin’s own login to the database, for one look or for bringing in | More than three minutes and 320 MB, the site’s code, a way to the internet |
| `draw`, as today | The site’s code, while it draws | A network, a secret, a volume |

The admin asks `fetch`, `keys` and `make` over a socket, as it asks `draw`, and starts `apart` itself. Nothing else can. With Node instead of Docker the same programs run for one question each, as the person who started Wiblet, so the walls between them are only as good as that account.

**`fetch`, `keys` and `make` are three programs and not one,** because of what each could do if someone took it over. `fetch` is the one that a stranger’s server talks to, so it never holds a key. It can only ask for signatures, from an SSH agent that `keys` opens for one fetch. What writes in `projects/` writes on the person’s own computer, and Git there obeys the settings that lie in a folder’s `.git`. So that program must be one that nothing from outside ever reaches.

## Fetching

**There is never a checkout.** `fetch` makes an empty bare repository in a folder of its own, which in Docker is a memory disk, fetches one commit of one branch into it (`--depth 1`), lists its files and reads out those of the site’s folder. It never runs `git archive`, which obeys attributes. So nothing in the repository gets to run or to write: no hook, no filter, no submodule, no attribute, no link.

**What comes back is a list of names and bytes, not a folder.** The admin looks at each name and writes the files itself, as ordinary files in a new private folder. It then checks, shows and imports from that one copy. So what was looked at is what is brought in, whatever happens in the repository meanwhile, and a `fetch` that someone took over can’t put a link or a changed file there afterwards. **Reading those files is a program of its own,** [`apart`](../../apps/server/src/origin/apart.ts), started for that one look with a limit of three minutes and 320 MB. Files can be made so that reading them takes very long or a great deal of memory, and then that program ends and not the one that everybody uses.

| Danger | What stops it |
| --- | --- |
| `file://`, `ext::`, `git://`, a path | Only `https://` and SSH are read. The address is taken apart by us and put together again, and Git gets `GIT_ALLOW_PROTOCOL` with only the one that the address has |
| An option hidden in an address, a user, a branch or a folder | An address, a user and a branch have strict patterns and can’t start with `-`. A folder is never given to Git: it is only compared with the names in the list. The address comes after `--`, a branch only as `refs/heads/…`. A host is lower-case ASCII without a dot at its end, and its port is always written |
| A name or password in an `https://` address | Refused before it is sent or stored |
| An address inside the person’s network, such as a router, a cloud’s `169.254.169.254` or another container | Every address that the name leads to has to be public, and not on a network that this computer is on itself. Shared and mapped ranges don’t count as public, nor do IPv6 addresses that wrap another. Git and SSH then get the one that was looked at, so that a second answer changes nothing. Whoever runs the computer can allow a server of their own by name, in `WIBLET_GIT_NEARBY`. A browser can’t |
| Being sent on to somewhere else | Not followed. Only `.git` at the end is tried by itself. A server can also tell Git to get a part of the answer from another address, so everything but that one server goes to a proxy that isn’t there |
| A server that pretends to be another | [Host keys](#knowing-the-server) |
| Settings of the computer: `~/.gitconfig`, `~/.ssh/config`, an agent, a proxy, a credential helper | None is read. Home is an empty folder and the environment is ours |
| A huge repository, or one that unpacks to something huge | The memory disk has 256 MB, the program 768 MB in all, and one fetch two minutes. Then all of it is stopped. The list of files is read as it comes and stops at 20,000. Sizes are read before contents. With Node there is no memory disk, so the folder’s size is looked at four times a second, and once a second how much memory the programs take: 600 MB at most |
| Too much for a site | 2,000 files and 40 MB in the site’s folder. One file over 5 MB is left out |
| A server that hangs | 15 seconds to answer, over `https://` 20 with next to nothing coming, two minutes in all. In Docker one fetch at a time, and the next is told so |
| Links, submodules, Git LFS | Left out, and named on the screen. If the site needs one, its check says which file is missing |
| Names such as `../x`, `.git/config`, a name with a line break | Left out. The admin looks again, and refuses the lot |
| Words from the server in an error | Never shown. Git’s message is only used to tell which of our own sentences fits |

**The site’s packages are not installed,** and nothing of the project is run to build it. A site is its own files, as [today](21b-building-a-site.md). Not asked here yet: a site’s language and time zone, which [22](22-installation.md#from-clean-host-to-a-working-site) wants once Wiblet has them. Not supported: npm packages, a build step, submodules, LFS, a site whose template imports files from beside its folder.

### Whether it fits this Wiblet

The same check as `wiblet check` runs for a repository, a folder, a command and a newer version, so none of them can say something else than another. It runs before anything is stored. If it finds a fault, nothing comes in.

| What it is | What someone reads |
| --- | --- |
| Not a Wiblet site: no `wiblet.json` anywhere in it | One sentence, and what it looks like instead, such as a Next.js project. That goes by the names of its files. Never a list of errors |
| Empty | That nothing was pushed to it yet |
| A `wiblet.json` in one of its folders, however far in | Which folder. The one at the top counts before any other. With several, someone chooses: the first 100 are listed, the nearest first, and a command takes any other. **That a folder has one says nothing yet about whether it fits.** This check says that, for the one that was chosen |
| Made for a newer Wiblet, or for an older one | Which is older, and what to bring up to date. A site says what it was made with as `wiblet` in its `package.json`. One that doesn’t say it is only told what isn’t known here |
| Another `format` than this Wiblet reads | Which one, and that this needs another Wiblet |
| An npm package, or a part of Node | Its name, with the file and line that ask for it |
| Links, submodules, Git LFS | Each by name, beside the file that is missing |

Plugins that a site needs are to come after this, with a step of their own.

### Knowing the server

For SSH, `fetch` asks the server for its keys and compares their SHA-256 fingerprints with those it knows. Those of github.com, gitlab.com, bitbucket.org and codeberg.org are in the code, taken from their own pages, and nobody can add to them. For any other the owner sees the fingerprints and says yes, once, for that host and that port. SSH then runs with only the keys whose fingerprint was agreed to as known hosts, so a server with another one is refused, and the screen says that it isn’t the server they agreed to. There is no “go on anyway” there. `fetch` answers with the fingerprints that it saw, and nothing offers them to say yes to. An owner has to **forget** the server first, on that screen or under **Source**, and is then asked as at the first time.

For HTTPS the usual certificates count.

## Keys

| | Add a key you have | Make a new key |
| --- | --- | --- |
| For | Someone whose key opens the repository already | A key for this alone |
| What they do | Paste the private key or choose its file, and its passphrase if it has one | Copy the public half into the repository’s deploy keys, read only |
| Reaches | Whatever that key reaches, and the screen says so | This one repository, if they add it there. **Safer** |

Both have a name, and can be used again for another repository **on the same server**, but only when someone picks it there. **A key that was chosen for one repository is never tried on another by itself,** because a deploy key opens only one, and a server learns which keys it is shown. One that is added is tried on the repository at once, and one that was made once its public half is there. Only owners see or change any of this.

**The private half is never in one place that opens it.** `keys` makes the key, or takes theirs with its passphrase. It seals both with AES-256-GCM, with a secret made for this one key, and keeps that secret on a volume of its own. The admin gets the sealed text and keeps it in its database. To fetch, it hands the sealed text back. `keys` then opens an SSH agent with that key, at a socket that only `fetch` can reach, and closes it when the fetch is over, or after two and a half minutes.

| Someone who has | Can |
| --- | --- |
| The database, a backup of it, the admin’s disk or logs | Not open a key |
| The volume of `keys` | Nothing: there is no key there, only secrets for them |
| Both | Open them |
| `fetch`, while a key is lent to it | Have things signed with it for that moment, also for another server. Not read it |
| The admin itself, while it runs | Have a key used, at any server that `fetch` can reach. Not read it. **But catch one that is added while they are there,** because it passes through |
| An owner’s session | Use, add and remove. There is no answer with a private half in it, for anyone |
| The site’s code | None of it, once [it runs behind the browser’s wall](07c-compiler.md#what-runs-where). The browser part of this goes in after that |
| An agent that an owner let in | None of it. Its addresses don’t include these |
| A program under the account that runs Wiblet with Node, or one that may use Docker on that computer, a coding agent among them | All of it: open the keys that are kept, use one that is lent, run every command here |

- **Sealed with it, so that it can’t be moved:** the installation, the server’s name and port, and the key’s fingerprint.
- **While it is used** the key is in the memory of the agent. It is never written to a file, with Node either.
- **The password is asked again** for adding or making a key, saying yes to a server, naming another repository and bringing in, unless it was given in the last ten minutes. A session that someone left open isn’t enough.
- **Never in** a log, an error, an address, an answer, a command line or the site’s project.
- **Replacing** is adding another. Once there is a site, it takes the place of the old one only when it has opened the repository. The old one stays until someone removes it. The same key once more takes its own place. **Removing** deletes the sealed text and its secret, so a backup of the database can’t bring it back. The screen says that the server still knows the public half, and where to take it off.
- **If the secret is lost,** as when only the database is restored, a key says so once it is tried: **Add it again**. The same key takes its own place then. Nothing else is lost.
- **Not supported:** keys on a hardware token, certificates, PuTTY’s own format (the screen says how to export it), a password or token over HTTPS.

## A new site

`make` copies the empty site project to `projects/<folder>`, with the name and an ID in it, and makes a Git repository of it with one commit. Git gets the same empty environment there as in `fetch`. It writes to a new folder beside it first and renames that, so there is never half a site, and never touches one that is there.

**With Docker the folder is on the person’s own computer from the start,** because `projects/` is the one in the folder where they run Wiblet. The screen names it, and says to open it in their editor. `make` starts as root with nothing that root can do but to become someone else, and does its work as whoever `projects/` belongs to. So the folder is theirs. Where that isn’t allowed, the screen says so and the setup guide says how to allow it. A command couldn’t do more, because it would run as the same person.

The first commit is by `Wiblet <wiblet@localhost>`: a person’s email in a commit would go out with their first push.

**A site from Git isn’t put in `projects/`.** Its own repository is where it is worked on, and a second copy there would be one to get out of step.

## Bringing in from the browser

Until now only a command could, because the server that answers requests hasn’t the database’s administrator password. That stays so. It gets one more thing it can ask for: *bring in what I showed you*, with the mark of what was shown. A command that fetches again goes by 48 characters of it, so that nobody can prepare two sites that share it. What does it lives beside the server in the same program, and asks again, in the transaction that stores the site, whether this person is an owner.

**Each press says what it was for.** One about a key or a branch carries the address that was on the screen, and what was found is kept with the choice that it was found in. If someone chose another repository meanwhile, in another window or a terminal, nothing is done.

It takes nothing from a request but a choice, an address and names. A folder is only one of those listed.

**What someone says yes to is one thing, whole.** The mark that they send back stands for the files, the plan, the repository with its server, the key, the branch, the folder and the commit. If one of them is another since, nothing comes in and what is there now is shown. The plugin step, which comes after this, adds the site’s list of plugins to it. What each plugin may do is agreed to there, by itself.

**The old source stays until something came in from the new one.** With a site here, naming another repository that can’t be read changes nothing. If it can, or it stops at a question, such as a key, an owner can go back to what was there: repository, key, branch and folder. That ends once a version came in from the new one, or it turns out to hold what is here.

**Later versions** go the same way. **Look for changes** fetches the newest commit, makes [the same plan as `wiblet update`](../setup.md#update-a-site), and shows it. **Bring them in** carries the plan’s mark, so if the site or the project has changed, nothing happens and the new plan shows. Nothing looks by itself, and nothing is ever published by this.

## The same as commands

| Command | Does |
| --- | --- |
| `wiblet new <name>` | Makes a new site’s folder |
| `wiblet connect <address> [branch] [folder]` | Tries it, and keeps it as where this site comes from. Without anything, says what is kept |
| `wiblet connect back` | Goes back to the source before, until something came in from the new one |
| `wiblet trust <server> <fingerprint>` | Says yes to a server that Wiblet doesn’t know |
| `wiblet forget [server]` | Takes that yes back, or lists who was agreed to |
| `wiblet keys` | Lists them: name, public half, fingerprint, server, when it was last used |
| `wiblet keys make <name>`, `keys add <name>`, `keys use <name>`, `keys remove <name>` | `add` reads the private key from the terminal or from what is piped in, and asks for its passphrase without showing it |
| `wiblet pull [the code it gave you]` | Fetches, checks and shows. With the code, brings it in: the first time as `import`, then as `update` |

They use the same records as the screens, so someone can start in one and go on in the other. **Three things need a command:** another repository, branch or folder once a site is in, making the folder of another site then, and a folder beyond the first 100. They are rare.

## What an agent may do

There are two kinds, and [a guide for each](../agents.md).

**A coding agent with a terminal** has the commands above. `pull` without a code looks and changes nothing on the site, so it runs that by itself and shows it. The rest it runs when the person at that computer says so. **It never handles a private key, and never says yes to a server.** So `connect` shows what a server gave as its fingerprint, and leaves it to a person to put in the one from the people who run it. These are rules for the agent, not walls: it can do [what that account can](#keys), and that includes opening the keys that are kept here. What `connect` and `pull` quote from a repository comes after a line that says whose words those are. Long pieces are cut, but for the names of files, and for a branch or folder in a command to copy. No list has more than 20 of them but the folders to choose from and a plan, which is shown whole, and they are without characters that a terminal obeys.

**Scoped alpha only.** The table lists what the current draft tools cannot do and why. For the target apply [Full Owner and Never expires](../specification.md#full-owner-and-never-expires) to setup and source management. Support the same secure key handling, fingerprint decisions, provenance checks and revision-bound import as for a human owner. Do not expose private key material.

| What | Why not |
| --- | --- |
| Reading where the site comes from | The address of a private repository, the names of keys and of servers are an owner’s to know. A tool that looks for changes would say what it has to |
| Choosing a site: new, from Git, a folder or the example, and skipping | There is no site yet, and an agent’s key is for a site |
| Adding, making, using or removing an SSH key, saying yes to a server or taking that back | These give a right to something outside. The current adapter has no corresponding secure operation |
| Naming another repository, branch or folder, going back to the one before, bringing in a site or a newer version | It decides what code runs for everyone, as an approval does. An owner does that. Naming another repository and bringing anything in take their password. Another branch or folder of the same one, and going back, change nothing until something is brought in |
| **Look for changes** | It changes nothing on the site, so an agent could. But it uses a private key at someone else’s server, draws new code, and answers with a stranger’s words. No key that is out may gain that quietly. So it is to come as a piece of its own, with a switch that an owner turns on for one agent, and with those words marked as content |

## Records

In the `installation` schema, added beside what is there. None of the server’s own logins can read or write them. What asks has the administrator’s login, lives beside the server in the same program, and asks who is an owner before each thing it does.

| Table | Holds |
| --- | --- |
| `origin` | One row. Where the site comes from: a folder, or an address, branch, folder and key. The last commit that came in, and how far the first launch is |
| `git_keys` | Name, server and port, public half, fingerprint, sealed text, made or added, by whom, when, last used |
| `git_servers` | A server someone said yes to, its fingerprints, by whom and when |

**A site and where it came from are stored in one transaction.** So a fault never leaves one without the other, and “Nothing was brought in” is true whenever it is said. If the database’s answer gets lost, Wiblet asks what became of that one transaction. If that fails too, it says that it can’t tell. The same files once more, looked at or given to a command, put right a source that is missing, as an earlier version could leave it. They never store the site twice.

## Order of work

1. A project’s check reads nothing outside its folder. Found while designing this: a source map inside a file could name any file of the admin’s.
2. `fetch` and `keys`, with their walls, tried against a made-up private repository on a local SSH server.
3. The records, and the commands.
4. `make`, once the empty site project is on `main`.
5. The screens, once the site’s code is behind the wall in the browser.
6. **Source** under Settings: where the site comes from, **Look for changes**, keys and servers.
7. Expose **Look for changes** under current owner authority or a granular source grant. Keep established draft grants unchanged.

## What has to be shown

| Case | How |
| --- | --- |
| From an empty installation to a page | In Chromium, against a real server: Git, a new site after skipping it, and the example. With Docker, over the same addresses: Git, a new site, and what each container can reach. A folder: the same code, without a browser |
| A private repository | With a key that was made, one that was added, and one with a passphrase |
| It goes wrong | Wrong key, no access, no network, a server that never answers, another host key, a broken project. A stop half-way: the program killed during a look, and a reload at each step with made-up answers. A look that ends in the moment the screen asks how it stands |
| The database fails while a site is stored | A refused row, and an answer that never comes: for a first site and a newer version, in the browser and with the commands. A row that PostgreSQL leaves out without a word: for both in the browser, and for a first site with `import`. The program ended right after it was stored: for a newer version in the browser |
| Nothing leaks | A known private key and passphrase, looked for in the database, logs, answers, disks and what Docker shows |
| Nothing escapes | Each line of the table under [Fetching](#fetching), with a repository made for it |
| Nothing shifts | Nothing on a screen changes its place, measured on every one |
| A repository made to harm | Thousands of faults, one picture named 1,500 times, a huge manifest, and characters that a terminal obeys: everyone else goes on, and none of it is said |
| Two screens at once | A key, a branch and a yes that were meant for another repository do nothing |
| Not on real pages yet | The four hosts’ deploy-key steps, a Mac with Docker, and a screen reader |
