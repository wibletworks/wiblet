# Bringing a site in from Git

For whoever changes how Wiblet reaches a repository. [The first launch](../../../../docs/architecture/22a-first-launch.md) has the design and its reasons.

**Not in use yet.** [`../origin/`](../origin/origin.ts) asks them, and keeps where a site comes from. Nothing in Wiblet starts that yet. The Docker image gets the files with the rest of the server, but no container runs them, and it has neither Git nor OpenSSH.

Three programs answer the admin, each at a socket of its own once they are in Docker. With Node each is started for one question. None has a port.

| Program | Is asked for | Never has |
| --- | --- | --- |
| [`fetch.ts`](fetch.ts) | The branches of a repository, or the files of one | A key. It is lent an SSH agent that signs |
| [`keys.ts`](keys.ts) | A new key, taking one in, lending it, forgetting it | A use for a network |
| [`make.ts`](make.ts) | A folder for a new site in `projects/`, from [`starter/blank`](../../../../starter/blank/README.md) | A network, a secret, anything from outside but a name |

| File | What |
| --- | --- |
| [`address.ts`](address.ts) | Takes an address apart, and puts it together for Git and for people. Everything else gets the parts |
| [`askpass.sh`](askpass.sh) | Gives `ssh-add` the passphrase once, and nothing the second time |
| [`servers.ts`](servers.ts) | The four hosts that Wiblet knows, with the fingerprints from their own pages, and where each has its deploy keys |
| [`reach.ts`](reach.ts) | Which computers may be asked: public ones, and those in `WIBLET_GIT_NEARBY` |
| [`objects.ts`](objects.ts) | Reads a commit’s list and its files out of a bare repository, and says what was left out |
| [`programs.ts`](programs.ts) | What each program is asked and answers, and how long and how large that may be. **Whoever asks one of them goes through this** |
| [`wire.ts`](wire.ts) | One question and one answer on a line that stays open. Closing it ends what it was for |

**`fetch` never makes a checkout.** It fetches one commit into an empty bare repository, reads the list, then the files, and answers with names and bytes. So no hook, filter, link or submodule of a stranger’s gets to run or to write. Git and SSH get none of this computer’s settings.

## Set by whoever runs this computer

| Variable | For |
| --- | --- |
| `WIBLET_GIT_NEARBY` | Servers inside your own network that may be asked, such as `git.home.example git.box.example:2222`. Without a port, every port of that server. All others there are refused, because a browser says where to go |
| `WIBLET_GIT_CA` | A file with the certificate of your own authority, for `https://` addresses |

**For whoever writes what asks them:** `askOf` in `programs.ts` hands a program that it starts only `PATH` and what is in `env`, so these two have to be passed on. `keys` also needs `WIBLET_SECRETS`, the folder of its secrets, and `WIBLET_AGENTS`, the folder where an agent is lent. `fetch` needs the second too, to use a key. If `WIBLET_FETCH`, `WIBLET_KEYS` or `WIBLET_MAKE` names a socket, that is asked instead.

- **The folder in `WIBLET_AGENTS`** has to belong to the account that `keys` runs as and be closed to everyone else. Its path can’t have a space, a quote, `$`, `` ` `` or `\`, nor more than 86 bytes, because on a Mac a socket’s whole path has 103 at the most.
- **`askOf` gives `null`** if the program isn’t there or says nothing that can be read. If it takes too long, that is `null` at a socket, and with Node mostly `failed`.
- **Call `close()`** on every answer once you have it, or its program and its line stay. For `lend`, wait until the fetch is over: that takes the key back.

## Limits

| What | Limit |
| --- | --- |
| One fetch | Two minutes in all. Up to 30 seconds of it to read an SSH server’s keys, 15 for a server to answer at all, and over HTTPS 20 with next to nothing coming. In Docker one at a time |
| What it may unpack | 256 MB on disk. With Node also about 600 MB of memory, looked at once a second with `ps`. Without `ps` a fetch is stopped at the first look, after a second. A shorter one gets through |
| An SSH server of someone’s own | From OpenSSH 9.8 on it holds off an address that tried too often without getting in, for some seconds or minutes. Each fetch asks for its keys first, which counts as three tries. It then reads as `unreachable`, or as `no-access` if the holding off starts between that and Git’s own connection |
| Whoever asks | Waits half a minute longer than `fetch` allows itself, and takes 50 MB, so that what it says always arrives. For `keys` it is a minute, for `make` 75 seconds, and 1 MB each |
| Files in a repository | 20,000 |
| Folders | It finds a `wiblet.json` however far in, but not in `node_modules`, below a name with a dot in front, or where a folder’s name has one of `\ : * ? " < > \|`, ends in a space or a dot, or is one that Windows keeps for itself, such as `aux`. `folders` has the first 100, the nearest first, and any other can be asked for by name. It never looks into the file: that is [the check’s work](../../../../docs/architecture/22a-first-launch.md#whether-it-fits-this-wiblet) |
| Branches | The first 500. One is left out if its name has anything but letters without accents, digits and `_ . / # + @ = -`, doesn’t start with a letter, a digit or `_`, has `./` in it, or is longer than 200 characters |
| What is left out | The first 200 are named. Names with a dot in front and `node_modules` are left out without a word |
| Files of a site | 2,000, with 40 MB in all. One over 5 MB, or more than 40 names deep, is left out and named |
| A key that is lent | Two and a half minutes, also when `keys` was ended by force and couldn’t take it back. The agent stays then, without the key. Opening it may take 20 seconds |

