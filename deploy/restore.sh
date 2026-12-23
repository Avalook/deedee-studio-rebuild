#!/usr/bin/env bash
# Puts the content of a backup back into the running stack. What is there now is backed up first.
#   deploy/restore.sh <backup-folder>
# The public website keeps showing its last published copy until the new one is ready.
# Pictures added after the backup stay in the library; nothing is deleted from it.
set -euo pipefail
[ $# = 1 ] || { sed -n '2,5p' "$0" >&2; exit 2; }
from=$(cd "$1" && pwd)
cd "$(dirname "$0")"
. ./lib.sh
check_backup "$from"
[ -f "$from/forms.sql.gz" ] || { echo "Bản sao lưu không có dữ liệu form, dừng lại để không mất tin khách gửi." >&2; exit 1; }

safety="$(cd .. && pwd)/backups/truoc-khoi-phuc-$(date +%Y%m%d-%H%M%S)"
echo "Sao lưu dữ liệu hiện tại trước…"
./backup.sh "$safety"

echo "Đang khôi phục…"
trap 'echo "Khôi phục lỗi giữa chừng. Dữ liệu trước đó còn ở: $safety" >&2' ERR
docker compose stop cms forms >/dev/null 2>&1
for db in deedee deedee_forms; do
  docker compose exec -T db psql -q -U poc -d postgres -v ON_ERROR_STOP=1 -c "drop database $db" -c "create database $db" >/dev/null
done
load_backup "$from"
# The passwords came back with the content.
if [ -f "$from/ACCOUNTS.local.txt" ]; then cp "$from/ACCOUNTS.local.txt" ACCOUNTS.local.txt; fi
docker compose up -d --wait cms forms >/dev/null 2>&1
echo "Đã khôi phục từ $from"
echo "Vào trang quản trị, bấm \"Đăng website\" để web hiện nội dung này."
echo "Muốn trở lại trước khi khôi phục: deploy/restore.sh \"$safety\""
