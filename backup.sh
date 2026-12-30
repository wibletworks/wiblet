#!/bin/sh
# Backs up a database and the folder beside it, once a day, into /backups. The compose files run it, and docs/backups.md explains it.
#   sh /backup.sh           one now, unless there's a new one, and then every day
#   sh /backup.sh now       only one, now
#   sh /backup.sh check     whether there's one from the last day or so
#   sh /backup.sh restore website-2026-12-30-0412
#                           puts one back, in place of what's there
set -eu
umask 077
DAYS=${WIBLET_BACKUP_DAYS:-14}

backup() {
  one=/backups/$NAME-$(date -u +%F-%H%M)
  # Each is finished under another name first, so a half of one never looks whole.
  pg_dump -Fc -f "$one.dump.part"
  # What can be made again stays out: the code that's checked out, packages, and what the test website runs. It says 1 if a file went away meanwhile, such as an old build.
  tar -czf "$one.tar.gz.part" -C /data --exclude='./builds/.new-*' --exclude=./deploy/code --exclude=./deploy/npm --exclude=./deploy/home --exclude=./drafts --exclude=./test-database --exclude=./test/builds . || [ $? -eq 1 ]
  mv "$one.dump.part" "$one.dump"
  mv "$one.tar.gz.part" "$one.tar.gz"
  find /backups -maxdepth 1 -name "$NAME-*" -mtime +"$DAYS" -delete
  echo "Backed up to $(basename "$one").dump and .tar.gz"
}

restore() {
  one=/backups/$1
  case $1 in "$NAME"-*) ;; *) echo "That isn't a backup of the $NAME. Give its name without .dump or .tar.gz, such as $NAME-2026-12-30-0412."; exit 1 ;; esac
  if [ ! -f "$one.dump" ] || [ ! -f "$one.tar.gz" ]; then echo "There's no $1.dump with a $1.tar.gz in the backups folder. There are:"; ls /backups; exit 1; fi
  until pg_isready -q; do sleep 1; done
  if [ "$(psql -d postgres -Atc "SELECT count(*) FROM pg_stat_activity WHERE datname = '$PGDATABASE' AND pid <> pg_backend_pid()")" != 0 ]; then echo "The $NAME is still using its database. Stop it first: docker compose stop $NAME"; exit 1; fi
  # Both have to be whole before anything is replaced.
  pg_restore -l "$one.dump" > /dev/null
  tar -tzf "$one.tar.gz" > /dev/null
  psql -q -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$PGDATABASE\"" -c "CREATE DATABASE \"$PGDATABASE\""
  pg_restore -d "$PGDATABASE" --no-owner --no-privileges --exit-on-error "$one.dump"
  find /data -mindepth 1 -delete
  tar -xzf "$one.tar.gz" -C /data
  echo "Put back $1. Start the $NAME again: docker compose up -d"
}

# Whether one is newer than so many minutes.
newer() { find /backups -maxdepth 1 -name "$NAME-*.tar.gz" -mmin -"$1" | grep -q .; }

case ${1:-daily} in
  now) backup ;;
  check) newer 1560 ;;
  restore) restore "${2:?Say which one, such as $NAME-2026-12-30-0412}" ;;
  daily)
    until pg_isready -q; do sleep 2; done
    # Starting again soon after the last one is no reason for another.
    while newer 1200; do sleep 3600; done
    while :; do
      if sh "$0" now; then sleep 86400; else echo "The backup of the $NAME failed. It tries again in an hour." >&2; sleep 3600; fi
    done ;;
  *) echo "There's no $1. There are now, check and restore."; exit 1 ;;
esac
