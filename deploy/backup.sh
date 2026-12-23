#!/usr/bin/env bash
# Copies everything that is not in Git out of the running stack (Mac or server) into one folder:
# content, contact messages, pictures and videos, and the list of admin accounts (Mac only).
#   deploy/backup.sh [new-folder]      default: backups/<date>-<time> in the project
# The folder holds passwords and customers' details: keep it private, never put it in Git.
# To use it: deploy/restore.sh <folder>, or put it at deploy/data before the first start on another machine.
set -euo pipefail
out=${1:-"$(cd "$(dirname "$0")/.." && pwd)/backups/$(date +%Y%m%d-%H%M%S)"}
umask 077
mkdir -p "$out"
out=$(cd "$out" && pwd)
[ -z "$(ls -A "$out")" ] || { echo "Thư mục $out đã có tệp, chọn thư mục khác." >&2; exit 1; }
cd "$(dirname "$0")"
. ./lib.sh

docker compose exec -T db pg_dump -U poc --no-owner deedee | gzip >"$out/content.sql.gz"
docker compose exec -T db pg_dump -U poc --no-owner deedee_forms | gzip >"$out/forms.sql.gz"
# Published copies of the site are left out: "Đăng website" makes them again.
docker compose exec -T cms tar -C /app/var -cf - media | gzip -1 >"$out/media.tar.gz"
if [ -f ACCOUNTS.local.txt ]; then cp ACCOUNTS.local.txt "$out/"; fi
(cd "$out" && shasum -a 256 -- * >SHA256SUMS)
echo "Đã sao lưu vào $out ($(du -sh "$out" | cut -f1 | tr -d ' '))"
