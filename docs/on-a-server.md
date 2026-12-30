# The admin on a server

On your own computer, only you can open the admin. On a server, people and agents anywhere can use it, and nobody gets in without an account.

The website doesn’t need it. If the admin is off, being updated or gone, the website carries on with what was published.

## What you need

- **A website that’s running** from a build. [Go live](building-a-website.md#go-live) says how.
- **An address for the admin,** such as `admin.example.com`, separate from the website’s.
- **Something in front that does the HTTPS,** such as Coolify, Traefik, Caddy or a Cloudflare Tunnel. Wiblet doesn’t do that itself. It has to pass on WebSockets and the address that people typed, which these do unless you change it.
- **A Postgres database,** version 15 or newer, for the drafts, the history, the people and their agents.
- **Storage that outlasts an update,** for the media library and the builds.

## Settings

| Setting | What it’s for |
| --- | --- |
| `WIBLET_ADDRESS` | Needed. Where people open the admin, such as `https://admin.example.com` |
| `WIBLET_SITE_URL` | Needed. Where the admin reaches the website. It can be a private address, such as `http://website:4800` |
| `WIBLET_SITE_KEY` | Needed. The same key that the website was started with |
| `WIBLET_ADMIN_DATABASE_URL` | Needed. The admin’s own database, such as `postgres://admin:password@db.example.com/admin?sslmode=verify-full` |
| `WIBLET_DATA` | Needed. A folder for the media library and the builds. The image has `/data` |
| `WIBLET_SITE_ADDRESS` | Where people open the website, if `WIBLET_SITE_URL` is private |
| `HOST` | `127.0.0.1` unless you say. The image has `0.0.0.0` |
| `PORT` | The port, 4700 unless you say. The image always uses 4700 |

Without `WIBLET_ADDRESS`, Wiblet refuses to answer other computers at all, so it can’t be left open by mistake.

Set `WIBLET_SITE_ADDRESS` (or `WIBLET_SITE_URL` when it’s the public one) before the website goes live. Until it has an address, the website leaves the canonical link out of each page and the absolute URLs out of its sitemap, rather than trusting the address a request carries. That keeps someone from pointing your pages at their own domain with a forged `Host` header. On your own computer, where the address is `localhost`, it fills them in as before.

## The admin’s database

The admin and the website each have a database of their own. Neither needs the other’s, so give nothing else the admin’s address. It holds everyone’s email address, and the secret of the provider that people sign in with, if there is one.

- **Its user only has to own the database:** `CREATE ROLE admin LOGIN PASSWORD '…'`, then `CREATE DATABASE admin OWNER admin`.
- **Connect straight to Postgres,** or through a pooler that keeps each connection to itself. One that shares them between transactions, such as PgBouncer’s transaction mode, doesn’t work.
- **One admin uses it at a time.** A second one waits until the first has stopped, and says so in its log. It answers `/health` meanwhile, so an update that starts the new one before it stops the old one works.
- **If the database goes away,** the admin says that it can’t reach it, and the website carries on. What people were typing stays on their screens as **Saving…**, and it’s saved when the database is back. If the admin itself stops before then, that part is lost.

On your own computer there’s nothing to install. Wiblet brings a small Postgres and keeps it in the admin’s folder. It takes about 250 MB of memory. It isn’t made for a server: if the computer loses power, it can lose the last things that were saved.

### From before there was one

The admin used to keep all of this in `wiblet.db`, in its folder. The first time it starts with an empty database, it copies everything across: the drafts, the history, the accounts, the agents and the builds. Nobody has to sign in again. If anything in there doesn’t fit, nothing is copied, the admin doesn’t start, and it says what stopped it.

The file stays where it is, as it was. Stop the old admin before you start the new one, because what it saves after that isn’t copied. Going back to the older Wiblet brings back what was in the file, without anything newer. Once you’re sure that you won’t, delete `wiblet.db` and the files beside it that start with the same name.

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

- **Back up** the admin’s database and its folder, the website’s folder and [the website’s database](deploying.md#back-it-up). Git has none of them. With `compose.yaml`, this puts the admin’s database in one file:

  ```sh
  docker compose exec -T admin-database pg_dump -U admin -Fc admin > admin-$(date +%F).dump
  ```

  To put it back, stop the admin and put it into an empty database. **This deletes what’s there now,** so make a backup of that first:

  ```sh
  docker compose stop admin
  docker compose exec -T admin-database psql -U admin -d postgres -c 'DROP DATABASE admin WITH (FORCE)' -c 'CREATE DATABASE admin'
  docker compose exec -T admin-database pg_restore -U admin -d admin --no-owner --no-privileges < admin-2026-12-30.dump
  docker compose start admin
  ```
- **Keep `WIBLET_SITE_KEY` somewhere else than the backups.** It opens [the website’s secrets](plugins.md#where-secrets-are-kept), so a backup of the website’s folder is no use without it, to you or to a thief.
- **To update,** build the new version and start it with the same database and folder. The live website isn’t touched. An older Wiblet refuses a database that a newer one has changed, so keep a backup from before if you may want to go back.
- **To bring what you have on your own computer,** stop Wiblet there and copy its admin folder to the server’s, before the admin first starts there. For a website in its own folder that’s `.wiblet/admin`, and for the docs website it’s `.wiblet` in Wiblet’s folder. When the server’s database has nothing in it yet, the admin copies everything from that folder into it, with the accounts and agents. Then delete `admin-database` from the folder.
- **To work on the website with its real content,** [copy what’s live to your computer](building-a-website.md#run-the-whole-site-with-its-real-content).
- **To check that it’s running,** ask for `/health`.
- **Drafts are drawn on the admin’s server,** never by the live website, and everything is tried out there before it’s published. It needs no setup. [Deploying a website](deploying.md#nothing-is-published-that-would-break-the-website) says how it works, and the limits you can change.

## What isn’t here yet

- An admin works with one website at a time.
