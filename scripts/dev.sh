#!/usr/bin/env bash
# M1.2 local stacks: isolated database (m12_*) + media + ports per instance, so M1 and M1.1 stay as they were.
# Usage: scripts/dev.sh build | start <instance> | stop <instance> | status
#   studio  CMS 3900  site 4900  preview 4901  forms 4910   (for people to try)
#   qa      CMS 3700  site 4700  preview 4701  forms 4710   (automated tests only; same ports as M1.1's qa)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CONTAINER=deedee_poc_db
export PATH="$HOME/Library/pnpm/nodejs/24.22.3/bin:$PATH"
export DD_ROOT="$ROOT"
export NEXT_TELEMETRY_DISABLED=1
export ASTRO_TELEMETRY_DISABLED=1

instance() {
  case "${1:-}" in
    studio) base=400 ;;
    qa) base=200 ;;
    *) echo "Chọn instance: studio | qa" >&2; exit 2 ;;
  esac
  NAME=$1
  export CMS_PORT=$((3500 + base)) STATIC_PORT=$((4500 + base)) PREVIEW_PORT=$((4501 + base)) FORMS_PORT=$((4510 + base))
  export DD_VAR="$ROOT/var-$NAME" COOKIE_PREFIX="payload-$NAME"
  export CMS_URL="http://localhost:$CMS_PORT"
  export FORMS_ORIGINS="http://localhost:$STATIC_PORT,http://127.0.0.1:$STATIC_PORT"
  # Same server and password as apps/cms/.env, different database name.
  local url
  url=$(sed -n 's/^DATABASE_URL=//p' "$ROOT/apps/cms/.env" | tr -d "\"'")
  export DATABASE_URL="${url%/*}/m12_$NAME" FORMS_DATABASE_URL="${url%/*}/m12_${NAME}_forms"
  RUN="$DD_VAR/run"
  LOG="$DD_VAR/log"
}

alive() { [ -f "$RUN/$1.pid" ] && kill -0 "$(cat "$RUN/$1.pid")" 2>/dev/null; }

# Each service gets its own process group (set -m), so stop can end its children too.
launch() {
  local name=$1 dir=$2
  shift 2
  if alive "$name"; then
    echo "$name: đang chạy (pid $(cat "$RUN/$name.pid"))"
    return
  fi
  set -m
  (cd "$dir" && exec "$@") >"$LOG/$name.log" 2>&1 </dev/null &
  echo $! >"$RUN/$name.pid"
  set +m
}

wait_for() {
  local name=$1 url=$2
  for _ in $(seq 1 90); do
    curl -s -o /dev/null --max-time 5 "$url" && { echo "$name: sẵn sàng ($url)"; return; }
    alive "$name" || break
    sleep 1
  done
  echo "$name: KHÔNG khởi động được, xem $LOG/$name.log" >&2
  tail -n 20 "$LOG/$name.log" >&2
  return 1
}

db_up() {
  docker start "$CONTAINER" >/dev/null
  for _ in $(seq 1 30); do
    docker exec "$CONTAINER" pg_isready -U poc -q && break
    sleep 1
  done
}

has_db() { [ "$(docker exec "$CONTAINER" psql -U poc -d postgres -Atc "select count(*) from pg_database where datname='$1'")" = 1 ]; }

# First start copies the M1 data (database, media, releases) so every instance begins identical.
seed_instance() {
  local m1="${M1_ROOT:-$ROOT/../deedee-rebuild-poc}"
  for pair in "m12_$NAME:deedee_poc" "m12_${NAME}_forms:deedee_forms"; do
    local db=${pair%:*} source=${pair#*:}
    has_db "$db" && continue
    docker exec "$CONTAINER" createdb -U poc "$db"
    docker exec "$CONTAINER" sh -c "pg_dump -U poc $source | psql -q -U poc -d $db -v ON_ERROR_STOP=1" >/dev/null
    # The contact form must post to this instance, not to M1.
    [ "$source" = deedee_poc ] && docker exec "$CONTAINER" psql -U poc -d "$db" -qc \
      "update settings set form_endpoint = 'http://localhost:$FORMS_PORT/contact';
       update _settings_v set version_form_endpoint = 'http://localhost:$FORMS_PORT/contact';" >/dev/null
    echo "$db: sao từ $source"
  done
  mkdir -p "$DD_VAR"
  [ -d "$DD_VAR/media" ] || cp -Rc "$m1/var/media" "$DD_VAR/media"
  [ -f "$DD_VAR/ACCOUNTS.local.txt" ] || cp -p "$m1/var/ACCOUNTS.local.txt" "$DD_VAR/ACCOUNTS.local.txt"
}

build() {
  (cd "$ROOT/apps/cms" && NEXT_DIST_DIR="${NEXT_DIST_DIR:-.next}" pnpm build)
}

start() {
  db_up
  seed_instance
  mkdir -p "$RUN" "$LOG" "$DD_VAR/releases" "$DD_VAR/preview-builds"
  (cd "$ROOT/apps/cms" && pnpm -s payload migrate)
  [ -f "$ROOT/apps/cms/${NEXT_DIST_DIR:-.next}/BUILD_ID" ] || build
  launch cms "$ROOT/apps/cms" pnpm exec next start -p "$CMS_PORT"
  launch static "$ROOT" node services/static/server.mjs
  launch forms "$ROOT" node services/forms/server.mjs
  wait_for cms "$CMS_URL/api/users/init"
  wait_for static "http://localhost:$STATIC_PORT/"
  wait_for forms "http://localhost:$FORMS_PORT/health"
  echo "Quản trị: $CMS_URL/admin   (tài khoản: var-$NAME/ACCOUNTS.local.txt)"
}

stop() {
  for name in cms static forms; do
    if alive "$name"; then
      kill -- "-$(cat "$RUN/$name.pid")" 2>/dev/null || kill "$(cat "$RUN/$name.pid")" 2>/dev/null || true
      echo "$name: đã dừng"
    fi
    rm -f "$RUN/$name.pid"
  done
}

case "${1:-}" in
  build) build ;;
  start) instance "${2:-}"; start ;;
  stop) instance "${2:-}"; stop ;;
  status)
    for i in studio qa; do
      instance "$i"
      for name in cms static forms; do
        alive "$name" && echo "$i/$name: chạy (pid $(cat "$RUN/$name.pid"))" || echo "$i/$name: dừng"
      done
    done
    ;;
  *)
    sed -n '2,6p' "$0" >&2
    exit 2
    ;;
esac
