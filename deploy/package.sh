#!/usr/bin/env bash
# One file that runs on another Mac: the committed source of <version> plus a fresh backup of the running stack.
#   deploy/package.sh <tag-or-commit> <output-folder>
# The file holds passwords and customers' details: hand it over in person, never through Git, chat or mail.
set -euo pipefail
[ $# = 2 ] || { sed -n '2,4p' "$0" >&2; exit 2; }
version=$1
umask 077
mkdir -p "$2"
out=$(cd "$2" && pwd)
cd "$(dirname "$0")/.."
name="DeeDee-$version"
[ ! -e "$out/$name.zip" ] || { echo "Đã có $out/$name.zip" >&2; exit 1; }
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
# Normal rights for the source: containers read some of these files as another user.
(umask 022; git archive --prefix="$name/" "$version" | tar -xf - -C "$work")
deploy/backup.sh "$work/$name/deploy/data"
(cd "$work" && zip -qry "$out/$name.zip" "$name")
(cd "$out" && shasum -a 256 "$name.zip" >"$name.zip.sha256")
echo "Đã đóng gói: $out/$name.zip ($(du -h "$out/$name.zip" | cut -f1 | tr -d ' '))"
