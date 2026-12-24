#!/usr/bin/env bash
# Once, on a new Ubuntu 24.04 server, from inside the project folder:
#   sudo deploy/server-setup.sh
# Installs Docker from Ubuntu's own packages, opens the web ports, and backs up every night at 02:30.
# Safe to run again. Oracle Cloud: ports 80 and 443 must be opened in its console too (Security List).
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Chạy bằng sudo." >&2; exit 1; }
root=$(cd "$(dirname "$0")/.." && pwd)
export DEBIAN_FRONTEND=noninteractive

apt-get update -q
# Installing iptables-persistent would otherwise overwrite the saved rules with the ones running now.
apt-get install -yq debconf
printf 'iptables-persistent iptables-persistent/autosave_v%s boolean false\n' 4 6 | debconf-set-selections
apt-get install -yq docker.io docker-compose-v2 docker-buildx git cron curl iptables iptables-persistent
if [ -d /run/systemd/system ]; then
  systemctl enable --now docker cron
fi
if [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != root ]; then usermod -aG docker "$SUDO_USER"; fi

# Oracle's Ubuntu images end the INPUT chain with a rule that refuses everything but SSH: ours must come before it.
for port in 443 80; do
  iptables -C INPUT -p tcp --dport "$port" -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p tcp --dport "$port" -j ACCEPT
done
# Only our two rules go into the saved file: Docker's own rules, saved and loaded again, would collide with Docker.
rules=/etc/iptables/rules.v4
if [ -f "$rules" ] && grep -q '^:INPUT' "$rules"; then
  for port in 443 80; do
    grep -q -- "--dport $port -j ACCEPT" "$rules" || sed -i "0,/^-A INPUT/s//-A INPUT -p tcp --dport $port -j ACCEPT\n-A INPUT/" "$rules"
  done
fi

echo "30 2 * * * root $root/deploy/backup-nightly.sh >>/var/log/deedee-backup.log 2>&1" >/etc/cron.d/deedee-backup
chmod 644 /etc/cron.d/deedee-backup
echo "Đã cài xong. Đăng xuất rồi đăng nhập lại để dùng được docker."
