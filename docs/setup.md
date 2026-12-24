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

## What is kept, and who can read it

`.wiblet-local/installation/state.json` holds this installation’s ID, its database passwords and its session secret. They are made on this computer at the first start, only your account can read the file, Git ignores it, and nothing prints them. The ID is in the database too. Wiblet stops if the two disagree, or if a database it has set up before is empty. A first start that was interrupted carries on when you repeat it.

**Only this computer’s operator can get a code.** The command uses the database administrator’s password from that file. The server can’t make a code or read one: the database keeps its SHA-256 and answers only whether a try is right. The person, their ownership and the spent code are stored together or not at all, so two claims at once make one owner. What was typed is not logged.
