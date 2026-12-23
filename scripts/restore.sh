#!/usr/bin/env bash
# Restores a backup into EMPTY databases and an EMPTY media directory. Never overwrites.
# Usage: scripts/restore.sh <backup-dir> <cms-db> <forms-db> <media-dir>
#   e.g. scripts/restore.sh var/backups/X deedee_poc_restore deedee_forms_restore var/media-restore
set -euo pipefail
[ $# -eq 4 ] || { sed -n '2,4p' "$0" >&2; exit 2; }
BACKUP="$(cd "$1" && pwd)"
CMS_DB=$2
FORMS_DB=$3
MEDIA=$4
CONTAINER=deedee_poc_db

(cd "$BACKUP" && shasum -a 256 -c SHA256SUMS >/dev/null)

sql() { docker exec "$CONTAINER" psql -U poc -d "$1" -Atqc "$2"; }

# Check every target before writing to any of them.
for db in "$CMS_DB" "$FORMS_DB"; do
  [[ "$db" =~ ^[a-z][a-z0-9_]*$ ]] || { echo "Tên database không hợp lệ: $db" >&2; exit 2; }
  if [ "$(sql postgres "select count(*) from pg_database where datname='$db'")" = 1 ]; then
    tables="$(sql "$db" "select count(*) from information_schema.tables where table_schema='public'")"
    [ "$tables" = 0 ] || { echo "Database $db không rỗng ($tables bảng). Dừng." >&2; exit 1; }
  fi
done
if [ -d "$MEDIA" ] && [ -n "$(ls -A "$MEDIA")" ]; then
  echo "Thư mục $MEDIA không rỗng. Dừng." >&2
  exit 1
fi

restore_db() {
  local source=$1 target=$2
  if [ "$(sql postgres "select count(*) from pg_database where datname='$target'")" = 0 ]; then
    docker exec "$CONTAINER" createdb -U poc "$target"
  fi
  docker exec -i "$CONTAINER" pg_restore -U poc -d "$target" --no-owner --exit-on-error < "$BACKUP/$source.dump"
}
restore_db cms "$CMS_DB"
restore_db forms "$FORMS_DB"
mkdir -p "$MEDIA"
tar -C "$MEDIA" -xf "$BACKUP/media.tar"
echo "Đã khôi phục vào $CMS_DB, $FORMS_DB, $MEDIA"
