# Deploying a website

Developers push to the website’s git repository. Wiblet builds each new commit and runs it on a test website, with a copy of what’s live. When you’re happy with it, you put that same build live.

- **Code comes from git. Content stays in Wiblet.** A deploy never changes what people wrote, and publishing never needs a deploy.
- **The live website runs by itself.** It has its own copy of the code and the content, so it carries on when the admin is off, updating or broken.
- **A broken build can’t go live.** The live website starts the new build beside the one that’s running and has it draw every published page. Only then does it take over, with no gap for visitors.

## Set it up

You need a server with Docker, and three addresses with something in front that does the HTTPS, such as Coolify, Traefik, Caddy or a Cloudflare Tunnel:

| Address | Goes to | Such as |
| --- | --- | --- |
| The website | Port 4800 | `www.example.com` |
| The admin | Port 4700 | `admin.example.com` |
| The test website | Port 4801, on the admin | `test.example.com` |

Wiblet’s folder has a `compose.yaml` that runs all of it. Put the settings in a file called `.env` beside it:

```sh
WIBLET_SITE_KEY=…                                # From: openssl rand -base64 32
WIBLET_ADDRESS=https://admin.example.com
WIBLET_SITE_ADDRESS=https://www.example.com
WIBLET_TEST_ADDRESS=https://test.example.com
```

Then start it, and read the admin’s log for the link that makes the first account:

```sh
docker compose up -d --build
docker compose logs admin
```

[The admin on a server](on-a-server.md) has the rest of its settings.

To try it on your own computer first, run `npm run server` in Wiblet’s folder. That needs git but not Docker, and it keeps everything in `.wiblet/server`. The addresses are `http://localhost:4700`, `4800` and `4801`.

## Connect the repository

An owner opens **Deploy** in the admin and gives the repository’s address.

- **A private repository** needs Wiblet’s key first. The screen shows it. On GitHub, add it under **Settings**, **Deploy keys**, and leave **Allow write access** off. The key can only read that one repository.
- **The branch** is the repository’s main one unless you say.
- **The folder** is only for a website that isn’t at the top of its repository.

Commit `package-lock.json`, because Wiblet installs exactly what’s in it.

**Building runs the repository’s code on your server.** Connect only one whose authors you trust. The build doesn’t get any of Wiblet’s settings, and packages can’t run install scripts. The test website can only open its own files.

## Push, look, put it live

1. **Push to the branch.** Wiblet looks for a new commit every minute. It installs the packages, runs `npm run build`, and starts the result on the test website. If the build fails, the screen shows what it said, and both websites stay as they were.
2. **Open the test website** from the Deploy screen. It shows what’s live with the new code, and pages that nobody has published yet. It’s private: the button lets your browser in for a week, and search engines are told to stay out. If the new code fails on something that’s live, the screen says which page.
3. **Put this live** sends that same build to the live website. It isn’t built again, so what you looked at is what visitors get.

An agent can do all of this too, except connect a repository. Putting a build live needs an agent that may publish.

**To go back,** put an older build live from the list. The website keeps its last few builds. The content stays as it is now.

A new page shows on the test website with the words its code starts with. It appears in the admin once its code is live, and visitors see it once someone publishes it.

## Nothing is published that would break the website

The admin’s server draws the drafts, with the code that’s live and a copy of what’s live. The live website never draws one.

When someone presses **Publish**, Wiblet tries it out there first. It draws the page as visitors would get it, and then every other page, because others may show it too. If any of them fails, never finishes or runs out of memory, nothing is published, and the message says which page and why. A page that was broken already doesn’t stop you from publishing others.

That happens in a process of its own, with limits on its time and memory. The code there can only open its own files, and it gets none of Wiblet’s settings, nor the website’s own.

### Pages that need one of the website’s settings

Some code can’t draw a page without a setting that only the live website has, such as a shop’s address. Wiblet never copies those to the admin’s server.

- **You can still publish the page.** The live website draws just that page itself first, with its own settings. If that fails, nothing is published. This finds errors, but not a page that never finishes, because the live website can’t stop itself.
- **You can’t see its drafts** until you give the admin’s server a stand-in. Put `WIBLET_STAND_IN_` in front of the setting’s name, such as `WIBLET_STAND_IN_SHOP_URL=https://shop.example`. With Docker, `admin.env` beside `compose.yaml` is a place for it.

With a stand-in, the page is also tried beside the admin like any other. The test website gets the same stand-ins. Make one up, or use a test key. Don’t use the real one, because code that nobody has looked at yet runs on the test website.

Wiblet needs its own copy of the live code for this, which it keeps from when it built it. If that’s ever lost, it says so, and putting a build live brings it back.

## When something goes wrong

- **Pages that failed for visitors** are at the top of the Deploy screen, as the live website counted them since it last started.
- **If the live website stops by itself,** it starts again within a second or so. Its own log says why it stopped.
- **If the repository can’t be read,** nothing new is built and everything else carries on.

## Settings

The website’s container takes `WIBLET_SITE_KEY`, `WIBLET_SITE_ADDRESS`, `WIBLET_DATA`, `HOST` and `PORT`. Your own code and [plugins](plugins.md#settings-and-secrets) can read any other setting that you give that container, and `website.env` beside `compose.yaml` is a place for them. The test website only gets [stand-ins](#pages-that-need-one-of-the-websites-settings).

`WIBLET_SITE_ADDRESS` is the address the sitemap and each page’s canonical link point at. Give it before the website goes live: until it has one, the website leaves those out rather than taking the address from the `Host` a request carries, so no one can point your pages at another domain.

The admin’s container also takes these, for [drawing drafts](#nothing-is-published-that-would-break-the-website):

| Setting | What it’s for | Unless you say |
| --- | --- | --- |
| `WIBLET_PREVIEW_TIMEOUT` | How long one page may take to draw, in milliseconds | 8000 |
| `WIBLET_TRY_TIMEOUT` | How long all the pages may take together, before something is published | 60000 |
| `WIBLET_PREVIEW_MEMORY` | How much memory it gets, in MB | 512 |
| `WIBLET_PREVIEW_IDLE` | How long it stays ready after the last draft, in milliseconds | 60000 |

It takes `WIBLET_TEST_ADDRESS` and `WIBLET_TEST_PORT`, which is 4801 unless you say. Without an address for the test website, nothing can be connected.

## What isn’t here yet

- Wiblet looks for commits by itself. There’s no address for GitHub to tell it about one.
- There’s one test website, for one branch.
