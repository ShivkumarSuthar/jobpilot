#!/bin/sh
# Daily database backup, run by the `backup` service in docker-compose.yml (postgres:17 image).
# Connection: PGHOST, PGUSER, PGDATABASE, PGPASSWORD from the environment (never on the command line).
# Each dump is written to a .tmp file and only renamed to app-YYYYmmdd-HHMMSS.dump after pg_restore can read it,
# so a half-written or broken file never looks like a backup. Dumps older than KEEP_DAYS are deleted.
#
# Off the box (the VM can die with its disk): with RCLONE_REMOTE set (e.g. "r2:applyalter-backups"), each good dump
# is also copied there with rclone. The remote is configured by RCLONE_CONFIG_<NAME>_* variables in deploy/.env
# (see DEPLOY.md "Off-site backups"); rclone and curl are installed into this container on first need.
# Alerts: BACKUP_ALERT_URL gets a POST (plain-text body) when a dump or its upload fails (ntfy.sh topic,
# healthchecks.io ".../fail" URL, any webhook that takes text); HEALTHCHECK_PING_URL gets a GET after each success,
# so a dead-man's-switch monitor notices when backups stop altogether.
#
# ONCE=1: one backup, then exit (0 = written and uploaded, 1 = failed). The deploy workflow uses it with
# PREFIX=predeploy NO_UPLOAD=1 KEEP_DAYS=3 for the copy taken right before a new version starts.
# Without ONCE: forever, one backup a day; after a failure it tries again in an hour (and alerts again).
KEEP_DAYS="${KEEP_DAYS:-14}"
DEST="${DEST:-/backups}"
PREFIX="${PREFIX:-app}"
umask 077   # the dumps hold personal data

have() { command -v "$1" >/dev/null 2>&1; }

# The postgres image is Debian: install a missing tool once per container start (needs root and the network).
ensure() {
  have "$1" && return 0
  if have apt-get && [ "$(id -u)" = 0 ]; then
    echo "installing $1 ..."
    { apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends \
        ca-certificates "$1"; } >/dev/null 2>&1
  fi
  have "$1"
}

alert() {
  echo "BACKUP FAILED: $1"
  if [ -n "${BACKUP_ALERT_URL:-}" ]; then
    if have curl; then
      curl -fsS -m 20 --retry 3 --data-raw "ApplyAlter backup failed on $(uname -n): $1" "$BACKUP_ALERT_URL" \
        >/dev/null || echo "could not reach BACKUP_ALERT_URL"
    else
      echo "BACKUP_ALERT_URL is set but curl is missing: no alert sent"
    fi
  fi
}

upload_wanted() { [ -n "${RCLONE_REMOTE:-}" ] && [ "${NO_UPLOAD:-}" != 1 ]; }

if upload_wanted; then ensure rclone || echo "RCLONE_REMOTE is set but rclone could not be installed"; fi
if [ -n "${BACKUP_ALERT_URL:-}${HEALTHCHECK_PING_URL:-}" ]; then ensure curl || echo "curl could not be installed"; fi

backup_once() {
  name="$DEST/$PREFIX-$(date +%Y%m%d-%H%M%S)"
  if pg_dump --format=custom --no-owner --no-privileges --file="$name.tmp" \
     && pg_restore --list "$name.tmp" | grep -q "TABLE DATA"; then
    mv "$name.tmp" "$name.dump"
    echo "backup written: $name.dump ($(du -k "$name.dump" | cut -f1) KB)"
    find "$DEST" -maxdepth 1 -name "$PREFIX-*.dump" -mtime +"$KEEP_DAYS" -delete
  else
    find "$DEST" -maxdepth 1 -name "$PREFIX-*.tmp" -delete   # a failed attempt leaves nothing behind
    alert "pg_dump failed or the dump could not be read back"
    return 1
  fi

  if upload_wanted; then
    if ! have rclone; then
      alert "RCLONE_REMOTE is set but rclone is not installed (the local dump $name.dump is fine)"
      return 1
    fi
    # Old copies on the remote are removed by the bucket's own lifecycle rule (DEPLOY.md), not from here.
    if rclone copyto --retries 3 "$name.dump" "$RCLONE_REMOTE/$(basename "$name.dump")"; then
      echo "backup uploaded: $RCLONE_REMOTE/$(basename "$name.dump")"
    else
      alert "upload to $RCLONE_REMOTE failed (the local dump $name.dump is fine)"
      return 1
    fi
  fi

  if [ -n "${HEALTHCHECK_PING_URL:-}" ] && have curl; then
    curl -fsS -m 20 --retry 3 "$HEALTHCHECK_PING_URL" >/dev/null || echo "could not reach HEALTHCHECK_PING_URL"
  fi
  return 0
}

if [ "${ONCE:-}" = 1 ]; then
  backup_once
  exit $?
fi

while true; do
  if backup_once; then
    sleep 86400
  else
    sleep 3600
  fi
done
