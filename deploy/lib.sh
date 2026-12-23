# Sourced by the scripts in this folder, from inside this folder: which stack do they talk to?
# On a Mac .env.local exists (made by mac.sh); on a server Docker Compose reads .env by itself.
if [ -f .env.local ]; then
  export COMPOSE_FILE=compose.yml:compose.mac.yml COMPOSE_ENV_FILES=.env.local
fi

# check_backup <folder>: complete and undamaged?
check_backup() {
  local f
  for f in content.sql.gz media.tar.gz SHA256SUMS; do
    [ -f "$1/$f" ] || { echo "Thiếu $1/$f: không phải bản sao lưu đầy đủ." >&2; return 1; }
  done
  (cd "$1" && shasum -a 256 -c SHA256SUMS >/dev/null) || { echo "Bản sao lưu $1 bị hỏng (sai mã kiểm)." >&2; return 1; }
}

tables() { docker compose exec -T db psql -U poc -d "$1" -Atc "select count(*) from information_schema.tables where table_schema='public'"; }

# load_backup <folder>: into empty databases. Pictures first, content last and in one transaction: its tables
# mark a finished load, so one that failed can be run again.
load_backup() {
  # Piped, not mounted: Docker cannot see every folder of the host.
  docker compose run --rm --no-deps -T cms tar -xzf - -C /app/var <"$1/media.tar.gz"
  if [ -f "$1/forms.sql.gz" ] && [ "$(tables deedee_forms)" = 0 ]; then
    gunzip -c "$1/forms.sql.gz" | docker compose exec -T db psql -q -U poc -d deedee_forms -v ON_ERROR_STOP=1 --single-transaction >/dev/null
  fi
  # The list of published copies names folders that are not in a backup.
  { gunzip -c "$1/content.sql.gz"; echo 'delete from public.releases;'; } |
    docker compose exec -T db psql -q -U poc -d deedee -v ON_ERROR_STOP=1 --single-transaction >/dev/null
}
