#!/usr/bin/env bash
# Install or update nook on a RHEL host with rootless Podman + systemd Quadlets.
# Run as the (non-root) user that should own the service, from the repo root:  deploy/install.sh
# Safe to re-run: secrets and config are created once, the image is rebuilt, services restart.
set -euo pipefail
cd "$(dirname "$0")/.."

die() { echo "error: $*" >&2; exit 1; }

echo "== prerequisites"
command -v podman >/dev/null || die "podman is required (sudo dnf install -y podman)"
command -v openssl >/dev/null || die "openssl is required"
# Quadlet Secret=/HealthCmd= keys and 'secret inspect --showsecret' need Podman 4.9+ (RHEL 9.4+ or 10)
PV=$(podman version --format '{{.Client.Version}}' 2>/dev/null || podman --version | awk '{print $3}')
printf '%s\n%s\n' "4.9.0" "$PV" | sort -V -C || die "Podman $PV is too old: need 4.9+ (RHEL 9.4 or newer)"
echo "   podman $PV ok"

echo "== secrets (created once, never replaced)"
if ! podman secret exists nook_master_key; then
  if podman volume exists nook-pgdata 2>/dev/null; then
    die "nook_master_key is missing but a database volume exists: restore the key from your backup
     (printf %s '<key>' | podman secret create nook_master_key -) instead of generating a new one,
     or stored API keys become unreadable"
  fi
  openssl rand -base64 32 | tr -d '\n' | podman secret create nook_master_key - >/dev/null
  echo "   created nook_master_key"
fi
if ! podman secret exists nook_db_password; then
  podman volume exists nook-pgdata 2>/dev/null && die "nook_db_password is missing but the database volume exists: restore it rather than generating a new one"
  openssl rand -hex 24 | tr -d '\n' | podman secret create nook_db_password - >/dev/null
  echo "   created nook_db_password"
fi
if ! podman secret exists nook_database_url; then
  # derived from the existing password, so a half-finished earlier run is repaired, not replaced
  PW=$(podman secret inspect --showsecret --format '{{.SecretData}}' nook_db_password)
  [ -n "$PW" ] || die "could not read nook_db_password"
  printf %s "postgres://nook:${PW}@nook-db:5432/nook" | podman secret create nook_database_url - >/dev/null
  unset PW
  echo "   created nook_database_url"
fi
echo "   back up the master key somewhere safe (it decrypts the stored API keys):"
echo "     podman secret inspect --showsecret --format '{{.SecretData}}' nook_master_key"

echo "== config"
mkdir -p ~/.config/nook
if [ ! -f ~/.config/nook/nook.env ]; then
  (umask 077; cp deploy/nook.env.example ~/.config/nook/nook.env)
  echo "   wrote ~/.config/nook/nook.env"
fi
chmod 600 ~/.config/nook/nook.env
grep -q CHANGE_ME ~/.config/nook/nook.env && die "~/.config/nook/nook.env still has CHANGE_ME values (Access team domain + AUD tag): edit it and re-run"

echo "== blob storage"
podman volume exists nook-blobs || podman volume create nook-blobs >/dev/null

echo "== image"
podman build -t localhost/nook:latest -f deploy/Containerfile .

echo "== services"
mkdir -p ~/.config/containers/systemd ~/.config/systemd/user ~/.local/bin
cp deploy/quadlet/nook.network deploy/quadlet/nook-db.container deploy/quadlet/nook.container ~/.config/containers/systemd/
install -m 700 deploy/backup/nook-backup ~/.local/bin/nook-backup
cp deploy/backup/nook-backup.service deploy/backup/nook-backup.timer ~/.config/systemd/user/
# Quadlet generator dry run: catches unit syntax problems before anything restarts
GEN=$(ls /usr/lib/systemd/system-generators/podman-system-generator /usr/libexec/podman/quadlet 2>/dev/null | head -1 || true)
if [ -n "$GEN" ]; then "$GEN" --user --dryrun >/dev/null || die "Quadlet rejected the unit files (run: $GEN --user --dryrun)"; fi
systemctl --user daemon-reload
if [ "$(loginctl show-user "$USER" -p Linger --value 2>/dev/null)" != "yes" ]; then
  loginctl enable-linger "$USER" 2>/dev/null || sudo loginctl enable-linger "$USER" || true
fi
[ "$(loginctl show-user "$USER" -p Linger --value 2>/dev/null)" = "yes" ] || die "lingering is off for $USER, so nook would stop when you log out. Run: sudo loginctl enable-linger $USER"
systemctl --user start nook-db.service
systemctl --user restart nook.service
systemctl --user enable --now nook-backup.timer >/dev/null

echo "== check"
for i in $(seq 1 90); do curl -fsS -o /dev/null http://127.0.0.1:3900/ && break; sleep 1; done
curl -fsS -o /dev/null -w "nook answers on 127.0.0.1:3900 (HTTP %{http_code})\n" http://127.0.0.1:3900/ || { journalctl --user -u nook -n 60 --no-pager; exit 1; }
echo "Done. Point cloudflared at http://localhost:3900 for chat.mischanelson.dev (see deploy/README.md)."
