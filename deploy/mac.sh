#!/usr/bin/env bash
# deploy/mac.sh start | stop | status
# The staging stack on this Mac. Data lives in Docker volumes and survives stop and restart.
# A public tunnel opens only when deploy/allowed-mails.txt lists who may enter and cloudflared can enforce it.
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/Library/pnpm/nodejs/24.22.3/bin"
export COMPOSE_FILE=compose.yml:compose.mac.yml COMPOSE_ENV_FILES=.env.local
RUN=.run
M12="${M12_DIR:-$HOME/Projects/deedee-rebuild-poc-m12}"
TUNNELS="web:8081 admin:8082"
mkdir -p "$RUN"

docker_up() {
  if ! docker info >/dev/null 2>&1; then
    echo "Đang mở Docker…"
    open -a Docker
    for _ in $(seq 1 90); do docker info >/dev/null 2>&1 && return; sleep 2; done
    echo "Không mở được Docker Desktop." >&2
    exit 1
  fi
}

first_env() {
  [ -f .env.local ] && return
  local pass hash
  pass=$(openssl rand -hex 8)
  hash=$(docker run --rm caddy:2-alpine caddy hash-password --plaintext "$pass")
  (umask 077
    cat >.env.local <<EOF
SITE_HOST=unused.local
ADMIN_HOST=unused.local
PREVIEW_HOST=unused.local
SITE_USER=deedee
SITE_PASSWORD_HASH='$hash'
DB_PASSWORD=$(openssl rand -hex 24)
PAYLOAD_SECRET=$(openssl rand -hex 32)
KEEP_RELEASES=3
EOF
    printf 'Web staging: tên deedee, mật khẩu %s\n' "$pass" >site-password.local.txt)
}

has_content() {
  # A database that cannot be asked must stop the start, never count as full or empty.
  docker compose up -d --wait db >/dev/null 2>&1 || { echo "Database không lên." >&2; exit 1; }
  local count
  count=$(docker compose exec -T db psql -U poc -d deedee -Atc "select count(*) from information_schema.tables where table_schema='public'") || exit 1
  [ "$count" != 0 ]
}

# wait_url <url> [expected status]: a 502 from the proxy means the app is not up yet.
wait_url() {
  for _ in $(seq 1 90); do
    [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$1")" = "${2:-200}" ] && return 0
    sleep 2
  done
  echo "Không trả lời: $1 (xem: docker compose logs)" >&2
  return 1
}

# Quiet unless it fails.
up() {
  docker compose up -d >"$RUN/up.log" 2>&1 || { cat "$RUN/up.log" >&2; exit 1; }
}

stop_tunnels() {
  for t in $TUNNELS; do
    local name=${t%:*}
    # Only a process that really is our tunnel: a reused pid must not be killed.
    if tunnel_alive "$name"; then
      kill "$(cat "$RUN/$name.pid")" || true
    fi
    rm -f "$RUN/$name.pid" "$RUN/$name.url"
  done
}

can_restrict() {
  local help
  help=$(cloudflared tunnel --help 2>&1 || true)
  [[ $help == *--allowed-mail* ]]
}

tunnel_alive() { [ -f "$RUN/$1.pid" ] && ps -p "$(cat "$RUN/$1.pid")" -o command= 2>/dev/null | grep "cloudflared tunnel" >/dev/null; }

# A stranger must be sent to Cloudflare's sign-in, and only that counts as proof. Our own proxy marks every answer
# "noindex, nofollow" (Cloudflare's own pages say "none"): seeing ours from outside means the request got through.
# Anything else closes the tunnels.
locked() {
  for t in $TUNNELS; do
    local name=${t%:*} code=000 out="$RUN/${t%:*}.probe" url host ip
    url=$(cat "$RUN/$name.url")
    host=${url#https://}
    for _ in $(seq 1 45); do
      # Asked from a public resolver: a new name asked too early would be remembered by this Mac as missing.
      ip=$(dig +short @1.1.1.1 "$host" A 2>/dev/null | head -1)
      [ -n "$ip" ] && code=$(curl -s -D "$out" -o /dev/null -w '%{http_code}' --max-time 10 --resolve "$host:443:$ip" "$url/" || true)
      # A tunnel that is still coming up answers 5xx or nothing.
      case "$code" in 000|5*) sleep 2 ;; *) break ;; esac
    done
    if grep -i "^x-robots-tag:.*noindex" "$out" >/dev/null 2>&1; then
      echo "Người lạ vào được $name: đóng tunnel." >&2
      return 1
    fi
    if [ "$code" != 302 ] || ! grep -i "^location: https://login\.trycloudflare\.com/authorize?hostname=$host&" "$out" >/dev/null 2>&1; then
      echo "Chưa thấy trang đăng nhập Cloudflare ở $name (mã $code): đóng tunnel cho chắc, xem deploy/$out." >&2
      return 1
    fi
  done
}

