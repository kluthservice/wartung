#!/usr/bin/env bash
# Richtet den Abgleich-Server (PocketBase) auf einem frischen Ubuntu-Server ein.
# Aufruf (als root):  bash einrichten.sh sync.deine-domain.de
# Erneut ausführen ist unbedenklich (z. B. für ein PocketBase-Update: PB_VERSION anpassen).
set -euo pipefail

DOMAIN="${1:-}"
PB_VERSION="0.40.6"
# Adressen, unter denen die App läuft (für den Browser-Zugriff, CORS)
ORIGINS="https://kluthservice.github.io,http://localhost:8000"

if [[ -z "$DOMAIN" ]]; then
  echo "Aufruf: bash einrichten.sh sync.deine-domain.de"; exit 1
fi
if [[ $EUID -ne 0 ]]; then
  echo "Bitte als root ausführen."; exit 1
fi
HIER="$(cd "$(dirname "$0")" && pwd)"

echo "== System aktualisieren =="
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get -y -q upgrade
apt-get -y -q install unzip curl ufw unattended-upgrades
dpkg-reconfigure -f noninteractive unattended-upgrades

echo "== Firewall: nur SSH und HTTPS =="
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

echo "== PocketBase $PB_VERSION installieren =="
case "$(uname -m)" in
  x86_64) ARCH=amd64 ;;
  aarch64) ARCH=arm64 ;;
  *) echo "Unbekannte Architektur $(uname -m)"; exit 1 ;;
esac
id pocketbase &>/dev/null || useradd --system --home /opt/pocketbase --shell /usr/sbin/nologin pocketbase
mkdir -p /opt/pocketbase/pb_migrations /opt/pocketbase/pb_data
curl -fsSL -o /tmp/pb.zip \
  "https://github.com/pocketbase/pocketbase/releases/download/v${PB_VERSION}/pocketbase_${PB_VERSION}_linux_${ARCH}.zip"
unzip -o -q /tmp/pb.zip pocketbase -d /opt/pocketbase
rm /tmp/pb.zip
cp "$HIER"/pb_migrations/*.js /opt/pocketbase/pb_migrations/
chown -R pocketbase:pocketbase /opt/pocketbase

echo "== Dienst einrichten (startet automatisch, HTTPS-Zertifikat kommt von Let's Encrypt) =="
cat > /etc/systemd/system/pocketbase.service <<EOF
[Unit]
Description=PocketBase – Abgleich Wartungsprotokolle
After=network-online.target
Wants=network-online.target

[Service]
User=pocketbase
Group=pocketbase
WorkingDirectory=/opt/pocketbase
AmbientCapabilities=CAP_NET_BIND_SERVICE
ExecStart=/opt/pocketbase/pocketbase serve ${DOMAIN} --dir=/opt/pocketbase/pb_data --migrationsDir=/opt/pocketbase/pb_migrations --origins=${ORIGINS}
Restart=always
RestartSec=5
LimitNOFILE=4096

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable pocketbase
systemctl restart pocketbase
sleep 3
systemctl --no-pager --lines=5 status pocketbase || true

echo
echo "== Administrator-Konto für das Dashboard =="
read -rp "E-Mail des Administrators: " ADMIN_MAIL
read -rsp "Passwort (mind. 10 Zeichen): " ADMIN_PASS; echo
sudo -u pocketbase /opt/pocketbase/pocketbase superuser upsert "$ADMIN_MAIL" "$ADMIN_PASS" --dir=/opt/pocketbase/pb_data

echo
echo "Fertig. Dashboard: https://${DOMAIN}/_/"
echo "Dort unter „users“ die Konten der Techniker anlegen und unter Settings › Backups die tägliche Sicherung einschalten."
