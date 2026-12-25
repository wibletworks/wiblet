# Every command

What each `wiblet` command does, what it changes and what it needs. [Set up Wiblet](../setup.md) and [the guides for building a site](../README.md#build-a-site) say when to use which.

## How to type them

This page writes `wiblet …`. In a terminal, in your copy of the Wiblet repository, type:

| Wiblet runs with | Type |
| --- | --- |
| Docker | `docker compose exec wiblet wiblet …`, while it runs |
| Node | `pnpm wiblet …`. It starts the database by itself |

- **Use the one that Wiblet already runs with.** They are [two installations that don’t know of each other](../setup.md#start-it-with-node), and `pnpm wiblet` with most commands makes a new, empty one if there is none. `check`, `preview` and `build` need no installation, so either will do.
- **A project folder** is the one with `wiblet.json`, such as `projects/gallery`. With Docker it has to be in this copy’s `projects/`, because the container sees nothing else of your computer.
- **A command that worked ends with status `0`,** and one that didn’t with `1` and a reason.
- **Without a command, or with too few or too many words after it,** `wiblet` lists them all.
- **Whoever can type these runs the installation.** They ask for no password. The ordinary commands do not read or print your passwords. The explicit [trusted local TypeScript check](#wiblet-check-project-folder) is different: the compiler can follow and quote files outside the project.

| Command | For | Changes |
| --- | --- | --- |
| [`preview`](#wiblet-preview-project-folder), [`check`](#wiblet-check-project-folder), [`build`](#wiblet-build-project-folder-new-folder) | Working on a site’s files. They need no installation | Nothing in Wiblet |
| [`import`](#wiblet-import-project-folder), [`update`](#wiblet-update-project-folder-code), [`fields`](#wiblet-fields), [`add-content`](#wiblet-add-content-folder-code) | Bringing a site and its content in | The site, or its drafts |
| [`publishing`](#wiblet-publishing-solo-or-team), [`stages`](#wiblet-stages-solo-or-team), [`stage`](#wiblet-stage-stage-setting), [`allow`](#wiblet-allow-email-stage-rights), [`runner`](#wiblet-runner-check-remove), [`site`](#wiblet-site-stage) | Where a site goes, and who may send it there | Rights and settings. None of them publishes |
| [`start`](#wiblet-start), [`claim`](#wiblet-claim), [`add-colleague`](#wiblet-add-colleague), [`end-sessions`](#wiblet-end-sessions-email), [`bridge`](#wiblet-bridge), [`prepare`](#wiblet-prepare) | The installation | See each |

**No command publishes, approves or deletes anything.** People do the first two in the browser.

## Work on a site’s files

These run the project’s own code on your computer, so use them on a project you trust. They need no database, account or network.

### `wiblet preview <project folder>`

Shows the pages with the project’s fixtures at <http://127.0.0.1:4321/>, and follows as you save. `localhost` is refused. Ctrl+C stops it. If a save breaks something, the last page that worked stays, with a bar that says why.

With Docker, type `docker compose up preview` instead, with `PROJECT=projects/name` in front for another project than the gallery. The container that Wiblet runs in can’t show a preview, and says so.

### `wiblet check <project folder>`

Reads all of the project and draws every page, for editors and for visitors, filled in and empty. A mistake comes with its file, its line and **To fix it**. After what is sound, **Worth a look** lists what is probably a mistake and stops nothing. [What it looks at](../../projects/gallery/README.md#break-an-import-then-find-it).

With Docker and no installation: `docker compose run --rm --no-deps preview wiblet check projects/name`.

Ordinary `check` skips full TypeScript and says `Not checked: types`. A developer working locally may choose `pnpm wiblet check projects/name --trusted-local-types` **only for a project and configuration they trust**. This runs the installed TypeScript compiler outside the project file guard: it can follow configurations, paths, references and declaration files elsewhere on the computer and quote them in messages. It is not allowed in an installation or container. Do not use it for a supplied site, in an agent's automatic checks, or as part of an import, update or preview. See [the React guide](../react-pages.md#5-check-it).

### `wiblet build <project folder> [new folder]`

Writes the pages, drawn with the fixtures, to `dist/` in the project or to the folder you name. It is for looking at and comparing, and can’t be published. The folder has to be new, or one that it made before. With Docker nothing can be written to `projects/`, so name another folder, [such as `/tmp/build`](../../projects/gallery/README.md#with-docker-instead-of-node), and copy it out.

## Bring a site in

These need [a claimed installation](../setup.md#claim-it).

### `wiblet import <project folder>`

Runs `check`, then brings the site in, all or none: its name, fields, lists, pictures, page design and the pages it starts with. No fixtures. One installation has one site, for good. The same files again change nothing. [Import a site](../setup.md#import-a-site).

### `wiblet update <project folder> [code]`

Brings a changed version of the same project in. **Without a code it changes nothing:** it says what it would do, and ends with the same command and a code. That does exactly what was shown, or nothing if anything has changed since. What people wrote stays. Visitors see a new design once someone publishes it. [Update a site](../setup.md#update-a-site).

### `wiblet fields`

Prints the site’s ID, its collections and every field that a file with content can fill in, also those an owner added in the admin. For a long list to choose from, it shows the first 20.

### `wiblet add-content <folder> [code]`

Brings in the entries and pictures of a `content.json`, as drafts. As with `update`, it only says what it would do until you give it the code. A repeat adds what is new and leaves the rest alone. [Bring in content](../import.md).

## Send it out

### `wiblet publishing [solo or team]`

Opens the test site, and says who may prepare, approve and publish there. With `solo`, or nothing, the owner does all three. With `team`, the owner prepares, and [an invented second person](../setup.md#try-it-with-two-people) approves and publishes. Running it with the other word switches, and ends approvals that haven’t gone out. Once there are stages, `stages` takes its place. [Publish to a test site](../setup.md#publish-to-a-test-site).

### `wiblet stages [solo or team]`

Adds what is missing of three stages: Development, Test site and Production. Without a word, who may do what stays as it was. The first time it makes a test site you had private. [Three stages](../setup.md#three-stages).

### `wiblet stage <stage> <setting>`

Changes one setting of one stage, after `wiblet stages`. `<stage>` is `dev`, `test` or `production`. Each change ends the approvals there that haven’t gone out. [What each is for](../setup.md#three-stages).

| Setting | The stage |
| --- | --- |
| `open`, `private` | Is open to anyone on this computer, or only to people who take part there |
| `search`, `no-search` | Lets search engines list its pages, or asks them not to |
| `after-test`, `any-time` | `production` only. Takes only pages that Test site serves at that moment and that were checked there, or takes any |
| `together`, `apart` | `production` only. Can be approved in one act with the same pages for Test site, or needs its own approval |
| `needs <check> <version>`, `needs-nothing` | `production` only. Takes only copies that this version of [a check of yours](#wiblet-runner-check-remove) has passed, or waits for none |
| `front <address>`, `no-fronts` | Is checked at another address on this computer too, such as a cache in front of it. With Node, and on an open stage, only |

### `wiblet allow <email> <stage> <rights>`

After `wiblet stages`: says what one person may do on one stage, in place of what they could: `prepare`, `approve` and `publish`, as many as you want, or `nothing`. It holds until an owner gives them another job under **People**.

```sh
wiblet allow kit@example.test production approve publish
```

### `wiblet runner <check> [remove]`

Makes the token of a program of yours that checks copies before they go out, or, with `remove`, ends it. The name is what `needs` uses. **The token is shown once,** and whoever has it can read copies that wait for this check. [An example of such a program](../../tools/phone-controls/README.md).

### `wiblet site [stage]`

With Node only: serves the test site, or `dev`, `test`, `production`, `copies`, or `all`. It goes on when Wiblet stops. Ctrl+C stops it. With Docker the test site runs by itself, and the others once [`.env` says that there are three](../setup.md#three-stages).

## Run the installation

### `wiblet start`

With Node: starts Wiblet and its database at <http://127.0.0.1:4320/workbench/>. Ctrl+C stops both and keeps everything. With Docker, `docker compose up -d` does this.

### `wiblet claim`

Prints a code that makes whoever types it in the browser the owner. It lasts 15 minutes, works once and replaces an earlier one. After that nobody can claim this installation again. [Claim it](../setup.md#claim-it).

### `wiblet add-colleague`

Makes Kit Example, an invented second person, for trying two people on one computer. It prints where Kit’s sign-in details are. [Try it with two people](../setup.md#try-it-with-two-people). To let in someone real, use **People** in the browser.

### `wiblet end-sessions <email>`

Signs that person out of every browser at once. They can sign in again. What they hadn’t saved is lost.

### `wiblet bridge`

Shows whether each stage’s Bridge is running. Use `wiblet bridge go-on <stage>` only when [the recovery instructions](../setup.md#if-a-bridge-is-lost) call for it.

Use `wiblet bridge key <stage>` to check the fingerprint of the public key Wiblet uses to seal service keys for that stage. It also reports whether Wiblet’s database has the same key. For example, `wiblet bridge key production` checks Production. See [Keys for services](../setup.md#keys-for-services) if the fingerprints differ.

### `wiblet documents [go-on]`

Reads each document that people added, and says whether all are there and whole. If the folder they are in is lost for good, `go-on` begins a new one, and Wiblet goes on without the old files. [Documents](../setup.md#documents).

### `wiblet prepare`

Only `docker compose up` runs this. It makes the secrets of a new installation, and stops if the volumes don’t belong together.

## Ports

Everything answers on this computer only, at `127.0.0.1`. Put a variable before the command, each time: `PORT=4400 pnpm wiblet start`. With Docker, put it before `docker compose up` or in the file `.env` beside `compose.yaml`.

| Variable | Without it | What is there |
| --- | --- | --- |
| `PORT` | 4320 | The admin |
| `PREVIEW_PORT` | 4321 | `preview` |
| `SITE_PORT` | 4322 | Test site |
| `DEV_PORT` | 4323 | Development |
| `PRODUCTION_PORT` | 4324 | Production |
| `COPIES_PORT` | 4328 | Whole copies. With Node only |

One setting isn’t a port: `WIBLET_SOURCE` [says where the source of a changed Wiblet is](../setup.md#if-you-change-wiblet).

`publishing` keeps the address of its first time. `stages` takes the ports that are set when you run it, so set them each time, or in `.env` with Docker. A copy made for an old address has to be made again.