These hold for as long as `fetch` runs. If it is ended by force, as when the computer runs out of memory, Git can go on until the repository’s server stops sending. In Docker it ends with the container.

Over `https://` it takes Git 2.37 or newer, because an older one looks a server’s name up a second time. `ssh-add` gets a key’s passphrase in its environment, for the moment it takes to open the key: only the same account and an administrator can read it there. `keys` needs OpenSSH, and so does `fetch` for an SSH address. With Node `fetch` also needs `ps`.

## What an answer means

When it goes well, `look` answers with `branches`, the usual one first. `take` answers with the commit, the folder, the `names` with their bytes, and `left`, which is what was left out and why. If several folders have a `wiblet.json` and the top has none, `take` answers with `folders` instead, and is asked again with one of them.

**Branches, folders and names are a stranger’s words.**

| Field | How long | Can have |
| --- | --- | --- |
| `branches` | 200 characters | Letters without accents, digits and `_ . / # + @ = -` |
| `folder`, `folders`, `names` | 500 characters | Any script, spaces and other signs, also `'`, `` ` ``, `$`, `&`, `;` and a `-` in front, so quote it before it goes into a command. None of `\ : * ? " < > \|`, nothing that a terminal obeys, and no line break |
| `left` | 200 characters | Any name at all, also with `..`, `\` and `:`. What a terminal obeys, and a line break, show as `·`. It is to show, and never a path to use |
| The bytes of a file | 5 MB | Anything |

Everything else is our own word, a number, a fingerprint or a day. `askOf` doesn’t look at any of it, so whoever asks checks and cuts it again, as if `fetch` had been taken over. Before an agent reads any of it, it is marked as content and no instruction, as [`src/mcp`](../mcp/README.md) does, and without invisible characters.

If something goes wrong, `problem` has one word for it. What a server or Git said is never in it.

| `problem` | Means |
| --- | --- |
| `address` | The address, branch, folder or key isn’t one that can be asked for, or a key was given and `WIBLET_AGENTS` isn’t set. Nobody was asked |
| `no-branch`, `no-folder` | There is no such branch, or no `wiblet.json` in that folder. `take` also says `no-branch` where nothing was pushed yet |
| `empty`, `no-site` | Nothing was pushed to it yet, or it has no `wiblet.json`. With `no-site`, `which` says what it looks like instead, if the names of its files show it, such as `Next.js` |
| `unreachable`, `certificate`, `moved`, `inside` | The server doesn’t answer, can’t prove who it is, sends you elsewhere, or is inside this network and nobody allowed it. `certificate` also comes when the file in `WIBLET_GIT_CA` can’t be read |
| `unknown-server`, `other-server` | Nobody said yes to this server yet, or it shows other keys than the ones that Wiblet knows or that were agreed to. `shown` has the fingerprints that it shows, unless another server answered in the middle of a fetch. After `other-server` nobody may be offered them to say yes to |
| `locked`, `refused-key`, `no-access` | It wants a key, doesn’t take this one, or has no such repository for it. Over `https://` one that isn’t there is `locked` too, because a server doesn’t say which it is |
| `too-large`, `too-long`, `busy`, `failed` | A limit, another fetch, or something else |
| `old-git` | This computer has no Git, or for an address with `https://` one that is older than 2.37 |

| `problem` of `keys` | Means |
| --- | --- |
| `bad-key`, `bad-passphrase` | It isn’t a private key that OpenSSH can read, or the passphrase doesn’t open it |
| `putty`, `public-half`, `key-kind` | It is in PuTTY’s own format, it is the public half, or it is a kind that can’t be used from here, such as one on a hardware token |
| `lost-key` | The key’s secret isn’t here, or the sealed text was changed or belongs to another key, server or installation |
| `busy` | Four others have a line open, which only happens in Docker. A key that is lent counts until its line is closed |
| `failed` | Something else, such as a key that takes too long to open |

`keys` can’t tell a damaged key with a passphrase from a wrong passphrase.

## Test it

`test/git-fetch.test.ts` and `test/git-keys.test.ts` make a repository, an SSH server and a web server on this computer, with keys made for the one test. They need Git 2.37 or newer, `openssl`, `ps`, and OpenSSH with its server at `/usr/sbin/sshd`:

```sh
node --test apps/server/test/git-fetch.test.ts apps/server/test/git-keys.test.ts
```
