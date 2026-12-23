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
docker image inspect "deedee-staging:${RELEASE_TAG:-latest}" >/dev/null 2>&1 || docker compose build cms
# Media first, database last and in one transaction: the tables mark a finished import, so a failed one can be rerun.
# Piped, not mounted: Docker cannot see every folder of the host.
docker compose run --rm --no-deps -T cms tar -xzf - -C /app/var <"$from/media.tar.gz"
gunzip -c "$from/content.sql.gz" | docker compose exec -T db psql -q -U poc -d deedee -v ON_ERROR_STOP=1 --single-transaction >/dev/null
echo "Đã nạp dữ liệu."