start_tunnels() {
  local mails=()
  if [ -f allowed-mails.txt ]; then
    while IFS= read -r line || [ -n "$line" ]; do
      line=$(printf '%s' "$line" | tr -d '[:space:]')
      case "$line" in ''|\#*) ;; *@*.*) mails+=(--allowed-mail "$line") ;; esac
    done <allowed-mails.txt
  fi
  if [ ${#mails[@]} = 0 ]; then echo "Chưa mở ra Internet: deploy/allowed-mails.txt chưa có email nào."; return 1; fi
  if ! can_restrict; then echo "Chưa mở ra Internet: cloudflared bản này không khoá được theo email (cần bản 2026.9.2 trở lên)."; return 1; fi
  for t in $TUNNELS; do
    local name=${t%:*} port=${t#*:}
    nohup cloudflared tunnel --no-autoupdate --url "http://127.0.0.1:$port" "${mails[@]}" >"$RUN/$name.log" 2>&1 &
    echo $! >"$RUN/$name.pid"
  done
  for t in $TUNNELS; do
    local name=${t%:*} url=""
    for _ in $(seq 1 45); do
      url=$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$RUN/$name.log" | grep -v '//api\.' | head -1 || true)
      [ -n "$url" ] && break
      sleep 1
    done
    [ -n "$url" ] || { echo "Tunnel $name không lên, xem deploy/$RUN/$name.log" >&2; stop_tunnels; return 1; }
    echo "$url" >"$RUN/$name.url"
  done
}

show() {
  local web admin
  web=$(cat "$RUN/web.url" 2>/dev/null || echo http://localhost:8081)
  admin=$(cat "$RUN/admin.url" 2>/dev/null || echo http://localhost:8082)
  echo
  echo "Website:  $web"
  echo "Quản trị: $admin/admin"
  cat site-password.local.txt 2>/dev/null || true
  echo "Tài khoản quản trị: deploy/ACCOUNTS.local.txt"
}

start() {
  echo "Đang khởi động DeeDee (lần đầu mất vài phút)…"
  docker_up
  first_env
  # Rebuilt every time so that code changes apply; with nothing changed it takes seconds.
  if ! docker compose build cms >"$RUN/build.log" 2>&1; then
    docker image inspect deedee-staging:latest >/dev/null 2>&1 || { echo "Build lỗi, xem deploy/$RUN/build.log" >&2; exit 1; }
    echo "Không build được bản mới, chạy bản cũ (xem deploy/$RUN/build.log)."
  fi
  if ! has_content; then
    echo "Lần đầu: nạp nội dung từ $M12 (database m12_studio)…"
    rm -f ACCOUNTS.local.txt ACCOUNTS.local.txt.pending
    local data
    data=$(mktemp -d)
    docker start deedee_poc_db >/dev/null
    for _ in $(seq 1 30); do docker exec deedee_poc_db pg_isready -U poc -q && break; sleep 1; done
    ./export-data.sh m12_studio "$M12/var-studio" "$data" >/dev/null
    ./import-data.sh "$data"
    rm -rf "$data"
    # Old release rows point at files that stayed behind.
    docker compose exec -T db psql -U poc -d deedee -qc "delete from releases" >/dev/null
  fi
  stop_tunnels
  local tunnelled=""
  # The proxy first: tunnel addresses must be known before the apps start.
  up
  # It reads its mounted Caddyfile only when it starts.
  docker compose up -d --force-recreate --no-deps proxy >"$RUN/up.log" 2>&1
  wait_url http://127.0.0.1:8082/api/users/init
  wait_url http://127.0.0.1:8081/ 401
  SITE_PASS=$(sed -n 's/.*mật khẩu //p' site-password.local.txt) node mac-accounts.mjs "$M12/var-studio/ACCOUNTS.local.txt" ACCOUNTS.local.txt
  # Until strangers are proven locked out, leaving this script by any road closes the tunnels.
  trap stop_tunnels EXIT
  trap 'exit 1' INT TERM HUP
  if start_tunnels; then
    tunnelled=1
    ADMIN_URL=$(cat "$RUN/admin.url") SITE_URL=$(cat "$RUN/web.url") PREVIEW_URL=$(cat "$RUN/web.url") docker compose up -d >"$RUN/up.log" 2>&1 || { cat "$RUN/up.log" >&2; stop_tunnels; exit 1; }
    wait_url http://127.0.0.1:8082/api/users/init
    wait_url http://127.0.0.1:8081/ 401
    if ! locked; then
      tunnelled=""
      stop_tunnels
      up
    fi
  fi
  trap - EXIT INT TERM HUP
  # Keep the Mac awake while the tunnel is open.
  if [ -n "$tunnelled" ]; then
    nohup caffeinate -is -w "$(cat "$RUN/web.pid")" >/dev/null 2>&1 &
  fi
  show
}

stop() {
  stop_tunnels
  if [ -f .env.local ] && docker info >/dev/null 2>&1; then docker compose stop >/dev/null 2>&1; fi
  echo "Đã tắt. Dữ liệu vẫn còn."
}

status() {
  if [ ! -f .env.local ]; then echo "Chưa cài: chạy Start-DeeDee trước."; return; fi
  if ! docker info >/dev/null 2>&1; then echo "Docker đang tắt."; return; fi
  docker compose ps --format '{{.Service}}: {{.State}} {{.Health}}'
  for t in $TUNNELS; do
    local name=${t%:*}
    if tunnel_alive "$name"; then
      echo "tunnel $name: đang mở"
    elif [ -f "$RUN/$name.url" ]; then
      # The apps still hold the dead address, so even signing in on this Mac fails.
      echo "tunnel $name: đã đứt — chạy Start-DeeDee lại để cấp địa chỉ mới"
      rm -f "$RUN/$name.url"
    else
      echo "tunnel $name: đóng"
    fi
  done
  curl -s -o /dev/null --max-time 5 http://127.0.0.1:8082/api/users/init && show || echo "App quản trị không trả lời."
}

case "${1:-}" in
  start) start ;;
  stop) stop ;;
  status) status ;;
  *) sed -n '2,4p' "$0" >&2; exit 2 ;;
esac
