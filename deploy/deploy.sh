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

answers() {
  for _ in $(seq 1 60); do
    docker compose exec -T cms node -e "fetch('http://127.0.0.1:3000/api/users/init').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" && return 0
    sleep 3
  done
  return 1
}

# The proxy is recreated too: its configuration file is mounted, so `up` alone would keep the old rules.
if RELEASE_TAG=$new docker compose up -d && RELEASE_TAG=$new docker compose up -d --force-recreate --no-deps proxy && answers; then
  echo "$new" >.current
  docker tag "deedee-staging:$new" deedee-staging:latest
  echo "Đã chạy bản $new"
  exit 0
fi

echo "Bản $new không chạy được." >&2
if [ -n "$previous" ]; then
  # The old image with the compose and proxy files it was written for.
  git checkout --quiet "$previous"
  RELEASE_TAG=$previous docker compose up -d --force-recreate
  echo "Đã quay lại bản $previous" >&2
fi
exit 1
