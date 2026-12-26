# Set up Wiblet on your computer

**A private prototype for [G1A](roadmap.md), for one computer and invented content.** It publishes only to sites on the same computer. It has no hosting, HTTPS or backup. Don’t put real content or a password you use elsewhere in it.

An installation starts empty: no people, site, content or plugins. You claim it with a code that only someone at this computer can get. To see invented content without any of this, use the [local example](../apps/server/README.md#run-it) instead. The two never share a database, and have addresses of their own.

## Start it with Docker

**Check before upgrading.** If you already ran the shared Bridge (one `bridge-db` and Keeper for all stages, with data in `wiblet_bridge-database` or `wiblet_bridge-keeper`), stay on the previous version. Keep its image, volumes and private files together and back them up offline. This version refuses that layout. There is [a transition plan](architecture/07a-bridge-runtime.md#the-database) and no supported conversion yet. Never delete an old volume or remove a marker to get past a refusal.

This is the shortest way to try Wiblet, and is meant for a Mac with Docker Desktop too. You need a recent Docker Compose, about 1 GB of disk and nothing else. In a terminal, in a copy of this repository:

```sh
docker compose build   # once, with a network: three images and the locked packages
docker compose up -d   # from now on only a site from Git needs a network
docker compose exec wiblet wiblet claim   # prints a code
```

Open <http://127.0.0.1:4320/workbench/>, type the code and choose your name, email address and password. Wiblet then asks [where your site comes from](#choose-your-site). To look around first, press **Try the example**, an invented gallery, and then **Bring it in**.

To make a collection yourself and see it on the page, bring in `projects/quarry-steps` instead, [with a command](#import-a-site). It has no artists, and its pages are [ready to show one](../projects/quarry-steps/README.md). An installation keeps the site it was given first.

Then create an exhibition. [Use Wiblet](user-guide.md) is the guide for whoever edits. The sections below explain each step. They write commands as `wiblet …`: type `docker compose exec wiblet wiblet …`. `localhost` is refused, and no other computer can reach it.

| To | Run |
| --- | --- |
| Stop, and keep everything | `docker compose down` |
| Start again, also after an interrupted first start | `docker compose up -d` |
| See what it says | `docker compose logs wiblet` |
| Sign someone out of every browser. They can sign in again | `docker compose exec wiblet wiblet end-sessions <their email>` |
| Use another port | `PORT=4400 docker compose up -d`, with `PORT=4400` each time you run `up`. `SITE_PORT` does the same for the [test site](#publish-to-a-test-site) |
| Update the whole installation after checking compatibility above | [Make a copy first](#make-a-copy-before-the-update). `docker compose build`, then `docker compose up -d` can replace **every enabled stage**, including Production. For one stage use [its own commands](#operate-one-stage). If you set [`WIBLET_SOURCE`](#if-you-change-wiblet), change it too. Save your work first: coming from before 25 December 2026, everyone signs in once more |
| Say where your own version’s source is | [`WIBLET_SOURCE` in `.env`](#if-you-change-wiblet), then `docker compose up -d` |
| Delete it for good, with all its content | `docker compose down --volumes`. If you added [stages](#three-stages), leave their line in `.env` until after, or their sites and volumes stay |

If `up` says **port is already allocated** or **address already in use**, another program has 4320, or 4322, where the test site is. [Two more stages](#three-stages) use 4323 and 4324, and [whole copies](#a-whole-copy-before-it-is-published) 4328. Docker on a Mac may say nothing: see [If another page answers](#if-another-page-answers). If it says **service "prepare" didn’t complete successfully**, read `docker compose logs prepare`.

## Start it with Node

To work on Wiblet itself, or to run it without its containers. You need Node 24, pnpm 12.30.1, [Git](https://git-scm.com), Docker Compose and the PostgreSQL image that [`compose.yaml`](../apps/server/compose.yaml) names. Wiblet uses the Git of this computer: 2.28 or newer to make a site’s folder, and 2.37 to read a repository at an `https://` address. With Docker it has its own. The first two lines are needed once. From the repository root:

```sh
docker pull postgres:17-alpine@sha256:84962f84a57fd2e6333de040999ad81cb6497e10bbf428579955fec06c5db325
pnpm install --frozen-lockfile --ignore-scripts
pnpm wiblet start
```

It has the same address. Type the commands below as `pnpm wiblet …`. Ctrl+C stops Wiblet and its database and keeps everything. For another port, put `PORT=4400` before every command that you type, and [the other ports](reference/commands.md#ports) likewise. This installation and the Docker one are separate.

**To delete this one for good,** with all its content, stop everything of Wiblet that runs, then run this in the same folder. It takes out the databases that the folder names, and then the folder. Without Docker it does nothing:

```sh
if docker info > /dev/null; then
  grep -rhoE --include=state.json 'wiblet-local-[0-9a-f]+(-bridge(-(dev|test|production))?)?' .wiblet-local/installation | sort -u | while read -r name; do
    docker rm --force "$name-db-1"; docker volume rm "${name}_data"; docker network rm "${name}_local"
  done
  rm -r .wiblet-local/installation
fi
```

## If you change Wiblet

Everyone who uses Wiblet finds two links where they sign in, and again under **Sign out**: **Source code** and **AGPL-3.0 licence**. While you choose your site, they are at the foot of the page. If you change Wiblet and let others use it over a network, [its licence](../LICENSE) asks you, in section 13, to offer them all the source of your version, free of charge. Put that source somewhere they can open, and give Wiblet its address:

- **With Docker,** put this line in the file `.env` beside `compose.yaml`, then run `docker compose up -d`. Without the file, make it.
- **With Node,** put it before the command: `WIBLET_SOURCE='https://…' pnpm wiblet start`.

```sh
WIBLET_SOURCE='https://code.example.com/our-wiblet/tree/v7'
```

The link then leads there in both places, and says **Given by whoever runs this copy.** Wiblet can’t check what is at the address. That is up to you: it has to be the exact version that runs, with what it takes to build it. So lead to one version, not to a branch that moves on, and change the line whenever you change Wiblet. Clear it to go back. Anyone who can open the sign-in page can read the address, so put no token or password in it.

**If you haven’t changed anything,** there is nothing to set. The link leads to [Wiblet’s own repository](https://github.com/wibletworks/wiblet), and says how sure it is:

| It says | Because |
| --- | --- |
| **Version 8daeb18**, or whatever yours is | You started it with Node, from a checkout with nothing changed or added, of a commit that was on the main branch of Wiblet’s repository when you last fetched. Your own site in `projects/` doesn’t count as a change. The link leads to exactly that commit. Wiblet looks once, as it starts |
| **Wiblet’s own. This copy may differ.** | It can’t tell. This is always so in Docker, whose images hold no Git history, and in a checkout with changes, or of a branch. The link leads to the front page of the repository |

To name the version in Docker too, make the address `https://github.com/wibletworks/wiblet/tree/` followed by what `git rev-parse HEAD` prints. Do that only for a copy you haven’t changed, and again each time you take a newer one.

If Wiblet says `WIBLET_SOURCE has to be the web address of your source code` and doesn’t start, correct the line. It takes an address that begins with `https://` or `http://`, with no space, name or password in it. In Docker, `docker compose logs wiblet` shows this.

Published sites don’t show the link. Whether anything there needs one is [still open](architecture/33-licensing.md#the-source-link).

## Claim it

1. The page says **Welcome to Wiblet**. In a terminal, in the same folder, run the command it shows, which is `wiblet claim`. It prints a code such as `7KQ2-M9XD-4TRA`, and which installation it is for. The page names the same one.
2. Type the code and choose **Go on**. Capitals, spaces and dashes in it don’t matter.
3. Give your name, an email address and a password of at least 16 characters, and choose **Claim it**. No mail is sent, so the address can be invented. You are signed in as the owner, and [choose your site](#choose-your-site) next.

Once there is a site, **This installation**, under **Settings → General**, lists what is in it: the site, how much of each kind, and the plugins. Nothing can install a plugin yet, so that list stays empty. Under that is the command that turns on publishing. Last is who signed in and out. Only an owner sees this screen. If the server doesn’t answer, what was last read stays, and a notice says that it may be out of date.

| It says | Do this |
| --- | --- |
| **Sign in to Wiblet**, and an email and password, though you haven’t claimed it | [Another Wiblet has this address](#if-another-page-answers) |
| **That code isn’t right, or it has ended** | Check it, and that the page and the command name the same installation. A code lasts 15 minutes, works once and ends after five wrong tries. Running the command again replaces it |
| **This installation has an owner now** | Someone claimed it. If that’s you, sign in. Claiming never opens again |
| **No clear answer came back** | Try again. If the first try worked, you are asked to sign in |
| `Installation … has an owner already` | The same, from the command. Its name is on the sign-in page too |
| `This installation’s database is missing or empty` | Its Docker volume has gone. Put it back. Wiblet won’t start an empty one in its place |
| `This database belongs to another installation` | The private files and the volume are from different copies. Bring back the pair |

### If another page answers

Two copies of Wiblet can run on one computer, and one port leads to only one of them. Each says which it is. `wiblet claim` says **installation 3f9a2c1d**, or whatever yours is called, and the page to claim it or sign in has the same name. The [local example](../apps/server/README.md#run-it) says that it is the example.

Docker can’t tell you this. `docker compose ps` says **healthy** when Wiblet answers inside its container, and nothing in there can see where your computer’s port leads. Ask from the computer itself, in a terminal:

```sh
curl http://127.0.0.1:4320/api/setup
```

| It answers | Do this |
| --- | --- |
| `"installation":"3f9a2c1d"`, with the name `wiblet claim` gave | This is the right one. Reload the page |
| Something else, such as another name or `{"error":"not-found"}` | Another program has the port. The example, or a Wiblet started with Node, stops with Ctrl+C in its own terminal. Then ask again. Or leave it running and [use another port](#start-it-with-docker) |
| Nothing: `Couldn’t connect to server` or `Connection refused` | Your computer’s port leads nowhere, even if Docker says **healthy**. This also happens after you stop the other program. Run `docker compose up -d --force-recreate --no-deps wiblet`. With Node, run `pnpm wiblet start` again |

If you chose another port, use it here too: `curl http://127.0.0.1:4400/api/setup`, and `PORT=4400` before `docker compose up`.

Running `wiblet claim` again gives a new code, if the first has ended meanwhile.

**Nobody can reset your password.** You claimed Wiblet, so keep yours somewhere safe. For anyone else, an owner [makes a new sign-in link](user-guide.md#change-it-or-end-it). If you lose yours, and there is nothing in the installation you need, delete it and start again: `docker compose down --volumes`, or, with Node, [the commands above](#start-it-with-node).

## Choose your site

Wiblet looks after one site, and keeps the first that you bring in. You see it before it comes in, and nothing goes online by this. You can close the browser at any step and go on later.

| Choose | For |
| --- | --- |
| **Start a new site** | An empty one to build on. You name it. Wiblet makes a folder for it in `projects/`, with a page in it, and a Git repository of its own. The screen says where the folder is, also with Docker, if you ran `docker compose up` in Wiblet’s own folder. It is yours, on your own computer: open it in your editor |
| **Bring one in from Git** | A repository at GitHub, GitLab, Bitbucket, Codeberg or a server of your own, public or [private](#a-private-repository) |
| **Use a folder that is here** | A site that you put in `projects/` yourself |
| **Try the example** | An invented gallery. This copy of Wiblet is then only for trying things out |

**To build a site that you started here,** open its folder in your editor. To see each change as you save it, run `PROJECT=projects/<its folder> docker compose up preview`, or `pnpm wiblet preview projects/<its folder>` with Node. What you change is in Wiblet once you choose **Settings → Source → Look for changes** and **Bring them in**. [What goes in the folder](site-project.md).

Starting a new site needs no internet: Wiblet makes, checks and brings it in by itself. Only `npm install` in its folder does, for a developer who wants [the preview and the check there](site-project.md#for-a-developer), and that works once Wiblet’s developer tools are published.

**No repository after all?** Every step of Git, up to the page that shows your site, has **Skip, start a new site**. It needs no network and no account. A key that you added stays, and you can [connect a repository later](#connect-a-repository-later).

Before a site comes in, Wiblet checks all of it and draws its first page. If something is wrong, you see the file, the line and what to do, and nothing comes in. To draw it, Wiblet runs the site’s own page code, in a closed room without a network or anything of yours. Once it is in, that code [draws what everyone sees](#import-a-site), so only bring in a site from someone you trust. The entries that you see on those pages, such as exhibitions, are examples from the site’s folder. They stay there, and people add their own.

If it says that **Wiblet can’t write in the projects folder**, run `ls -ld projects` in Wiblet’s folder. Whoever owns that folder has to be able to write in it: `chmod u+w projects`. With Node, the owner also has to be the person who starts Wiblet.

### Before you choose Bring it in

Whichever way you chose, one screen comes last: **This is** and your site’s name. Nothing is in yet. Look there at:

- **Its folder,** or the repository with the branch and the commit. The example names none.
- **Its pages,** the first five by address, and a picture of the first one.
- **Worth a look,** if anything in it is probably a mistake, and **Left out of it,** for files that Wiblet can’t use. It can come in as it is.

**Back** leaves all as it was, and a folder that Wiblet made stays in `projects/`. **Bring it in** is the yes. It makes this the one site of this installation, for good. Home then says that it is in. Nothing is published by it. If you haven’t signed in or given your password in the last ten minutes, Wiblet asks for your password first. In a terminal, `wiblet pull` says what would come in, without the picture. It ends with a line with a code, and that line is the yes.

### From Git

Copy the address from the repository’s own page, and choose **Look for it**. With several branches, or several sites in one repository, you choose which. Wiblet takes the files of the newest commit and no more. It runs nothing in the repository but the pages, installs no packages, and leaves out links, submodules, Git LFS, files over 5 MB and files with a name that it can’t use, such as one with a colon. It lists each. [How much fits](reference/limits.md#a-site-from-git).

| It says | Do this |
| --- | --- |
| **This isn’t a Wiblet site** | There is no `wiblet.json` in it. Often it is another branch or another repository. If it can tell, it also says what it looks like instead. Wiblet can’t run a project made for something else: start a new site for it |
| **There is nothing in this repository yet** | Push your site to it, then look again |
| **… is inside the network that Wiblet runs in** | Wiblet asks only servers that anyone can reach, unless you name one of your own. Put `WIBLET_GIT_NEARBY=git.home.example` in the file `.env` beside `compose.yaml` and run `docker compose up -d`. With Node, put it before the command. For several servers put spaces between them, with quotes around them all. A port can follow a name, as in `git.home.example:8443` |
| **Is this the right server?** | Only for a server that Wiblet doesn’t know. Compare the fingerprint with what the people who run it give out, and say yes only if it is the same. You are asked once |
| **This isn’t the server you agreed to** | It shows another key than before. Nothing was sent to it. Ask the people who run it. If they changed it, choose **Forget this server**, and compare what it shows now. Once you have a site, **Forget** is under **Settings → Source** |
| **What answers there isn’t github.com, or it has new keys** | Also for GitLab, Bitbucket and Codeberg, whose keys Wiblet knows. Nothing was sent. Try from another network. If it stays so, look for a newer Wiblet, which would know new keys |
| **Checking this site took too much time or memory** | The site was too large to look at, or was made to be. The rest of Wiblet isn’t held up by it. Look for very large files in it, or for many of them |
| It was made with a newer Wiblet, or an older one | It says which. If something in the site isn’t known here, [bring Wiblet up to date](#start-it-with-docker) first |
| **The part of Wiblet that reads repositories doesn’t answer** | `docker compose up -d` starts it again. `docker compose logs fetch keys` says more |
| **The part of Wiblet that makes folders doesn’t answer** | The same, and `docker compose logs make` |
| **The Git on this computer is too old** | Only with Node. An address that starts with `https://` needs Git 2.37 or newer |

A server of your own with a certificate of its own needs `WIBLET_GIT_CA`: a file with your authority’s certificate. With Docker, the container `fetch` has to see that file, so put this in a file `compose.override.yaml` beside `compose.yaml`, with your own file’s name:

```yaml
services:
  fetch:
    volumes: ["./certs/our-authority.crt:/certs/our-authority.crt:ro"]
```

Then put `WIBLET_GIT_CA=/certs/our-authority.crt` in `.env`, and run `docker compose up -d`. Everyone has to be able to read that file: `chmod 644 certs/our-authority.crt`.

### A private repository

Use the address that starts with `git@` or `ssh://`. Wiblet then asks for a key:

- **Add a key you have,** if you have one that opens the repository already. Paste its private half or choose its file, such as `~/.ssh/id_ed25519`, and give its passphrase if it has one. That folder is hidden: on a Mac, press Command-Shift-. in the window where you choose the file. Wiblet can then reach whatever that key reaches.
- **Make a new key,** for this one repository. **The safer choice.** Wiblet shows its public half. Put that among the repository’s deploy keys, for reading only. The screen has the steps for each host.

Wiblet tries a key that you add at once. With one that it made, put the public half there first, then choose **Try it**. If the server doesn’t take it, it says so. If it does, you see the site’s first page: look at it, and choose **Bring it in**.

**A key is used only for the repository that you chose it for.** For another one on the same server you can pick it from the list.

**Nobody can see a private half again,** you included. It is sealed in the database, and what opens it is kept apart from it: on a volume of its own (`wiblet_keys`), or with Node in `.wiblet-local/installation/keys/`. So neither a copy of the database nor that volume opens a key by itself. If one of the two is lost, add the key again. Anyone who can use Docker on this computer can get at both. Before you look for a repository, add or make a key, trust a server or bring in a site, Wiblet asks for your password once more, unless you gave it in the last ten minutes.

Not supported: a password or token over `https://`, keys on a device such as a YubiKey, certificates, and PuTTY’s own format. PuTTYgen can export one that works, under **Conversions**.

### Connect a repository later

**Settings → Source** says where your site comes from, and lists your keys and the servers you agreed to. **Look for changes** fetches the newest commit and shows what would change. Nothing changes until you choose **Bring them in**, and visitors see it only once someone publishes. What people wrote stays.

If Wiblet doesn’t know the server, or you chose **Forget**, **Changes there** shows its fingerprints. Compare them, and choose **Yes, it’s the same**.

For a site that started here or came from a folder, [push its folder to a repository](../starter/blank/docs/6-into-wiblet.md#push-it), then run `wiblet connect <address>`. Before that, Wiblet looks for changes in the site’s folder in `projects/`. A site from a folder that isn’t directly in `projects/` has no **Look for changes**, and neither has one that came in before Wiblet kept its folder. Connect a repository, or have the folder in `projects/` and run `wiblet update projects/<its folder>` once. If its files are the same, the site stays as it is, and it says that Wiblet looks for changes there from now on. If they aren’t, it shows [what it would do](#update-a-site), and **Source** knows the folder once you ran the line it ends with.

**If you name the wrong repository,** or the wrong branch or folder in it, nothing is lost. If the repository can’t be read, the site keeps the one it had. If it can, even if that branch or folder isn’t there, or if it only needs a key or a yes to its server, Wiblet goes to the new one. It remembers the one before until something came in from the new one: **Go back to that** under **Source**, or `wiblet connect back`, takes it back. [The same as commands](reference/commands.md#wiblet-connect-address-branch-folder).

## Import a site

**This is the way with a command,** for a folder and for scripts. The browser [does the same](#choose-your-site). There is an invented site to try in [`projects/gallery`](../projects/gallery/README.md), and its guide shows how to preview, check and change it first. With the installation claimed:

```sh
wiblet import projects/gallery
```

The folder has to be in this copy of the repository, under `projects/`, because the containers see nothing else of your computer. With Node any folder works.

**A site that has a repository of its own** you clone into that folder first, with `git clone <its address> projects/lighthouse`. A private one needs no more than a computer that may clone it. [What its developer does, and how a change comes in](../starter/blank/docs/6-into-wiblet.md), and [how such a site is made](site-project.md).

This runs the project’s own `check`, then stores its name, fields, artists, pictures and page template, all or none. The server can keep running. You become the site’s owner, with the right to create exhibitions and use every artist and picture in it.

- **There are no exhibitions yet,** or whatever the site calls its entries: the commands and the screens use its own word. The project’s fixtures are for trying its pages, so they stay behind. An exhibition’s history starts with a person’s own edit.
- **The site’s code draws what everyone sees from then on.** It runs [behind a wall](architecture/07c-compiler.md#the-two-walls), on the server and in the browser of whoever is signed in, and can’t do what they can. It still decides what is on the pages that visitors get. In the browser only an owner can bring one in, and is asked for their password if they gave it over ten minutes ago. Whoever can type commands on this computer can too. Bring in only a project from someone you trust with your site.
- **Git leaves out a site of your own in `projects/`,** so `git add` here doesn’t take it into this repository. Docker still finds it there. If you had already added yours, `git rm -r -f --cached projects/<its folder>` takes it out and keeps the files. If you had committed it too, run `git commit -m "Take my site out"` next. Earlier commits still hold it, so don’t push them anywhere public.
- **Nothing keeps an earlier version of your site for you.** One that you started here has a repository already. Give any other folder one of its own: run `git init` in it, then `git add -A` and `git commit -m "What changed"` each time something works. Without one, `git clean -fdx` in this repository deletes it.
- **One site for each installation.** Repeating the import of the same files doesn’t change the site. To bring in a changed version of the same project, [update it](#update-a-site). A different project needs a new installation, and a site can’t be removed.

**Where the site came from is kept with it,** in the same step, so that **Settings → Source** can look for changes there. After a fault in an earlier version of Wiblet it can be missing. Then run the import once more with the same files, or `wiblet pull` for a repository. The site stays as it is, and only that is put right. A site from before Wiblet kept this, or from a folder outside `projects/`, works just as well without it.

Go back to the browser. Within a few seconds the site’s name is at the top left and **Exhibitions** is there to use, without a reload. Choose **New exhibition**, give it a title, fill in the fields and see them on the site’s own page. At phone width the page shows as a phone would. A site without entries of its own has none of this: begin with **Pages**.

| It says | Do this |
| --- | --- |
| A file, a line and **To fix it** | The project didn’t pass its check. Correct it and repeat. Nothing was stored |
| `There is no such file`, though the folder is there | With Docker, put the folder in this repository’s `projects/` |
| `Nobody owns this installation yet` | Claim it first |
| `… is here already, from other files than these` | The project has changed since. [Update it](#update-a-site) |
| `This installation already has a site` | That one stays |
| `The database stopped answering while the site was being stored, so Wiblet can’t tell whether it came in` | Run the same command once more. If the site is in, it says so. If it isn’t, it comes in now. If the database still doesn’t answer, start Wiblet again first |

**Pages that nobody can edit?** A page such as Visit may be written in the site’s template. [Let people edit it](editable-pages.md), also on a site that is here already.

**Have content already?** [Bring it in from a file](import.md), many entries and their pictures at once, as drafts.

## Update a site

**Is your site in `projects/`, or [connected to a repository](#connect-a-repository-later)?** You can also use **Settings → Source → Look for changes**, or [`wiblet pull`](reference/commands.md#wiblet-pull-code). They do what is here, and say the same. For the gallery there is only the command.

Changed the page template, the fields or the pictures of a site you imported? Bring that in without losing anything people made. Start with the project’s own `preview` and `check`, as [its guide](../projects/gallery/README.md#fixture--preview--check--build) shows. A field that you added needs a key in every fixture, and one that you took out has to go from them all. Then, for a site that was imported from `projects/quarry-steps`:

```sh
wiblet update projects/quarry-steps
```

**This changes nothing yet.** It runs the project’s `check`, tries every page with the content that is really here, and says what would happen:

```text
What this would do to Quarry Steps. Nothing has changed yet.

Fields
  New: Room, one line of text. It is empty in 2 exhibitions.
  Gone from the form: Closes. 2 exhibitions have something in it: A ladder for rain and Slow granite. That stays in their drafts, and comes back if a later version has “closes” again.
  Kept as it is: Artist, which an owner added.
Pictures and lists
  New picture: Rope along the steps. Whoever could use every one there was can use it.
Pages
  Different, with the same content: /exhibitions/<A ladder for rain>, /exhibitions/<Slow granite> and /.
Not touched
  Every exhibition, its history, everyone’s access and what an owner made here stay as they are.
  Visitors see no change until someone publishes one.

To do it, run:
  docker compose exec wiblet wiblet update projects/quarry-steps 24ae4fa4
```

Run the last line to do exactly that. If the project or what it would do has changed by then, it does nothing and shows you again. The server can keep running, and people can keep working. An open page has the new version within a few seconds, and what someone is typing stays.

- **A field is known by its ID,** the `"id"` in `wiblet.json`, or the first word of a field [in the page’s code](editable-pages.md). Keep the ID and you can change the label, the help, the order, and `text` to `long-text`. What people wrote stays in it.
- **A field you take out leaves the form, and nothing in it is lost.** Put the same field back in a later version, and it has what it had. Nobody can see those values in the admin until then.
- **A field you move from `"fields"` to `"ready"` stays in the form.** An owner can’t add it, because its ID is the project’s, and the pages can still show it. It takes its label from there. Take it out of both to have it leave the form.
- **What an owner made in the admin stays:** their collections, fields, names and everything in them.
- **Pages, menus, site details and design settings belong to the site once they are there.** What the project starts them with is brought in only for what is new, such as words of a page that you have just put in a field. A page you add goes in without its address if someone’s page has it. Your template can go on linking to the address that it started a page with, also after someone moved that page. The plan then says which links lead to an address where your site has no page now. You can’t take away a template that a page uses, an option that is chosen, or all of the pages, all of the site details or all of the design settings at once.
- **A picture or a list entry you take out stays too,** because a draft or a release may use it. It can still be chosen.
- **Visitors see nothing of it until someone publishes.** The new design is then a change to approve like any other, by itself or with content. A copy that was waiting keeps the design it was made with, and an earlier release can still come back.
- **If anything goes wrong, the site goes on with the version it had.** It is done whole or not at all, also when the command or the computer stops half-way. Run it again.
- **To go back,** update from the earlier files. Wiblet doesn’t keep the project’s folder for you, so keep it in version control.

A site can be updated on an installation made with an earlier copy of Wiblet. [Take the newer copy first](#start-it-with-docker): `docker compose build`, then `docker compose up -d`.

| It says | Do this |
| --- | --- |
| A file, a line and **To fix it** | Correct it and repeat. Nothing was changed |
| **With what is on this site:** … | The pages work with the fixtures, but not with something real here. The line says where the template stops |
| `… was a date, and would become one line of text` | A field can’t change into another kind, because what is in it would mean something else. Give the new field an ID of its own. The old one is kept as above |
| `… would become one line of text, but it has several lines in …` | Keep `long-text`, or have someone put each of those on one line first |
| `An earlier version’s pages were ready for … as …` | A release made with those pages could never come back if that ID meant something else now. Give the field another ID |
| `The template … is gone, and … use it` | Pages would have no design. Keep it, or have someone give those pages another template first |
| **With what is on this site:** `Two pages have the address …` | People gave a page the address of another. It is nothing in your files. Have someone move one of the two under **Pages** |
| `… is …, and this version has no such option` | Keep the option, or have someone choose another first |
| `The project brings Pages, and an owner made a collection called …` | Ask an owner to give theirs another name under **Settings**, **Collections and fields** |
| `The picture … is another file than before` | Whatever uses it would change without anyone choosing that. Give the new picture an ID of its own |
| `… was called …, and would be called …` | A picture or a list entry has another label. Put it back, or give the new one an ID of its own |
| `… is a field that an owner added in the admin` | Someone made a field with that ID here. The line says how to use theirs, or name yours another way |
| `That code isn’t for what this would do now` | Something changed since you looked. Read what it says now, and use the new code |
| `Someone’s work held this up for too long` | Nothing was changed. Run it again |
| `The database stopped answering while the site was being stored, so Wiblet can’t tell whether it came in` | Run the same command once more. If it is in, it says so. If it isn’t, it comes in now. If the database still doesn’t answer, start Wiblet again first |
| `this is another project` | The `"id"` in `wiblet.json` is not this site’s. It never changes for a site |

## Try it with two people

`wiblet add-colleague` makes **Kit Example, an invented second person**, for trying two-person editing on one computer. It isn’t an invitation: to let in someone of your own, use [**People**](user-guide.md#people) in the browser.

1. Create at least one exhibition, then run the command.
2. It prints where Kit’s sign-in details are, in a private file. With Docker it prints the command that shows them.
3. Sign in as Kit in another browser, or a private window: one browser has one person at a time. Open the same exhibition in both. A change one saves appears in the other within a few seconds.

Kit can edit every exhibition there is now, use every artist and picture, and create exhibitions, but doesn’t own the site, so under **Settings** there is only Kit’s own account. With no exhibitions yet there is nothing to edit, and it says so. On a site without entries of its own, Kit can change and add to whatever owners let others edit, such as its pages and menus. Only an owner changes the site details and the design. Run it again to include newer exhibitions. That also gives back any access you took away. An exhibition Kit creates is Kit’s alone, and the owner can’t open it. To share everything from then on, and what Kit made before, choose Kit under [**People**](user-guide.md#change-it-or-end-it) and tick a job.

## Publish to a test site

Nothing can be published until you say who may. The test site is a second small server on this computer. It shows visitors’ pages and nothing else.

```sh
wiblet publishing        # the owner prepares, approves and publishes alone
wiblet publishing team   # the owner prepares, and Kit approves and publishes
```

Go back to the browser. **Changes** and **Releases** are on the left now, and [the user guide](user-guide.md#send-a-change-for-approval) says how a change goes out. With Docker the test site is at <http://127.0.0.1:4322/> already. With Node, run `pnpm wiblet site` in another terminal.

- **It starts without anything that people edit.** That is every exhibition and, on many sites, pages such as Visit, the menus and the site’s details. They answer “not found”, or are missing from a page, until someone publishes them. **Changes** lists them all, so the first copy can have everything that is ready.
- **A page that shows a list is drawn again** each time something in it is published. Nothing is drawn when a visitor comes, so a page can’t follow the clock.
- **It keeps answering when Wiblet stops.** Try `docker compose stop wiblet db`, open a page, then `docker compose start db wiblet`. It reads a folder of finished pages, and has no password, draft or database.
- **`team` is for trying two people on one computer.** Kit is the invented person from above, with the same sign-in. Nobody then approves work they had a part in. Kit can read every exhibition there is now, with the fields and the artists that aren’t kept to the owners, so run it again after adding one. Running it with the other word switches, and ends approvals that haven’t gone out.
- **The site’s template draws the public pages in [a program of its own](../internal/publishing/README.md#where-it-runs),** which has no passwords and can open no file of yours. With Docker it has no network either. One that never ends is stopped after a few seconds, and the screen says so. If it stops with an error, the copy isn’t made, and the screen says on which page.
- **The address is kept from the first time.** To use another port, set `SITE_PORT` before that, on `up` too.

| It says | Do this |
| --- | --- |
| `There is no site yet` | [Import one](#import-a-site) first |
| **Nothing has been published here yet**, in the browser | Run `wiblet publishing`. With Node, check that the test site is from the same checkout |
| **Published, but a page didn’t answer** | The release is out, but Wiblet couldn’t reach the test site. Start it, then choose **Check** |
| `Test site has a history in the database, but its delivery folder is empty` | What was published is missing. Put it back: the `published` volume, or `.wiblet-local/installation/delivery/` with Node. It names another stage if it is that one’s |

## Three stages

Development, a test site and Production, each with its own release. The drafts are shared. All of it is on this computer: “Production” is a stage that behaves like one, and nothing is put on the web.

```sh
wiblet stages        # adds the ones that are missing, with the parts people have on the test site
wiblet stages team   # or: the owner prepares, and Kit approves and publishes on all three
```

Then start their sites. With Node, stop `pnpm wiblet site` if it is running, and run `pnpm wiblet site all` in its place. With Docker, tell it once that there are three. This adds a line to `.env`, a file of your own beside `compose.yaml` that Git ignores:

```sh
printf '\nCOMPOSE_PROFILES=stages\n' >> .env
docker compose build site-dev bridge-db-dev site-production bridge-db-production
docker compose up -d
```

| Stage | Address | Who may look |
| --- | --- | --- |
| Development | <http://127.0.0.1:4320/open/dev>, which leads to port 4323 | Whoever is signed in, takes part there and can see all of it |
| Test site | <http://127.0.0.1:4320/open/test>, which leads to port 4322 | The same |
| Production | <http://127.0.0.1:4324/> | Anyone on this computer |
| A copy that isn’t published, with Node only | `http://127.0.0.1:4320/open/copy/` and its ID, which leads to port 4328 | [Whoever may open that copy](#a-whole-copy-before-it-is-published) |

- **A test site you had stays that stage,** with its address, releases and history. It becomes private, which ends approvals that haven’t gone out. Development and Production begin empty. Nothing moves to them by itself.
- **Without a word, the parts stay as they are.** Without a test site from before, the owner does everything alone, as with `solo`. Running it again gives nobody back a right you took away. Another word than before does: it sets who does what on all three afresh.
- **People an owner gave a job have it on every stage,** and no command ends that. If an owner chose that nobody approves their own work, a new stage has that rule too, and no invented reviewer.
- **Changes go where you choose,** at the top of **Changes** and of a review. **Releases** shows all three, and opens each. **Bring to Production** there [moves what Test site has](user-guide.md#several-stages). In the editor, the three dots of an exhibition offer **Show what Test site serves**, and the same for the others.
- **You are let in for one release and at most 15 minutes.** After that, or when something newer goes live, open the link again. It works without a new sign-in while your session lasts.
- **Taking a right away with these commands closes that stage’s open pages at once.** Any other change to someone’s access, and `end-sessions`, can leave a page open until its 15 minutes are over.
- **Leave that line in `.env`.** Without it Docker passes over the two new sites: `up` and an update leave them as they are, and `stop` and `down` don’t stop them. If that has happened, put the line back and run the command again.

| To | Run |
| --- | --- |
| Let anyone on this computer see a stage, or keep it to those who take part | `wiblet stage <stage> open`, or `private` |
| Say whether search engines may list it | `wiblet stage <stage> search`, or `no-search`. This changes what the pages say. No search engine can reach them here |
| Have Test site and Production approved separately, also when both would get the same pages | `wiblet stage production apart`, or `together` |
| Also check another address that gives Production’s pages, such as a cache in front of it. It has to answer on this computer, and Wiblet has to run with Node | `wiblet stage production front http://127.0.0.1:4400`, or `no-fronts` |
| Let Production take only pages that Test serves at that moment and that were checked there | `wiblet stage production after-test`, or `any-time`. It holds up urgent corrections too |
| Let Production take only copies that a check of your own has passed | `wiblet stage production needs phone-controls 1`, which is the check and the version that counts, or `needs-nothing`. A copy then waits until a program you run has reported on it, such as [the one for phones](../tools/phone-controls/README.md). Without that program nothing can go out there, urgent corrections included |
| Make the token of such a program, or end it | `wiblet runner phone-controls`, or `wiblet runner phone-controls remove`. It is shown once. Whoever has it can read copies that wait for this check |
| Say what one person may do on one stage, in place of what they could | `wiblet allow kit@example.test production approve`. Give `prepare`, `approve` and `publish`, as many as you want, or `nothing`. It lasts until an owner gives them another job, which counts on all three |
| Use other ports | Set `DEV_PORT`, `SITE_PORT`, `PRODUCTION_PORT` and, for whole copies, `COPIES_PORT` each time you start or run anything. Then run `wiblet stages` once, which says which stage has moved. Without them it moves them back. A copy made for the old address has to be made again |

`<stage>` is `dev`, `test` or `production`. Each change to a stage ends the approvals there that haven’t gone out. With two people, use `kit`’s address from the sign-in details.

### Operate one stage

For the computer’s operator, after the initial setup above. Publishing a change uses the running site. These commands are for changing Wiblet itself or restarting a stage. From the repository root with Docker and a POSIX shell, for Development alone:

```sh
tools/bridge-stage.sh dev stop
tools/bridge-stage.sh dev up
docker compose exec wiblet wiblet bridge
```

Use `test` or `production` for the other stages. Each has its own Pages, Live, Keeper, PostgreSQL and private networks. The script checks the selected volumes before startup. It skips the admin and every other stage. It needs no Docker access from inside Wiblet.

For an upgrade, set a fresh tag such as `WIBLET_DEV_VERSION=v2` in `.env` (replace any earlier value). Run `tools/bridge-stage.sh dev build`, then `tools/bridge-stage.sh dev stop` and `tools/bridge-stage.sh dev up`. The other settings are `WIBLET_TEST_VERSION` and `WIBLET_PRODUCTION_VERSION`. They default to `v1`. Keep old images and use a new tag each time. Tags are local and mutable. Global builds can overwrite them. After a failed upgrade, keep writes closed and use the previous tag only with compatible data. Otherwise restore the matching backup first.

This is one Compose project on one machine. A whole-project stop, a full disk, a Docker failure or a compromised admin can affect all stages. There is no remote-host mode. Using the same external service key by choice can affect real orders at that service.

### A whole copy, before it is published

The review in Wiblet shows the pages that change. This shows all of the copy as visitors would get it, in a window of its own. A copy never changes. To watch the draft while someone works on it, use [the full screen preview](user-guide.md#see-it-as-a-visitor), which needs none of this. With Node, `pnpm wiblet site all` shows copies too, and `pnpm wiblet site copies` shows nothing else. With Docker there is no such program yet.

Open the copy in Wiblet and choose **Open this copy**. A link does the same in a browser that is signed in: `http://127.0.0.1:4320/open/copy/` and the copy’s ID, such as `c-7`.

- **It is there for an hour,** and you are let in for 15 minutes at a time. Open it again to go on, or choose **End it**. [A request](../internal/publishing/README.md#a-copy-for-a-limited-time) can ask for up to a day.
- **It ends at once** when something goes live on that stage, or when `wiblet allow` takes a right there from anyone. Whoever still may can open it again.
- **A browser shows one copy at a time,** and asks before a second one takes its place.

**If you put back an older copy of a stage’s folder,** run `wiblet stages` before you start its site. A folder from before stages doesn’t say that it is private. What had ended there since can be open again for as long as it had left, a visit up to 15 minutes and a whole copy up to a day. Take a right there from someone and give it back, and both end. An older version of Wiblet that takes a right away on Production ends no whole copy there either.

**To go back to a copy of this repository from before stages,** know that its site program shows the test site to anyone on this computer, because it doesn’t know that a stage can be private. It can’t make or approve a copy once there are stages. Your content isn’t changed by either.

| It says | Do this |
| --- | --- |
| `There is no site yet` | [Import one](#import-a-site) first |
| `Test site still shows its pages to anyone, because it was started before this` | Restart it. With Docker, `docker compose up -d --force-recreate site`. With Node, stop `wiblet site` and start it again |
| `What answers at the address of … was started for another one` | That stage’s program has another port than the command. Set the same ports for both, and start it again. With Docker, `docker compose up -d` does |
| **This page can’t be shown just now**, on every page of a stage | Its folder has lost or damaged the file that says who may look. Run `wiblet stage <stage> private`, or `open`, whichever it was |
| `DEV_PORT isn’t a port`, or `… have to differ` | Use a number from 1 to 65535, and another one for each |
| `Nobody takes part in …` | Adding the stages was cut short, or every right there was taken away. Run `wiblet stages solo` or `team`, or give rights with `wiblet allow` |
| `The report “…” is missing`, on every copy | The program that reports isn’t running, has another version than the stage needs, or its token was removed. Start it, or run `wiblet stage production needs-nothing` |
| `There is a runner called … already` | Its token can’t be shown again. Remove the runner and make a new one. Copies then wait for a new report |
| `This site has stages`, from `wiblet publishing` | Use `wiblet stages`, `stage` and `allow`. They cover the test site too |
| **This site is private. Open it from Wiblet.**, in the browser | Use the `/open/` link in the first table, in the browser you signed in with |
| `There is no copy here that you can open` | You take no part in its stage, or something in it isn’t yours to see. Or there are no stages, or Wiblet runs in Docker, which shows no whole copies yet |
| **This copy isn’t open, or not any more**, in the browser | It ended or your 15 minutes are over. Use the link to the copy again |
| A whole copy’s link leads to a page that doesn’t answer | Start `pnpm wiblet site copies`, or `site all` |
| `There is nothing here that you can open` | You take no part in that stage, which `wiblet allow` changes. Or it shows something you can’t see |
| **Nothing has been published here yet**, on every page | Run `wiblet stages`. With Node, check that the sites are from the same checkout |

**To see submissions survive an outage,** start [a small program that keeps receipts](../apps/intake/README.md#try-it). It is for made-up ones, works with Node only, and is off unless you start it.

## Let an AI agent work on the site

An owner [lets it in on the **Agents** screen](user-guide.md#let-an-agent-work-on-your-site), which gives a token. Then connect the program, such as Claude Code, [to Docker or to Node](../apps/server/src/mcp/README.md#connect-it). With Docker nothing more has to be installed.

## Inventory before a backup or upgrade

Work from the installation’s directory with the same Docker context, Compose project name, profiles, files, overrides and environment that started it. If it used `-p` or `-f`, supply those options on every Compose command below. Check `docker context show` and `docker compose ls -a` first. Stop if the daemon or project differs. Prefixes such as `wiblet_` are examples. Searching by prefix misses renamed volumes, external storage and mounted folders.

Keep the output private and outside the checkout. The rendered configuration can contain sensitive settings. With the correct project selected, record its model and **actual** containers, including stopped setup services:

```sh
docker compose config
docker compose ps -a
docker compose ps -aq | while read -r id; do
  docker inspect --format '{{.Name}} {{.Config.Image}} {{.Image}} {{.State.StartedAt}}' "$id"
  docker inspect --format '{{range .Mounts}}{{println .Type .Name .Source .Destination .RW}}{{end}}' "$id"
done
git rev-parse HEAD
git status --short
```

Compare every service and mount with the model. Inspect each actual named volume with `docker volume inspect NAME` and record its driver, location and options. Include bind mount source paths, site code and files outside the checkout. Reconcile absent services and older volumes with the last inventory before proceeding. Record each stage’s **original build commit**, image tag and running image ID, and save those exact images for rollback. The checkout revision today may differ from all of them. Keep the Compose files, version settings and operator configuration with that record.

An inventory is only a list. Stop writers and databases for a consistent offline copy. Include admin data and private files, each stage’s records, private keys, Keeper, seed, delivery folder and pairing, plus any legacy shared volumes. Preserve file ownership and permissions. Keep the backup independently protected. Verify restoration on an isolated copy before changing the installation. No supported automated backup or shared-server conversion exists yet.

## Go back after an update

An update adds volumes and changes the database. To go back you need a copy of everything from before it, and the volumes that it added have to be empty again. Wiblet has no command for this yet, so it is by hand. **It was tried on Linux with bash, [not on a Mac and not with three stages](#what-was-tried-and-what-wasnt).** It is for Docker with the project name `wiblet`. A volume of another name, or a folder that you mounted, you copy yourself.

Run one block at a time, in Wiblet’s folder, all in the same terminal. **Stop at a line that begins with `FAILED`, and at any error.** A copy holds the passwords, and together with them your SSH keys can be opened. Keep it private, and let no agent read it.

### Make a copy before the update

Do this before `git pull`, because the copy notes which version it is from. If you pulled already but built nothing, run `git switch --detach 'main@{1}'` first, with the quotes. Check with `git log -1` that it is the version you had. The first block stops Wiblet and prints the name of the copy. **Write that name down.**

```sh
B="$HOME/wiblet-before-$(date +%Y%m%d-%H%M%S)"
T="$(basename "$B")"
docker compose stop && mkdir -m 700 "$B" && echo "This copy is $B"
```

```sh
git rev-parse HEAD > "$B/version"
docker volume ls -q | grep '^wiblet_' > "$B/volumes"
docker compose config --images | sort -u | grep '^wiblet-local' > "$B/images"
if [ -f .env ]; then cp -p .env "$B/env"; fi
while read -r i; do docker image tag "$i" "${i%%:*}:$T" || echo "FAILED $i"; done < "$B/images"
while read -r v; do
  docker run --rm --network none --user root --entrypoint tar -v "$v":/v:ro -v "$B":/back "wiblet-local-app:$T" -czf "/back/$v.tgz" -C /v . </dev/null && tar -tzf "$B/$v.tgz" > /dev/null && echo "kept $v" || echo "FAILED $v"
done < "$B/volumes"
```

Every volume has to come back as `kept`. If one doesn’t, don’t update: `docker compose up -d` starts Wiblet as it was. Your site’s folder in `projects/` isn’t in the copy. Keep it in [a repository of its own](#import-a-site).

Then update, a line at a time. If Git isn’t on `main`, as after going back once, run `git switch main` first.

```sh
git pull --ff-only
docker compose build
docker compose up -d
```

### Go back

**This takes back everything that anyone did in Wiblet since the copy.** It first makes a second copy, of how things are now, so that nothing is lost. These blocks can’t put that one back. Keep this page open in your browser, because the earlier version’s own guide may not have it. Put the name of your first copy in the first line. If you need a new terminal on the way, set `B`, `T` and `A` there again, `A` to the name that this prints.

```sh
B="$HOME/wiblet-before-20261226-093000"
T="$(basename "$B")"
A="$HOME/wiblet-after-$(date +%Y%m%d-%H%M%S)"
[ -s "$B/volumes" ] && docker compose down && mkdir -m 700 "$A" && echo "The second copy is $A" || echo "FAILED, look at $B"
```

```sh
git rev-parse HEAD > "$A/version"
docker volume ls -q | grep '^wiblet_' > "$A/volumes"
if [ -f .env ]; then cp -p .env "$A/env"; fi
while read -r v; do
  docker run --rm --network none --user root --entrypoint tar -v "$v":/v:ro -v "$A":/back "wiblet-local-app:$T" -czf "/back/$v.tgz" -C /v . </dev/null && tar -tzf "$A/$v.tgz" > /dev/null && echo "kept $v" || echo "FAILED $v"
done < "$A/volumes"
while read -r v; do tar -tzf "$B/$v.tgz" > /dev/null || echo "FAILED $v"; done < "$B/volumes"
```

**Go on only if both copies are whole,** without a `FAILED`. The next block puts back the version, its settings and its images:

```sh
if [ -s "$A/version" ] && git checkout --detach "$(cat "$B/version")"; then
  rm -f .env
  if [ -f "$B/env" ]; then cp -p "$B/env" .env; fi
  while read -r i; do docker image tag "${i%%:*}:$T" "$i" || echo "FAILED $i"; done < "$B/images"
else echo "FAILED, nothing was put back"; fi
```

This one puts back every volume from the first copy, and empties the ones that the update added:

```sh
[ -s "$A/volumes" ] && [ -s "$B/volumes" ] && docker compose down && sort -u "$A/volumes" "$B/volumes" | while read -r v; do
  if [ -f "$B/$v.tgz" ]; then fill="tar -xzf /back/$v.tgz -C /v"; else fill=true; fi
  docker run --rm --network none --user root --entrypoint sh -v "$v":/v -v "$B":/back:ro "wiblet-local-app:$T" -c "find /v -mindepth 1 -delete && $fill" </dev/null && echo "done $v" || echo "FAILED $v"
done || echo "FAILED, nothing was emptied. Look at the error, or set B, T and A again"
```

**Every volume has to come back as `done`.** If one doesn’t, don’t start Wiblet. Put right what it says and run that block again. Both copies stay as they are.

**Everyone’s access comes back as it was in the copy, too,** from the moment Wiblet starts. An agent that you ended since then can come in again with its old token, so stop any program that has one. So can a person whose access you took away, and with an old password. A key that you removed is back. Start Wiblet, look at **Agents**, **People**, **Source** and who may see each site before anyone else uses it, and end again what you had ended:

```sh
docker compose up -d --no-build
```

Keep both copies until you are sure, and the images that are called after the first one. `docker image prune -a` would delete them. To update again, begin with a new copy.

## If a volume is missing

With Docker, `wiblet_private` holds an installation’s secrets and `wiblet_database` its content. They belong together. A third, `wiblet_published`, holds what the test site shows, and `wiblet_published-dev` and `wiblet_published-production` hold the same for [the other stages](#three-stages). Those that begin with `wiblet_bridge-` are [the Bridge’s](#if-a-bridge-is-lost), and The ones with `wiblet_link-` hold nothing to keep. Nothing stops without them, but then [nothing more can be published](#publish-to-a-test-site). `wiblet_keys` holds what opens [your SSH keys](#a-private-repository): without it, add each key again. `wiblet_agents` and those with `wiblet_ask-` hold nothing to keep. `wiblet_media` holds [the documents](#documents): without it nobody can open or add one, and everything else goes on. Before the database starts, `prepare` compares them and stops if something is wrong. It never puts an empty one in place of one that is missing.

| `docker compose logs prepare` says | What happened |
| --- | --- |
| `… has been used, but its database volume is missing or empty` | The content isn’t here. Starting would have looked like a new installation |
| `… the volume with its private files is missing or empty` | The content is here, but not the passwords that open it |
| `… belongs to another installation than the private files` | The two come from different copies |
| `… has something else in it` | It has files, but not Wiblet’s mark. Another program uses this volume, or someone put files there |

Put the right volume back, then run `docker compose up -d`. If you have no copy and want to start again with nothing, `docker compose down --volumes` deletes them all. **There is no backup command yet.** [A copy by hand](#go-back-after-an-update) was tried on Linux only.

A first start that was cut short carries on at the next `up`. A half-written `installation.…` or `password.…` file may stay on the volume, and does nothing. If PostgreSQL had not finished making its files, they are set aside on the volume as `unfinished-…` and made again. The starting server and the commands take turns at setting up the database, so you can run `wiblet claim` straight after `up`. If one has waited a minute for its turn, it says so and stops.

## Documents

[Documents that people add](user-guide.md#documents) aren’t in the database. They are files in a folder of their own: the volume `wiblet_media` with Docker, and `.wiblet-local/installation/media/` with Node. An installation from before 25 December 2026 gets an empty one at its next start.

| To | Run |
| --- | --- |
| Read each one, and see whether all are there and whole | `wiblet documents` |
| Allow larger files, or more in all | Set `DOCUMENT_MB=50` or `DOCUMENTS_MB=10000`, in megabytes. With Docker as a line each in `.env` beside `compose.yaml`, then `docker compose up -d`. With Node, before `pnpm wiblet start`. Without them it is 20 for one and 2000 for all. One can be 200 at most. A file has to arrive at 50 kB a second or faster |

- **It stops before the disk is full.** Nothing is added once less than 1 GB would be free, because the database needs room too.
- **If the folder is missing, empty or another installation’s,** Wiblet starts without it and says so. No document can be added or opened. Everything else goes on, also what is published. Put the folder back and restart. If it is lost for good, `wiblet documents go-on` begins a new one. Then add the same files again: that mends the documents that were here, and makes a second entry for each, which you can remove.
- **Copy the database first, and the folder after it.** A file that nobody uses any more stays for a week, so none is missing in a copy made that way. A document added in between is in the folder and not in the database, which does no harm.
- **Put both back together.** With an earlier database alone, documents added since are gone from Media, and their files are deleted a week after Wiblet first starts that way. Until then, putting the right database back brings them back too.

## If a Bridge is lost

**Node.** Start independent page processes with `pnpm wiblet site dev`, `pnpm wiblet site test` and `pnpm wiblet site production` in separate terminals. Each starts its own Keeper, Live and PostgreSQL project. Stopping the last site for a stage stops only its server. `site all` is a developer shortcut with one shared page process. Node shares your account and filesystem.

Keep the whole installation and its containers and volumes together. A shared `bridge/keeper/state.json` is from the old layout. Stop before upgrading, take an offline backup and keep using the matching old version. There is no automatic migration. A missing stage container or mismatched files need the matching backup. Never remove a marker to restart pairing.

Beside each site runs a [live side](../apps/bridge/README.md), for forms and other things that visitors do. **Nothing is open to visitors yet, so nothing of theirs can be lost.** The pages don’t need it. `wiblet bridge` says how it is on each stage:

| It says | Do |
| --- | --- |
| `runs` | Nothing |
| `isn’t set up here` | Nothing. That stage isn’t set up: the test site comes with [`wiblet publishing`](#publish-to-a-test-site), all three with [`wiblet stages`](#three-stages) |
| `doesn’t run` | With Docker, `docker compose up -d`. For Development and Production it needs [the line in `.env`](#three-stages). With Node it runs beside `pnpm wiblet site`, for the stages that are served |
| `is being set up`, or `can’t be used just now` | It says why. If its database doesn’t answer, wait a moment. A damaged file has to come from a copy. If it stays, look at `docker compose ps` and `docker compose logs keeper bridge-db` |
| `has lost its database`, `isn’t the one that was paired with this Wiblet`, or `isn’t paired with this Wiblet` | One of its volumes, or `wiblet_private`, is missing, empty or from another day. For Test they are `wiblet_records-test`, `wiblet_keeper-test`, `wiblet_seed-test` and `wiblet_bridge-test`. Substitute `dev` or `production` for other stages. Check `docker compose logs prepare prepare-test` too. A refusal can stop a whole-project start. Use the scoped commands for healthy stages. Put back the ones that belong together with `wiblet_private`. **There is no other way yet.** It comes before the first form |
| `shared, missing or mismatched Bridge`, in `docker compose logs prepare-test`, after you put an earlier version back and updated again | The volumes that the later version had added weren’t emptied. Nothing is lost, so delete nothing. [Go back](#go-back) once more with every block there, and then update |
| `waits for you` | This installation’s own database was put back from an earlier copy. Look under **People** at who may do what, because an earlier copy can let someone in again. Then run the command it shows |

## Keys for services

Later, a plugin can need a key for a service, such as one that sends mail. **Nothing in Wiblet needs one yet,** so there is no screen for it, and don’t give it a real one. This is for whoever runs the computer. [The design](architecture/07b-secrets.md) says how a key is kept, and what that doesn’t protect from.

| What happened | Do |
| --- | --- |
| **Someone may have seen a key** | Make a new one at the service first, and give that to Wiblet. When Wiblet says that it works, end the old one at the service. Until then whoever has it can use it, whatever you do here |
| **A stage’s folder is lost,** so each key there says **Enter it again** | Nothing can open them any more, and nothing else was lost with them. Enter each one again. If [the stage isn’t the one that was paired](#if-a-bridge-is-lost), that comes first |
| **Someone may have seen a stage’s folder** | They can read its keys. Make new ones at each service. There is no command yet that gives the stage a new key pair |
| **Someone may have taken over the computer or the account that Wiblet runs in** | Make new keys at every service, first the ones that you set [as a file](#a-key-as-a-file). Those they could have sent to themselves. One that was entered before opens only for the addresses that it was entered for, and one that was entered since they could have caught |
| **Wiblet’s own database was put back from an earlier copy** | After `wiblet bridge go-on production` whatever was on its way there is let go, because something newer may be there already. **Keys** says what to enter or remove again |
| **A stage says that it belongs to another copy of Wiblet** | Its folder came from another installation. Put back the one that belongs here. If there is none, stop the stage and preserve its files. Restore a matching backup before entering any key |
| **You are unsure where a key will go** | Do not enter it. Ask the operator to verify the installation and stage. Wiblet has no independent fingerprint check yet. If you suspect someone has taken over the server, follow the recovery instructions above |

There is **no backup command yet.** A copy of the Bridge’s database has the keys sealed, and is no use without the stage’s folder.

### A key as a file

Instead of typing one, you can put it on the server. Then it never goes through the admin. It wins over one that was typed, and can’t be changed on the screen. **An owner still says yes to what it may be used for,** under **More** in **Keys**, and again if it is to go to another address. One that was entered is tied to its addresses, and one in a file only to that yes. [So each has its own weakness](architecture/07b-secrets.md#what-sealing-in-the-browser-does-and-doesnt). The name says what it is for: `wiblet_<stage>_<plugin>_<secret>`, such as `wiblet_production_mail_key`. The stages are `dev`, `test` and `production`.

**With Docker,** write the key into a file outside Wiblet’s folder, and add `compose.override.yaml` beside `compose.yaml`:

```yaml
services:
  live-production: # or live for the test site, and live-dev
    secrets: [wiblet_production_mail_key]
secrets:
  wiblet_production_mail_key: { file: /home/you/wiblet-keys/production-mail }
```

Then run `docker compose up -d --no-deps live-production` on a running installation. In the container user 1000 reads it. If your account has another number, make the file readable for all (`chmod 644`), in a folder that only you can open (`chmod 700`). After changing the file, run `docker compose up -d --no-deps --force-recreate live-production`.

**With Node,** give each stage its own folder and start its site separately, for example `WIBLET_SECRETS=/home/you/wiblet-keys/production pnpm wiblet site production`. The variable names the folder and is never the key itself. A change of the file counts at once.

## What is kept, and who can read it

`state.json` holds this installation’s ID, its database passwords and its session secret. They are made on this computer at the first start. The passwords and the secret are never printed or put in `compose.yaml`. The ID is in the database too, and Wiblet stops if the two disagree. Its first eight characters are [the installation’s name](#if-another-page-answers), which anyone on this computer can see. Knowing it opens nothing.

- **With Node** it is in `.wiblet-local/installation/`. Only your account can read it, and Git ignores it.
- **With Docker** it is on the `private` volume, readable by the container’s own user. PostgreSQL reads its password from a file on its own volume. Anyone who can use Docker on this computer can read both.

**Only this computer’s operator can get a code.** The command uses the database administrator’s password. What answers requests can’t make a code or read one: the database keeps its SHA-256 and answers only whether a try is right. The person, their ownership and the spent code are stored together or not at all, so two claims at once make one owner. What was typed is not logged.

**What the containers can do.** Wiblet runs as an ordinary user with no extra rights and no access to Docker. It can’t reach the internet: connections and name lookups from inside fail. Only `fetch` can, which reads a repository when an owner asks. It has no key, no secret, no part of your site and no way to the other containers. `keys` opens an SSH key and lends it to `fetch` for one fetch, and has no network. `make` makes the folder of a new site in `projects/`, as whoever that folder belongs to. It has no network either, and nothing from outside reaches it. **Wiblet itself can reach programs on this computer that listen beyond `127.0.0.1`,** such as a file share or a development server open to your network. Docker has no setting that closes this and still lets your browser in. A firewall on the computer can. Only `127.0.0.1` leads in, and the database has no port at all. The container of each site gets one volume, which it can only read, and no secrets of Wiblet’s. `draw` runs the site’s own code when pages are drawn for publishing. It has no network at all, and one volume with nothing but the socket that Wiblet asks on. So no stage can read what another shows. That volume holds [the key](../internal/publishing/README.md#who-may-look) that opens that one stage. `docker compose up preview` runs a project’s code in a container of its own, which has no secrets and can’t reach the other containers. It, the sites, the database and [the Bridge](../apps/bridge/README.md)’s containers can reach the same programs on this computer. Only a stage’s database listens on its records network. Its Keeper and Live are the only other members. The admin shares a separate front network with each page server for publication checks.

## What was tried, and what wasn’t

`pnpm test:container` follows the Docker path from nothing, with images built beforehand and no pull allowed. Last run on 24/12/2026, on Linux x86-64 with Docker 29.10.2 and Compose 5.8.1:

```text
SERVICE   STATE     PORTS
db        running   5432/tcp
prepare   exited
wiblet    running   127.0.0.1:35101->4320/tcp

From inside: a public address, no answer. A public name, EAI_AGAIN. A program on this computer that listens beyond 127.0.0.1, reached.
✔ one command starts it offline, and only this computer can reach it
/tmp/broken/template/site.ts:1:23: There is no ./components/covr.ts beside template/site.ts.
    import { cover } from './components/covr.ts';
  To fix it: correct the import, or create /tmp/broken/template/components/covr.ts. The closest file there is cover.ts.
Ninefold Yard is imported: 7 fields, 3 pictures and what its fields can choose from: artists (3).
It has no exhibitions yet, because fixtures aren’t imported. The owner can create the first exhibition at http://127.0.0.1:35101/workbench/.
✔ claim, empty inventory, broken import, import, first exhibition, and a restart
✔ a first start cut short carries on
prepare-1  | This installation has been used, but its database volume is missing or empty.
prepare-1  | Nothing was changed. docs/setup.md says what to do, under “If a volume is missing”.
prepare-1  | The database volume belongs to another installation than the private files.
prepare-1  | Nothing was changed. docs/setup.md says what to do, under “If a volume is missing”.
prepare-1  | The database volume has an installation in it, but the volume with its private files is missing or empty.
prepare-1  | Nothing was changed. docs/setup.md says what to do, under “If a volume is missing”.
✔ one volume without the other, or a stranger’s, is refused and left alone
✔ the project tools work in the container with no database
```

Since then it also connects an agent with the settings on the **Agents** screen, and stops Wiblet under it.

On the same computer a container on Docker’s ordinary network did reach that public address, so the difference is this setup’s.

- **[The same check runs for every pull request](../CONTRIBUTING.md#pull-request-enforcement),** after a plain `docker compose build`, on Linux with x86-64 and with ARM.
- **It also updates the site** while a page is open: a new label arrives without a reload, and what was typed stays. By hand, an installation made with an earlier copy of Wiblet took the newer one and then an update, on Linux. An update killed half-way there changed nothing.
- **[Going back after an update](#go-back-after-an-update)** was done by hand on 26/12/2026, on Linux x86-64 in bash with an invented site, by running the blocks there. Only the images were built another way, because Debian’s packages couldn’t be had. From the version of 25 December and from the one just before this, every row, page and file of the earlier copy came back the same, and the next update ran. Not on a Mac, not with three stages.
- **On a Mac** it was [run once by its owner](evidence/g1a/README.md#the-owners-run-on-a-mac), with OrbStack, before the fixes that came of it.
- **Not tried:** Docker Desktop, an unplugged computer, Podman, a restart of the computer, a full disk, or a person who has never seen this guide.
- **Not built:** HTTPS, use from another computer, a command for backup and restore, a new password for whoever claimed Wiblet, sending mail, replacing a site by a different project, installing plugins, a published command line, and publishing anywhere but the test site. The [delivery plan](roadmap.md) says what comes next.
