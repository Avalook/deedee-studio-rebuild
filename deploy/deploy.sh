#!/usr/bin/env bash
# Run on the staging server, inside the cloned repository.
#   deploy/deploy.sh            build and start the current main
#   deploy/deploy.sh <commit>   go back to (or try) another version
# The previous version's image is kept; if the new one does not answer, it is started again.
set -euo pipefail
cd "$(dirname "$0")/.."
git fetch --quiet origin
git checkout --quiet "${1:-origin/main}"
new=$(git rev-parse --short HEAD)
previous=$(cat deploy/.current 2>/dev/null || true)

cd deploy
RELEASE_TAG=$new docker compose build cms
RELEASE_TAG=$new docker compose up -d

for _ in $(seq 1 60); do
  if docker compose exec -T cms node -e "fetch('http://127.0.0.1:3000/api/users/init').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"; then
    echo "$new" >.current
    echo "Đã chạy bản $new"
    exit 0
  fi
  sleep 3
done

echo "Bản $new không trả lời." >&2
if [ -n "$previous" ]; then
  RELEASE_TAG=$previous docker compose up -d
  echo "Đã quay lại bản $previous" >&2
fi
exit 1
