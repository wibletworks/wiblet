# The website and the admin on two servers

The live website and the admin don’t have to share a server. Apart, neither can take the other down: visitors keep the website while the admin is busy, updating or off.

The website’s server knows nothing that would let anyone into the admin’s. The other way round isn’t so: the admin puts code and content on the website, so whoever gets into the admin’s server can too. Look after that one the most.

| | The website’s server | The admin’s server |
| --- | --- | --- |
| Runs | The live website and its database | The admin, the draft website and the admin’s database |
| Keeps | What’s published, what visitors sent, and the live website’s secrets | Drafts, the history, people, the media library and the builds |
| Address | `www.example.com` | `admin.example.com` and `draft.example.com` |
| Needs | 1 GB of memory is plenty for a small website, which takes about 150 MB | 4 GB is comfortable, because it builds the website and draws its drafts |

The admin calls the website at its public address, over HTTPS. The website never calls the admin, so its server needs to know nothing about the other one.

[Everything on one server](deploying.md) is simpler, and you can move later.

## What you need

- **Two servers with Docker,** and Wiblet’s folder on each.
- **Three addresses,** pointed at the right server.
- **Something on each server that does the HTTPS,** and passes everything on to Wiblet. [Below](#https) is one way.

## 1. The website’s server

In Wiblet’s folder, make a file called `.env`:

```sh
COMPOSE_FILE=compose.website.yaml
WIBLET_SITE_KEY=…                                # From: openssl rand -base64 32
WIBLET_SITE_ADDRESS=https://www.example.com
WIBLET_DATABASE_PASSWORD=…                       # From: openssl rand -hex 32
```

Then start it:

```sh
docker compose up -d --build
```

The website’s address now says **Nothing here yet**. That’s right: its code comes from the admin.

## 2. The admin’s server

Its `.env` has the same `WIBLET_SITE_KEY`. That key is what lets the admin publish, so send it over in a safe way, such as a password manager.

```sh
COMPOSE_FILE=compose.admin.yaml
WIBLET_SITE_KEY=…                                # The same one
WIBLET_SITE_ADDRESS=https://www.example.com
WIBLET_ADDRESS=https://admin.example.com
WIBLET_TEST_ADDRESS=https://draft.example.com
WIBLET_ADMIN_DATABASE_PASSWORD=…                 # From: openssl rand -hex 32
```

Start it, and read its log for the link that makes the first account:

```sh
docker compose up -d --build
docker compose logs admin
```

From there it’s the same as on one server: [connect the repository, look at the draft website and put it live](deploying.md#connect-the-repository). Keys that the website’s code needs go [under Secrets](plugins.md#settings-and-secrets), so you don’t have to sign in to the website’s server for them.

## HTTPS

Any of Coolify, Traefik, Caddy or a Cloudflare Tunnel can do it. Wiblet only answers the server it’s on, so nobody can go round them. With [Caddy](https://caddyserver.com) installed on both servers, this is all that `/etc/caddy/Caddyfile` needs, and Caddy gets the certificates by itself:

```
# On the website's server
www.example.com {
  reverse_proxy localhost:4800
}
```

```
# On the admin's server
admin.example.com {
  reverse_proxy localhost:4700
}
draft.example.com {
  reverse_proxy localhost:4801
}
```

- **Leave `/_wiblet` reachable on the website.** That’s where the admin calls it. Every call needs the key.
- **Let large files through,** up to 30 MB for a picture, and more for a build with many files in it. Caddy and Traefik do unless you change them. Nginx stops at 1 MB until you set `client_max_body_size`. Cloudflare stops at 100 MB on its free plan.
- **Give it time.** Going live can take a minute on a website with a lot of pages, because each one is drawn first. If what’s in front stops waiting, the website carries on, and the admin waits up to a minute more for it. After that it says so: look at the Deploy screen again a moment later.

The admin refuses to start with an `http://` address for a website on another server, because the key would travel in the open.

## When one of them is off

- **The admin’s server:** visitors notice nothing. Pages, pictures, redirects and forms all work, also after the website’s server restarts. What people send with a form shows in the admin once it’s back.
- **The website’s server:** visitors have no website. People can still write in the admin, and drafts are saved. They can publish again once it’s back.

## Look after them

- **Back up both.** Each server does it once a day by itself, and you copy the files somewhere else. [Backups](backups.md) says how, and how to put one back.
- **Update one at a time:** get the new Wiblet, then `docker compose up -d --build`. Update the website’s server first. If the two are too far apart to understand each other, the admin says so and publishes nothing, and the website carries on.

## Move from one server to two

The website moves, and the admin stays where it is.

1. Set up the website’s server as above, up to `docker compose up`, with the same `WIBLET_SITE_KEY`. A different one couldn’t open the website’s secrets.
2. On the old server, make a backup: `docker compose exec website-backup sh /scripts/backup.sh now`. Copy its two files into `backups` on the new one.
3. On the new server, [put it back](backups.md#put-one-back), and start it. It has the code, the content, the answers and the secrets.
4. Point the website’s address at the new server, and wait until it’s there.
5. On the old server, add `COMPOSE_FILE=compose.admin.yaml` and `COMPOSE_PROJECT_NAME=wiblet-server` to `.env`. The second one keeps the admin’s data where it is. Then run `docker compose up -d --remove-orphans`, which also takes away the old website’s containers. Their data stays until you delete it, and so do the `website-` files in `backups`.

What visitors send between steps 2 and 4 stays on the old server, and so does anything that’s published before step 5. Do it at a quiet time, and publish nothing meanwhile.

## With Coolify

Add both servers to Coolify, and make one application on each from Wiblet’s repository, with the **Dockerfile** build pack.

| | The website | The admin |
| --- | --- | --- |
| Dockerfile | `/website.Dockerfile` | `/Dockerfile` |
| Port | 4800 | 4700, and 4801 for the draft website |
| Storage | `/data` | `/data` |
| Settings | `WIBLET_SITE_KEY`, `WIBLET_SITE_ADDRESS`, `WIBLET_DATABASE_URL` | [These](on-a-server.md#settings), with the website’s `https://` address as `WIBLET_SITE_URL`, and `WIBLET_TEST_ADDRESS` |
| Database | A Postgres on the same server | Another one, on this server |

Coolify can back up the databases. The `/data` folders aren’t in that, so back those up too.
