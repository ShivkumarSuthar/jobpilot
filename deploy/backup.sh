#!/bin/sh
# Daily database backup, run by the `backup` service in docker-compose.yml (postgres:17 image).
# Connection: PGHOST, PGUSER, PGDATABASE, PGPASSWORD from the environment (never on the command line).
# Each dump is written to a .tmp file and only renamed to app-YYYYmmdd-HHMMSS.dump after pg_restore can read it,
# so a half-written or broken file never looks like a backup. Dumps older than KEEP_DAYS are deleted.
KEEP_DAYS="${KEEP_DAYS:-14}"
DEST="${DEST:-/backups}"
umask 077   # the dumps hold personal data

while true; do
  name="$DEST/app-$(date +%Y%m%d-%H%M%S)"
  if pg_dump --format=custom --no-owner --no-privileges --file="$name.tmp" \
     && pg_restore --list "$name.tmp" | grep -q "TABLE DATA"; then
    mv "$name.tmp" "$name.dump"
    echo "backup written: $name.dump ($(du -k "$name.dump" | cut -f1) KB)"
    find "$DEST" -maxdepth 1 -name 'app-*.dump' -mtime +"$KEEP_DAYS" -delete
  else
    echo "BACKUP FAILED"
  fi
  find "$DEST" -maxdepth 1 -name 'app-*.tmp' -delete   # a failed attempt leaves nothing behind
  sleep 86400
done
