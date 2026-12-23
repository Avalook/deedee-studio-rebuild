#!/usr/bin/env bash
# Once, on a new machine, before the first start: loads a folder made by backup.sh into an EMPTY stack.
# Refuses to touch a database that already has tables (for that: restore.sh).
#   deploy/import-data.sh <backup-folder>
set -euo pipefail
[ $# = 1 ] || { sed -n '2,4p' "$0" >&2; exit 2; }
from=$(cd "$1" && pwd)
cd "$(dirname "$0")"
. ./lib.sh
check_backup "$from"
docker compose up -d --wait db
[ "$(tables deedee)" = 0 ] || { echo "Database đã có dữ liệu, không ghi đè." >&2; exit 1; }
docker image inspect "deedee-staging:${RELEASE_TAG:-latest}" >/dev/null 2>&1 || docker compose build cms
load_backup "$from"
echo "Đã nạp dữ liệu."
