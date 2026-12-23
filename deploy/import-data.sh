#!/usr/bin/env bash
# Run on the server, once, before the first ./deploy.sh: loads the files made by export-data.sh.
# Refuses to touch a database that already has tables.
#   deploy/import-data.sh <dir-with-content.sql.gz-and-media.tar.gz>
set -euo pipefail
from=$(cd "$1" && pwd)
cd "$(dirname "$0")"
docker compose up -d --wait db
tables=$(docker compose exec -T db psql -U poc -d deedee -Atc "select count(*) from information_schema.tables where table_schema='public'")
[ "$tables" = 0 ] || { echo "Database đã có dữ liệu, không ghi đè." >&2; exit 1; }
gunzip -c "$from/content.sql.gz" | docker compose exec -T db psql -q -U poc -d deedee -v ON_ERROR_STOP=1 --single-transaction >/dev/null
docker compose build cms
docker compose run --rm --no-deps -T -v "$from:/in:ro" cms tar -xzf /in/media.tar.gz -C /app/var
echo "Đã nạp dữ liệu."
