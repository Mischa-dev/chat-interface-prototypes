#!/usr/bin/env bash
# Install or update nook on a RHEL host with rootless Podman + systemd Quadlets.
# Run as the (non-root) user that should own the service, from the repo root:  deploy/install.sh
# Safe to re-run: secrets and config are created once, the image is rebuilt, services restart.
set -euo pipefail
cd "$(dirname "$0")/.."

command -v podman >/dev/null || { echo "podman is required (sudo dnf install -y podman)"; exit 1; }

echo "== secrets (created once)"
podman secret exists nook_master_key || openssl rand -base64 32 | tr -d '\n' | podman secret create nook_master_key -
if ! podman secret exists nook_db_password; then
  PW=$(openssl rand -hex 24)
  printf %s "$PW" | podman secret create nook_db_password -
  printf %s "postgres://nook:${PW}@nook-db:5432/nook" | podman secret create nook_database_url -
  unset PW
fi
echo "   IMPORTANT: back up the master key somewhere safe (it decrypts stored API keys):"
echo "   podman secret inspect --showsecret nook_master_key --format '{{.SecretData}}'"

echo "== config"
mkdir -p ~/.config/nook
if [ ! -f ~/.config/nook/nook.env ]; then
  cp deploy/nook.env.example ~/.config/nook/nook.env
  chmod 600 ~/.config/nook/nook.env
  echo "   wrote ~/.config/nook/nook.env: fill in CF_ACCESS_TEAM_DOMAIN and CF_ACCESS_AUD, then re-run"
fi
if grep -q CHANGE_ME ~/.config/nook/nook.env; then echo "   ~/.config/nook/nook.env still has CHANGE_ME values: edit it and re-run"; exit 1; fi

echo "== image"
podman build -t localhost/nook:latest -f deploy/Containerfile .

echo "== services"
mkdir -p ~/.config/containers/systemd
cp deploy/quadlet/nook.network deploy/quadlet/nook-db.container deploy/quadlet/nook.container ~/.config/containers/systemd/
systemctl --user daemon-reload
loginctl enable-linger "$USER" 2>/dev/null || sudo loginctl enable-linger "$USER" || true
systemctl --user start nook-db.service
systemctl --user restart nook.service

echo "== check"
for i in $(seq 1 30); do curl -fsS -o /dev/null http://127.0.0.1:3900/ && break; sleep 1; done
curl -fsS -o /dev/null -w "nook answers on 127.0.0.1:3900 (HTTP %{http_code})\n" http://127.0.0.1:3900/ || { journalctl --user -u nook -n 50 --no-pager; exit 1; }
echo "Done. Point cloudflared at http://localhost:3900 for chat.mischanelson.dev (see deploy/README.md)."
