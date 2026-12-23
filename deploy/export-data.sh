#!/usr/bin/env bash
# Run on the machine holding the content: packs the database and media of one local instance.
# The result contains login password hashes: copy it to the server with scp, never into git.
#   deploy/export-data.sh <database> <var-dir> <out-dir>
set -euo pipefail
db=$1 var=$2 out=$3
mkdir -p "$out"
docker exec deedee_poc_db pg_dump -U poc --no-owner "$db" | gzip >"$out/content.sql.gz"
COPYFILE_DISABLE=1 tar -czf "$out/media.tar.gz" -C "$var" media
ls -lh "$out"
