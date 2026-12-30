# The admin on a server

On your own computer, only you can open the admin. On a server, people and agents anywhere can use it, and nobody gets in without an account.

The website doesn’t need it. If the admin is off, being updated or gone, the website carries on with what was published.

## What you need

- **A website that’s running** from a build. [Go live](building-a-website.md#go-live) says how.
- **An address for the admin,** such as `admin.example.com`, separate from the website’s.
- **Something in front that does the HTTPS,** such as Coolify, Traefik, Caddy or a Cloudflare Tunnel. Wiblet doesn’t do that itself. It has to pass on WebSockets and the address that people typed, which these do unless you change it.
- **Storage that outlasts an update,** for the drafts, the history and the media library.

## Settings

| Setting | What it’s for |
| --- | --- |
| `WIBLET_ADDRESS` | Needed. Where people open the admin, such as `https://admin.example.com` |
| `WIBLET_SITE_URL` | Needed. Where the admin reaches the website. It can be a private address, such as `http://website:4800` |
| `WIBLET_SITE_KEY` | Needed. The same key that the website was started with |
| `WIBLET_DATA` | Needed. A folder for the drafts, the history and the media library. The image has `/data` |
| `WIBLET_SITE_ADDRESS` | Where people open the website, if `WIBLET_SITE_URL` is private |
| `HOST` | `127.0.0.1` unless you say. The image has `0.0.0.0` |
| `PORT` | The port, 4700 unless you say. The image always uses 4700 |

Without `WIBLET_ADDRESS`, Wiblet refuses to answer other computers at all, so it can’t be left open by mistake.

Set `WIBLET_SITE_ADDRESS` (or `WIBLET_SITE_URL` when it’s the public one) before the website goes live. Until it has an address, the website leaves the canonical link out of each page and the absolute URLs out of its sitemap, rather than trusting the address a request carries. That keeps someone from pointing your pages at their own domain with a forged `Host` header. On your own computer, where the address is `localhost`, it fills them in as before.

## Run it in a container

[Deploying a website](deploying.md) has the quickest way: one file that runs the admin, a test website and the live website.

For the admin alone, Wiblet’s folder has a `Dockerfile`. It needs the settings above, storage at `/data`, and port 4700. In Coolify, make an application from Wiblet’s repository with the **Dockerfile** build pack, set its port to 4700, add the settings, and add storage at `/data`.

Make a key with `openssl rand -base64 32`, and keep it out of git.

To run it without a container, you need Node 24:

```sh
npm ci && npm run build:ui
node apps/admin/src/main.ts
```

## Make the first account

Open the admin’s log. The first time, it has a link:

```
Nobody has made an account yet. Whoever opens this makes the first one, and is the owner:

  https://admin.example.com/join#…
```

Until someone uses it, the admin does nothing for anyone. It works once, for 7 days. Starting the admin again makes a new one and stops the old one.

Then [invite people, or use the accounts you already have](signing-in.md), and [connect your agents](connecting-an-agent.md). If nobody can sign in any more, run `node apps/admin/src/main.ts password` in the container.

## Look after it

- **Back up** the admin’s folder, the website’s folder and [the website’s database](deploying.md#back-it-up). Git has none of them. For the admin’s, stop it first, or copy the whole folder at once, because the newest changes can be in the files beside `wiblet.db`.
- **To update,** build the new version and start it with the same folder. The live website isn’t touched.
- **To bring what you have on your own computer,** stop Wiblet there and copy its admin folder to the server’s. For a website in its own folder that’s `.wiblet/admin`, and for the docs website it’s `.wiblet` in Wiblet’s folder. The accounts and agents come too.
- **To work on the website with its real content,** [copy what’s live to your computer](building-a-website.md#run-the-whole-site-with-its-real-content).
- **To check that it’s running,** ask for `/health`.
- **Drafts are drawn on the admin’s server,** never by the live website, and everything is tried out there before it’s published. It needs no setup. [Deploying a website](deploying.md#nothing-is-published-that-would-break-the-website) says how it works, and the limits you can change.

## What isn’t here yet

- An admin works with one website at a time.
