#!/usr/bin/env bash
# Dumps one instance's two databases and archives its uploaded media. Published releases are not included.
# Usage: scripts/backup.sh <puck|grapes|qa> [output-dir]
set -euo pipefail
[ $# -ge 1 ] || { sed -n '2,3p' "$0" >&2; exit 2; }
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CONTAINER=deedee_poc_db
NAME=$1
[[ "$NAME" =~ ^(studio|qa)$ ]] || { echo "Instance không hợp lệ: $NAME" >&2; exit 2; }
CMS_DB="m12_$NAME"
FORMS_DB="m12_${NAME}_forms"
OUT="${2:-$ROOT/var-$NAME/backups/$(date +%Y%m%d-%H%M%S)}"
MEDIA="${MEDIA_DIR:-$ROOT/var-$NAME/media}"

[ -e "$OUT/SHA256SUMS" ] && { echo "Đã có bản sao lưu ở $OUT" >&2; exit 1; }
mkdir -p "$OUT"
chmod 700 "$OUT"
docker exec "$CONTAINER" pg_dump -U poc -Fc "$CMS_DB" > "$OUT/cms.dump"
docker exec "$CONTAINER" pg_dump -U poc -Fc "$FORMS_DB" > "$OUT/forms.dump"
tar -C "$MEDIA" -cf "$OUT/media.tar" .
(cd "$OUT" && shasum -a 256 cms.dump forms.dump media.tar > SHA256SUMS)
echo "$OUT"
