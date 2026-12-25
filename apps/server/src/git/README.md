# Bringing a site in from Git

For whoever changes how Wiblet reaches a repository. [The first launch](../../../../docs/architecture/22a-first-launch.md) has the design and its reasons.

[`../origin/`](../origin/origin.ts) asks them: it keeps where a site comes from, and is behind the first launch, **Settings → Source** and the commands `new`, `connect`, `pull`, `keys`, `trust` and `forget`.

Three programs answer it, each at a socket of its own in Docker. With Node each is started for one question. None has a port.

| Program | Is asked for | Never has |
| --- | --- | --- |
| [`fetch.ts`](fetch.ts) | The branches of a repository, or the files of one | A key. It is lent an SSH agent that signs |
| [`keys.ts`](keys.ts) | A new key, taking one in, lending it, forgetting it | A use for a network |
| [`make.ts`](make.ts) | A folder for a new site in `projects/`, from [`starter/blank`](../../../../starter/blank/README.md) | A network, a secret, anything from outside but a name |

| File | What |
| --- | --- |
| [`address.ts`](address.ts) | Takes an address apart, and puts it together for Git and for people. Everything else gets the parts |
| [`servers.ts`](servers.ts) | The four hosts that Wiblet knows, with the fingerprints from their own pages, and where each has its deploy keys |
| [`reach.ts`](reach.ts) | Which computers may be asked: public ones, and those in `WIBLET_GIT_NEARBY` |
| [`objects.ts`](objects.ts) | Reads a commit’s list and its files out of a bare repository, and says what was left out |
| [`programs.ts`](programs.ts) | What each program is asked and answers, and how long and how large that may be. **Whoever asks one of them goes through this** |
| [`wire.ts`](wire.ts) | One question and one answer on a line that stays open. Closing it ends what it was for |

**`fetch` never makes a checkout.** It fetches one commit into an empty bare repository, reads the list, then the files, and answers with names and bytes. So no hook, filter, link or submodule of a stranger’s gets to run or to write. Git and SSH get none of this computer’s settings.

## Set by whoever runs this computer

| Variable | For |
| --- | --- |
| `WIBLET_GIT_NEARBY` | Servers inside your own network that may be asked, such as `git.home.example git.box.example:2222`. All others there are refused, because a browser says where to go |
| `WIBLET_GIT_CA` | A file with the certificate of your own authority, for `https://` addresses |

## Limits

| What | Limit |
| --- | --- |
| One fetch | Two minutes in all. Up to 30 seconds of it to read an SSH server’s keys, 15 for a server to answer at all, and over HTTPS 20 with next to nothing coming. In Docker one at a time |
| What it may unpack | 256 MB on disk. With Node also about 600 MB of memory, looked at once a second with `ps`. Without `ps` nothing is fetched |
| Whoever asks | Waits half a minute longer than `fetch` allows itself, and takes 50 MB, so that what it says always arrives. For `keys` it is a minute, for `make` 75 seconds, and 1 MB each |
| Files in a repository | 20,000 |
| Folders | It finds a `wiblet.json` however far in, but not in `node_modules` or below a name with a dot in front. `folders` has the first 100, the nearest first, and any other can be asked for by name. It never looks into the file: that is [the check’s work](../../../../docs/architecture/22a-first-launch.md#whether-it-fits-this-wiblet) |
| Files of a site | 2,000, with 40 MB in all. One over 5 MB is left out and named |
| A key that is lent | Two and a half minutes, also when `keys` was ended by force and couldn’t take it back. The agent stays then, without the key |

These hold for as long as `fetch` runs. If it is ended by force, as when the computer runs out of memory, Git can go on until the server stops. In Docker it ends with the container.

Over `https://` it takes Git 2.37 or newer, because an older one looks a server’s name up a second time. `ssh-add` gets a key’s passphrase in its environment, for the moment it takes to open the key: only the same account can read it there.

## What an answer means

`fetch` gives one word for what went wrong. It never passes on what a server or Git said.

| `problem` | Means |
| --- | --- |
| `address`, `no-branch`, `no-folder` | There is nothing under that name |
| `empty`, `no-site` | Nothing was pushed to it yet, or it has no `wiblet.json`. `which` then says what it looks like instead, such as `Next.js`, by the names of its files alone |
| `unreachable`, `certificate`, `moved`, `inside` | The server doesn’t answer, can’t prove who it is, sends you elsewhere, or is inside this network and nobody allowed it |
| `unknown-server`, `other-server` | Nobody said yes to this server yet, or it shows other keys than the ones that were agreed to. `shown` has their fingerprints |
| `locked`, `refused-key`, `no-access` | It wants a key, doesn’t take this one, or has no such repository for it |
| `too-large`, `too-long`, `busy`, `failed` | A limit, another fetch, or something else |
| `old-git` | This computer’s Git is older than 2.37 |

`keys` says `bad-key`, `bad-passphrase`, `putty`, `public-half`, `key-kind` or `lost-key`. The last means that the key’s secret isn’t here, or that the sealed text belongs to another key, server or installation. It can’t tell a damaged key with a passphrase from a wrong passphrase.

## Test it

`test/git-fetch.test.ts` and `test/git-keys.test.ts` make a repository, an SSH server and a web server on this computer, with keys made for the one test. They need Git and OpenSSH’s server at `/usr/sbin/sshd`:

```sh
node --test apps/server/test/git-fetch.test.ts apps/server/test/git-keys.test.ts
```
