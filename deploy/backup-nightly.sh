#!/usr/bin/env bash
# Called by cron (see server-setup.sh): one backup a night, the last 14 are kept. Backups made by hand are never removed.
# They sit on the same machine: copy the newest one elsewhere every week.
set -euo pipefail
cd "$(dirname "$0")/.."
date
# If this fails the script stops here, before anything old is removed.
deploy/backup.sh "$PWD/backups/dem-$(date +%Y%m%d-%H%M%S)"
find backups -mindepth 1 -maxdepth 1 -type d -name 'dem-*' | sort -r | tail -n +"$((${KEEP_BACKUPS:-14} + 1))" | while IFS= read -r old; do
  rm -rf -- "$old"
done
