# On Coolify

[Coolify](https://coolify.io) runs Wiblet from its repository: it makes the passwords, does the HTTPS and shows the logs. The live website and the admin are two applications there, so updating the admin never restarts the live website.

| | The website | The admin |
| --- | --- | --- |
| Compose file | `/compose.coolify-website.yaml` | `/compose.coolify-admin.yaml` |
| Runs | The live website, its database and its backups | The admin, the draft website, their database and their backups |
| Addresses | `https://www.example.com`, to port 4800 | `https://admin.example.com`, to port 4700, and `https://draft.example.com`, to port 4801 |

A server with 4 GB of memory is comfortable for both.

## What you need

- **Coolify with a server,** and three addresses that lead to it.
- **Wiblet’s repository,** `https://github.com/wibletworks/wiblet`. Anyone can read it, so Coolify needs no key. If you run a copy of your own that’s private, make a key in Coolify under **Keys & Tokens**, and add its public half on GitHub under **Settings**, **Deploy keys**. Leave **Allow write access** off.

## 1. The website

1. Make an application from Wiblet’s repository, with the **Docker Compose** build pack and `/compose.coolify-website.yaml`.
2. Under **Domains**, give `website` its address with the port behind it: `https://www.example.com:4800`. Visitors don’t type the port. It only tells Coolify where to send them.
3. Under **Environment Variables**, set `WIBLET_SITE_ADDRESS` to that address without the port.
4. Deploy it.

The address now says **Nothing here yet**. That’s right: its code comes from the admin.

## 2. The admin

1. Make a second application the same way, with `/compose.coolify-admin.yaml`.
2. Give `admin` both of its addresses: `https://admin.example.com:4700` and `https://draft.example.com:4801`.
3. Set these, each address without its port:

| Setting | What it is |
| --- | --- |
| `WIBLET_SITE_KEY` | What the website’s application calls `SERVICE_HEX_64_SITEKEY`. Copy it from there |
| `WIBLET_SITE_ADDRESS` | The website’s address |
| `WIBLET_ADDRESS` | The admin’s address |
| `WIBLET_TEST_ADDRESS` | The draft website’s address |

4. Deploy it, and open the log of `admin` for the link that makes the first account. Then [connect the website’s repository](deploying.md#connect-the-repository).

To let people sign in with accounts they already have, such as Authentik’s, the redirect URI is `WIBLET_ADDRESS` with `/signed-in` after it, such as `https://admin.example.com/signed-in`. [Signing in](signing-in.md#use-accounts-you-already-have) has the rest.

If the website is on another server, also set `WIBLET_SITE_URL` to its `https://` address. On the same one, the admin finds it by itself.

## Two Wiblets on one server

Give each one a Docker network of its own. On a shared one, an admin could find the other Wiblet’s website.

1. In Coolify, under **Destinations**, add one on that server, with a network name that nothing else has.
2. Choose that destination when you make the second Wiblet’s two applications.
3. Set `WIBLET_NETWORK` to the network’s name on both of them.

With only one Wiblet, leave `WIBLET_NETWORK` out.

## Beside something else on the server

Without a limit, a build of your website may take all the memory and processor there is. To leave room for what else runs there, set these on each application, and then deploy it:

| Setting | What it limits |
| --- | --- |
| `WIBLET_MEMORY` | The memory of `website` or `admin`, such as `512m` or `1400m`. The admin builds your website, so give it at least `1200m` |
| `WIBLET_DATABASE_MEMORY` | The memory of its database, and of its backup, each, such as `256m` |
| `WIBLET_CPUS` | How many processor cores each container may use, such as `1` |

They don’t cover the minute when Coolify builds Wiblet itself. Leave one out for no limit.

## When something else does the HTTPS

Another proxy or a tunnel can sit in front of Coolify. Then start the addresses under **Domains** with `http://`, and leave the settings on `https://`, because that’s what people open. What’s in front has to pass on WebSockets and the address that people typed, and [wait long enough](two-servers.md#https).

Don’t let it ask people to sign in before they reach the admin. The admin does that itself, and agents and `npx wiblet connect` can’t get past another sign-in.

## Look after it

- **To update,** press **Redeploy**: the website first, and then the admin. The live website is away for a few seconds when you update it, and not when you update the admin.
- **Backups** are made every day, into a volume called `website-backups` or `admin-backups`. [Copy them somewhere else](backups.md#copy-them-somewhere-else) too, such as with Coolify’s own backups of a volume.
- **To make one now,** open a terminal in `website-backup` or `admin-backup` and run `sh /scripts/backup.sh now`.
- **To put one back,** stop the container of `website` or `admin` on the server with `docker stop`, and leave the others running. In the terminal of its backup, run `sh /scripts/backup.sh restore` with the name of the backup. Then press **Restart**.
- **Keep a copy of both applications’ settings** in a password manager. [Backups](backups.md#whats-in-one) says why.
