# Set up Wiblet on your computer

**A private prototype for [G1A](roadmap.md), for one computer and invented content.** It has no hosting, HTTPS, publishing, backup or upgrade path. Don’t put real content or a password you use elsewhere in it.

An installation starts empty: no people, site, content or plugins. You claim it with a code that only someone at this computer can get. To see invented content without any of this, use the [local example](../apps/server/README.md#run-it) instead. The two never share a database.

## Start it with Node

You need Node 24, pnpm 12.30.1 and Docker Compose, with the PostgreSQL image named in [`compose.yaml`](../apps/server/compose.yaml) already loaded. From the repository root:

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm wiblet start
```

Open <http://127.0.0.1:4320/workbench/>. `localhost` is refused. Ctrl+C stops Wiblet and its database and keeps everything. Set `PORT` for another port, on `claim` too.

## Claim it

1. The page says **Claim this installation**. In a second terminal, in the same folder, run `pnpm wiblet claim`. It prints a code such as `7KQ2-M9XD-4TRA`.
2. Type the code, your name, an email address and a password of at least 16 characters. Capitals, spaces and dashes in the code don’t matter. No mail is sent, so the address can be invented.
3. Choose **Claim it**. You are signed in as the owner, on **This installation**.

**This installation** lists what is in it: the site, how many exhibitions, and the plugins. In a new one each says there is none. The screen reads this from the server when you open it, when you return to the window and every few seconds. Only the owner sees it. Nothing can install a plugin yet, so that list stays empty.

| It says | Do this |
| --- | --- |
| **That code isn’t right, or it has ended** | Check it. A code lasts 15 minutes, works once and ends after five wrong tries. Running the command again replaces it |
| **This installation has an owner now** | Someone claimed it. If that’s you, sign in. Claiming never opens again |
| **The server didn’t give a clear answer** | Try again. If the first try worked, you are asked to sign in |
| `This installation has an owner already` | The same, from the command |
| `This installation’s database is missing or empty` | Its Docker volume has gone. Put it back. Wiblet won’t start an empty one in its place |
| `This database belongs to another installation` | The private files and the volume are from different copies. Bring back the pair |

**There is no password reset.** If you lose the password of an installation with nothing in it you need, delete the volume and `.wiblet-local/installation/` together and start again.

## Import a site

Nothing is imported for you. There is an invented site to try in [`projects/gallery`](../projects/gallery/README.md), and its guide shows how to preview, check and change it first. With the installation claimed:

```sh
pnpm wiblet import projects/gallery
```

This runs the project’s own `check`, then stores its name, fields, artists, pictures and page template, all or none. The server can keep running. You become the site’s owner, with the right to create exhibitions and use every artist and picture in it.

- **There are no exhibitions yet.** The project’s fixtures are for trying its pages, so they stay behind. An exhibition’s history starts with a person’s own edit.
- **The site’s code is trusted from then on.** Its template runs in the admin of whoever is signed in, and can do whatever they can. It isn’t in a sandbox. That is why only this command can import, and never a web request. Import only a project you would run as a program.
- **One site for each installation, once.** Repeating the import of the same files changes nothing. This version can’t update, replace or remove a site. To try a changed project, use a new installation.

Go back to the browser. Within a few seconds the site’s name is at the top left and **Exhibitions** is there to use, without a reload. Choose **Create exhibition**, fill in the fields and see them on the site’s own page. At phone width the page shows as a phone would.

| It says | Do this |
| --- | --- |
| A file, a line and **To fix it** | The project didn’t pass its check. Correct it and repeat. Nothing was stored |
| `Nobody owns this installation yet` | Claim it first |
| `… is here already, from other files than these` | The project has changed since. It can’t be updated yet |
| `This installation already has a site` | That one stays |

## Try it with two people

`pnpm wiblet add-colleague` makes **Kit Example, an invented second person**, for trying two-person editing on one computer. It isn’t an invitation, and there is no screen for people yet.

1. Create at least one exhibition, then run the command.
2. It prints where Kit’s sign-in details are. Only your account can read that file, and the password is never printed.
3. Sign in as Kit in another browser, or a private window: one browser has one person at a time. Open the same exhibition in both. A change one saves appears in the other within a few seconds.

Kit can edit every exhibition there is now, use every artist and picture, and create exhibitions, but doesn’t own the site or see **This installation**. Run it again to include newer exhibitions. That also gives back any access you took away. An exhibition Kit creates is Kit’s alone: the owner can’t open it, and there is no way to share one yet.

## What is kept, and who can read it

`.wiblet-local/installation/state.json` holds this installation’s ID, its database passwords and its session secret. They are made on this computer at the first start, only your account can read the file, Git ignores it, and nothing prints them. The ID is in the database too. Wiblet stops if the two disagree, or if a database it has set up before is empty. A first start that was interrupted carries on when you repeat it.

**Only this computer’s operator can get a code.** The command uses the database administrator’s password from that file. The server can’t make a code or read one: the database keeps its SHA-256 and answers only whether a try is right. The person, their ownership and the spent code are stored together or not at all, so two claims at once make one owner. What was typed is not logged.
