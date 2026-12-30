# Backups

Wiblet’s compose files make a backup every day by themselves. Copying it to another place is up to you, and without that, a server that’s gone takes its backups with it.

## What’s in one

| | The website’s | The admin’s |
| --- | --- | --- |
| `….dump` | What its plugins keep, such as what visitors sent with a form | Drafts, the history, people, their agents and the settings |
| `….tar.gz` | What’s published, its pictures, redirects and secrets, and its last few builds | The media library, the builds, the key for the repository, and the test website’s content |

Neither has `.env` in it. Keep a copy of that in a password manager, above all `WIBLET_SITE_KEY`: without it, nobody can open the website’s secrets, and you’d have to set each one again. Keep it apart from the backups, because together they give the secrets away.

The website’s code isn’t only here. It’s in your git repository too.

## Where they are

In `backups`, in Wiblet’s folder, with the day and the time in UTC in each name. After 14 days they’re deleted, or after as many as you put in `.env` as `WIBLET_BACKUP_DAYS`.

- **To make one now,** such as before an update: `docker compose exec website-backup sh /backup.sh now`, and the same with `admin-backup`.
- **To see that it works,** look at `docker compose ps`. A backup service that’s **unhealthy** hasn’t made one for more than a day. `docker compose logs website-backup` says why.

## Copy them somewhere else

Do this every day, from a machine that isn’t one of the servers, so that whoever gets into a server can’t delete the copies too:

```sh
rsync -a root@www.example.com:/path/to/wiblet/backups/ ./wiblet-backups/
```

They hold people’s names, email addresses and messages, so keep them as safe as the servers.

## Put one back

**This replaces everything that’s there now,** on this server or a new one. On a new one, first put Wiblet’s folder, `.env` with the same `WIBLET_SITE_KEY`, and the two files in `backups` there.

For the website:

```sh
docker compose stop website
docker compose run --rm website-backup sh /backup.sh restore website-2026-12-30-0412
docker compose up -d
```

For the admin, it’s the same with `admin`:

```sh
docker compose stop admin
docker compose run --rm admin-backup sh /backup.sh restore admin-2026-12-30-0412
docker compose up -d
```

- **It checks both files first,** and refuses while the website or the admin is still using the database.
- **After the website’s,** anything published since then shows as **Unpublished changes** in the admin. Publish it again. What visitors sent since then is gone.
- **After the admin’s,** the website stays as it is. The admin sees what’s live there, also what it has no memory of publishing.
- **Try it once,** on a spare server or your own computer. A backup that nobody has put back is only a hope.

## If you run it another way

Back up the same four things: each database with `pg_dump -Fc`, and each `WIBLET_DATA` folder. Do the database first and the folder right after.

To put a dump back, stop what uses it, and put it into an empty database with `pg_restore --no-owner --no-privileges`. The website gives each plugin its own tables again by itself. On your own computer, copying the website’s folder while Wiblet is stopped is enough.
