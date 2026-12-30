#!/bin/sh
# Backs up a database and the folder beside it, once a day, into /backups. The compose files run it, and docs/backups.md explains it.
#   sh /scripts/backup.sh           one now, unless there's a new one, and then every day
#   sh /scripts/backup.sh now       only one, now
#   sh /scripts/backup.sh check     whether there's one from the last day or so
#   sh /scripts/backup.sh restore website-2026-12-30-0412
#                                   puts one back, in place of what's there
set -eu
umask 077
export PGOPTIONS='-c client_min_messages=warning'
DAYS=${WIBLET_BACKUP_DAYS:-14}
case $DAYS in '' | *[!0-9]*) echo "WIBLET_BACKUP_DAYS has to be a whole number, such as 14, and it's “$DAYS”."; exit 1 ;; esac

# One at a time, so nothing here is in use by another.
alone() { exec 9> "/backups/.$NAME-lock"; flock 9; }

backup() {
  alone
  trap 'rm -f "/backups/$NAME-"*.part' EXIT
  rm -f "/backups/$NAME-"*.part
  # The newest one stays, however old it is.
  last=$(ls "/backups/$NAME-"*.tar.gz 2> /dev/null | tail -n 1)
  find /backups -maxdepth 1 -name "$NAME-*" -mtime +"$DAYS" ! -name "$(basename "${last:-none}" .tar.gz).*" -delete
  # The website and its database need room on this disk too, so a backup never takes the last of it.
  needs=$(($(du -sk /data | cut -f 1) + $(psql -Atc 'SELECT pg_database_size(current_database()) / 1024')))
  free=$(df -Pk /backups | awk 'NR == 2 { print $4 }')
  if [ "$free" -lt $((needs * 2)) ]; then echo "There's too little room for a backup: $((free / 1024)) MB is free, and it wants $((needs * 2 / 1024)) MB. Make room, or keep fewer with WIBLET_BACKUP_DAYS." >&2; exit 1; fi

  one=/backups/$NAME-$(date -u +%F-%H%M)
  # Each is finished under another name first, so a half of one never looks whole.
  pg_dump -Fc -f "$one.dump.part"
  # What can be made again stays out: the code that's checked out, packages, and what the draft website runs. It says 1 if a file went away meanwhile, such as an old build.
  tar -czf "$one.tar.gz.part" -C /data --exclude='./builds/.new-*' --exclude=./deploy/code --exclude=./deploy/npm --exclude=./deploy/home --exclude=./drafts --exclude=./test-database --exclude=./test/builds . || [ $? -eq 1 ]
  mv "$one.dump.part" "$one.dump"
  mv "$one.tar.gz.part" "$one.tar.gz"
  echo "Backed up to $(basename "$one").dump and .tar.gz"
}

# Whether what's being put back is still running. It lets its database go when nobody needs it, so the database alone can't tell.
running() {
  case $NAME in website) port=4800 ;; *) port=4700 ;; esac
  bash -c "exec 3<> /dev/tcp/$NAME/$port" 2> /dev/null && return 0
  [ "$(psql -d postgres -Atc "SELECT count(*) FROM pg_stat_activity WHERE datname = '$PGDATABASE' AND pid <> pg_backend_pid()")" != 0 ]
}

restore() {
  one=/backups/$1
  case $1 in "$NAME"-*) ;; *) echo "That isn't a backup of the $NAME. Give its name without .dump or .tar.gz, such as $NAME-2026-12-30-0412."; exit 1 ;; esac
  if [ ! -f "$one.dump" ] || [ ! -f "$one.tar.gz" ]; then echo "There's no $1.dump with a $1.tar.gz in the backups folder. There are:"; ls /backups; exit 1; fi
  alone
  until pg_isready -q; do sleep 1; done
  if running; then echo "The $NAME is still running. Stop it first: docker compose stop $NAME"; exit 1; fi

  # Everything is put beside what's there first. Only when all of that worked does it take its place.
  trap 'status=$?; if [ $status -ne 0 ]; then echo "It could not be put back, and nothing was replaced." >&2; rm -rf /data/.putting-back; psql -q -d postgres -c "DROP DATABASE IF EXISTS \"$PGDATABASE-new\""; fi' EXIT
  rm -rf /data/.putting-back
  mkdir /data/.putting-back
  tar -xzf "$one.tar.gz" -C /data/.putting-back
  psql -q -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$PGDATABASE-new\"" -c "CREATE DATABASE \"$PGDATABASE-new\""
  pg_restore -d "$PGDATABASE-new" --no-owner --no-privileges --exit-on-error "$one.dump"

  trap 'if [ $? -ne 0 ]; then echo "It stopped halfway. Run the same command again." >&2; fi' EXIT
  psql -q -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$PGDATABASE\"" -c "ALTER DATABASE \"$PGDATABASE-new\" RENAME TO \"$PGDATABASE\""
  find /data -mindepth 1 -maxdepth 1 ! -name .putting-back -exec rm -rf {} +
  find /data/.putting-back -mindepth 1 -maxdepth 1 -exec mv {} /data/ \;
  # The folder itself belongs to whoever it did in the backup.
  chown --reference=/data/.putting-back /data; chmod --reference=/data/.putting-back /data
  rmdir /data/.putting-back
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
