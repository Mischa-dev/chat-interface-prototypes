# Deploying nook to the Red Hat server

nook runs as two rootless Podman containers managed by systemd (Quadlets): `nook-db`
(Postgres 17, never published) and `nook` (the app, published only on `127.0.0.1:3900`).
Your existing `cloudflared` forwards `chat.mischanelson.dev` to it, and **Cloudflare Access**
(sign in with Google) guards the door. The app itself also verifies every request's Access token,
so even a misconfigured tunnel can't let a stranger in.

**Requirements:** RHEL 9.4+ or RHEL 10 (Podman 4.9 or newer; the installer checks), `openssl`,
`cloudflared` already running on the box.

## 1. Cloudflare Access + Google login + MFA (Cloudflare dashboard, ~10 min)

1. **Zero Trust → Settings → Authentication → Login methods → Add new → Google.**
   Follow Cloudflare's prompt (it walks you through making a Google OAuth client and pasting
   the client id/secret). Test it with the "Test" button.
2. **Zero Trust → Access → Applications → Add an application → Self-hosted.**
   - Application domain: `chat.mischanelson.dev`
   - Session duration: e.g. `1 month` (how often your phone has to sign in again)
   - Identity providers: **Google** only
   - Policy: name `owner`, action **Allow**, include **Emails** → `mischa.nelson07@gmail.com`
3. **Require a second factor.** Google sign-in alone doesn't force one. Turn on Cloudflare's
   *independent MFA*: Zero Trust → Settings → Authentication → **Multi-factor authentication** →
   enable it (authenticator app and/or security key), then in the nook application's policy
   (or the app's settings) set **Require MFA**. Enrol your authenticator on first login and keep
   the recovery codes. Docs: https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/independent-mfa/
   (Also turn on 2-step verification for the Google account itself.)
4. Open the app's **Overview** and copy the **Application Audience (AUD) Tag**.
   Your **team domain** is shown under Zero Trust → Settings (looks like `something.cloudflareaccess.com`).

Adding someone later = add their email to this policy, then invite them in nook (multi-user tables
already exist; invites are a later step).

## 2. Tunnel route (wherever your other services are configured)

- **Dashboard-managed tunnel:** Zero Trust → Networks → Tunnels → your tunnel → Public Hostname →
  Add: subdomain `chat`, domain `mischanelson.dev`, service `http://localhost:3900`.
- **config.yml tunnel:** add an ingress rule above the catch-all, then restart cloudflared:
  ```yaml
  - hostname: chat.mischanelson.dev
    service: http://localhost:3900
  ```

(Streaming replies use Server-Sent Events; cloudflared passes them through as-is.)

## 3. On the server (one command, re-runnable for updates)

```bash
git clone https://github.com/Mischa-dev/chat-interface-prototypes.git   # first time (private repo: gh auth login, or a deploy key)
cd chat-interface-prototypes && git pull
deploy/install.sh
```

The first run creates secrets and writes `~/.config/nook/nook.env`, then stops so you can paste the
**team domain** and **AUD tag** from step 1. Run it again and it builds the image and starts both
services. It prints how to back up the **master key**. Keep that backup somewhere safe: it
decrypts the API keys stored in the database.

## 4. First use

Open https://chat.mischanelson.dev, sign in with Google, then **Customize → Chat → Connections**:
paste your Anthropic and OpenAI API keys (they're verified, then stored encrypted), and choose your
default model and small model.

## Operations

- Logs: `journalctl --user -u nook -f` · Restart: `systemctl --user restart nook`
- Update: `git pull && deploy/install.sh`
- **Backups** run daily (`nook-backup.timer`, installed by the script) into `~/nook-backups`
  (private, kept 14 days, written atomically so a failed dump never looks like a backup).
  Run one now: `systemctl --user start nook-backup` · check: `journalctl --user -u nook-backup`.
  Copy them off the box now and then.
- **Restore test** (into a throwaway database, safe to run any time):
  ```bash
  podman exec nook-db createdb -U nook nook_restore_test
  podman exec -i nook-db pg_restore -U nook -d nook_restore_test < ~/nook-backups/<file>.dump
  podman exec nook-db dropdb -U nook nook_restore_test
  ```
- **Master key:** the database backups contain API keys *encrypted* with `nook_master_key`; keep
  the complete keyring's backup separate from the dumps. Use the transactional rotation procedure
  below; replacing a key without its old version makes stored secrets unreadable.
- A restart never loses a conversation: a reply that was mid-stream is kept and marked
  "interrupted" with a retry button.

## Attachments and compatible endpoints

Uploads use the `nook-blobs` named volume mounted at `/var/lib/nook/blobs` (private files,
random storage keys, SELinux relabelled; `:U` maps ownership to the container's node user).
The installer creates it before starting the app. `NOOK_BLOB_DIR` selects another directory
for development (default `./.data/blobs`). Do not put live blobs inside the image or delete the
volume on update. Adapter-node has `BODY_SIZE_LIMIT=22M`; each upload and the total attachments
in one message are capped at 20 MiB, UTF-8 text at 100 KB, and a message at eight attachments.
Pending uploads expire after 24 hours, swept on subsequent uploads; queued files stay reserved.

New backups are **directories** containing `database.dump`, `blobs.tar`, and a manifest. The backup
briefly stops only the app, dumps Postgres and exports blobs while writes/GC are quiesced, then
restarts the app (also on failure). Expect an interruption during the backup window; active
replies are saved as interrupted. Copy each whole directory off-host. Old `.dump` backups remain
usable for pre-upload data and are not automatically deleted by the new retention rule.

To restore a new backup, stop `nook.service`, restore `database.dump` with `pg_restore` into an
empty database, and import its matching `blobs.tar` into an **empty** `nook-blobs` volume using
`podman volume import nook-blobs <backup>/blobs.tar`, then start the app. Never combine database
and blobs from different snapshots. Test restores with a separate database and a separate test
volume; `podman volume export/import` requires tar on the host. Keep the encryption master key
separately as before.

Customize → Chat → Connections also offers **OpenAI compatible**. Enter the full API base
(e.g. `http://127.0.0.1:11434/v1`), optional API key, label, and optionally comma-separated manual
model ids when `/models` is unavailable. Inside Podman, loopback is the app container; use a
reachable host/LAN address for a host model server. Discovered models default to text-only; a
manual model entry can explicitly enable image support. PDF input uses the first-party Anthropic
or OpenAI adapter; compatible servers vary too much to claim portable PDF support.

**Explicit SSRF choice:** only workspace owners may configure endpoints. Private RFC1918/LAN
addresses and loopback are intentionally allowed so owners can run Ollama, LM Studio, vLLM, etc.
Use trusted endpoints: these connections can reach local services and receive conversation data.
HTTP(S) only, no URL credentials, redirects disabled, metadata/link-local addresses and IPv6 ULA
(`fc00::/7`, including `fd00::/8`) blocked. All DNS answers are checked and a checked address is
pinned for each socket connection. Host firewall/egress rules remain appropriate for restricting
which LAN services the app can reach. This is not a general public URL fetcher.

## Web Push and the home-screen app

Customize → Chat → Notifications enables Web Push for the workspace and subscribes/unsubscribes
this device. On iPhone/iPad (iOS 16.4+), **Add to Home Screen first**, open that app, then tap
Subscribe. Permission is requested from that click. Each workspace gets one VAPID identity,
created once under a DB lock; its private key is AES-GCM encrypted with a stored key version.
Do not regenerate it on restart or rotation: rewrap the private key instead. Keep the public
key and `push_subscriptions` together in backups. Subscriptions are workspace/user-scoped,
limited to 32 devices/workspace, and gone/expired endpoints (404/410) are pruned. Only owners
can configure them. Supported endpoint hosts are the known Google, Mozilla, Apple and Windows
push services; adding another browser service requires extending the explicit endpoint allowlist.
Outbound HTTPS access to those services is required. Endpoints and their auth keys are private
capabilities in the DB: do not log or export them to the browser in a device list.

The service worker is **`/push-sw.js` with scope `/`**, and the manifest is
`/manifest.webmanifest` (credentialed manifest link). Both, their icons, and worker update
requests stay **behind the same Cloudflare Access application**. No bypass policy or alternate
public worker route is needed. Log in before subscribing. An expired Access session may make
worker install/update requests return a login redirect/HTML and fail; reopen nook, sign in and
retry. Avoid Access path rules that send `/push-sw.js` to a different application/session.
Serve from the origin root; a subpath deployment would need paths/scope/start_url changed.
The worker script and manifest use revalidation (`no-cache`); configure Cloudflare not to
cache authenticated app routes. Verify worker responses are JavaScript, not Access login HTML.

The worker handles **only push and notificationclick**. It has no fetch listener, cache,
offline app shell, authenticated data or tokens. A browser may install it but it never serves
stale chats. Push wakes the already-installed worker without fetching the authenticated app;
tapping a notification opens/focuses `/` and Access can require login then. No Access cookie
or token is sent to the push service. Notifications are deliberately generic (“An assistant
has an update”), with no transcript/question/private URL on the lock screen. Revoking Access
does not automatically revoke an already-issued push subscription; remove that subscription
or disable workspace push as well. Delivery is best-effort (no durable retries or device-sync
repair after a browser subscription expires). Unsubscribe before switching workspace/account
on a shared device. Test real APNs/FCM delivery and expired-session behavior after deployment;
headless Chrome registration and local encryption tests do not establish iOS delivery.

The notify facade accepts `{ntfy?: config, webPush?: true}` and attempts both channels
independently; Web Push always checks `webPushEnabled`. Omitting the config means push-only.
Legacy `NtfyConfig`/`Notifier` arguments retain their original behavior. Coding handoffs must
use the channel object and must not return early merely because no ntfy topic is configured.

Reference: [WebKit's iOS Web Push requirements](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/).

## Master-key rotation (offline, transactional)

Never replace a key without keeping its old version. `NOOK_MASTER_KEY_VERSION` (default 1)
identifies the current key. `NOOK_OLD_MASTER_KEYS` is a comma-separated list
`1:base64key,2:base64key`; every key must decode to 32 bytes, versions must be positive,
unique integers, and the current version must not also appear in the old list. File alternatives
are `NOOK_MASTER_KEY_FILE` and `NOOK_OLD_MASTER_KEYS_FILE` (same text formats). Environment
values take precedence. The app validates the complete ring at boot, decrypts by each row's
stored `key_version`, and encrypts new values with the current version. Missing old versions
fail closed. The existing workspace/connection AAD is preserved.

`node scripts/rotate-master-key.mjs` runs inside the image and requires `DATABASE_URL` plus
the complete new ring. It locks encrypted tables, verifies every ciphertext (including current
rows), rewraps provider connections, Web Push VAPID private keys and T3/ntfy credentials in
one transaction, and skips rows already on the current version. Any failure rolls back all
updates. It refuses unknown `*_enc` bytea columns rather than silently leaving them behind.
Run again safely after an ambiguous command failure; a completed second run reports zero.
Stop the app first: locks alone cannot update the keyring cached in a running process.

Example **first rotation, version 1 → 2**, as the rootless Podman service owner. Do not paste
secrets in command arguments or shell history. Disable shell tracing. First run a coordinated
backup (`systemctl --user start nook-backup` and wait for it to finish), verify it, and preserve
both the old key and new key separately from database/blob backups.

```bash
systemctl --user stop nook.service
umask 077
rotation_dir=$(mktemp -d)
podman secret inspect --showsecret --format '{{.SecretData}}' nook_master_key > "$rotation_dir/v1"
# Also retain the original old-key ring for rollback (initially whitespace).
podman secret inspect --showsecret --format '{{.SecretData}}' nook_old_master_keys > "$rotation_dir/old-ring"
openssl rand -base64 32 | tr -d '\n' > "$rotation_dir/v2"
{ printf '1:'; tr -d '\r\n' < "$rotation_dir/v1"; } > "$rotation_dir/new-ring"
podman secret create nook_master_key_v2 "$rotation_dir/v2"
podman secret rm nook_old_master_keys
podman secret create nook_old_master_keys "$rotation_dir/new-ring"
podman run --rm --network nook \
  --secret nook_database_url,type=env,target=DATABASE_URL \
  --secret nook_master_key_v2,type=env,target=NOOK_MASTER_KEY \
  --secret nook_old_master_keys,type=env,target=NOOK_OLD_MASTER_KEYS \
  --env NOOK_MASTER_KEY_VERSION=2 \
  localhost/nook:latest node scripts/rotate-master-key.mjs
# Only after successful rewrap: set NOOK_MASTER_KEY_VERSION=2 in ~/.config/nook/nook.env.
# Add the line if absent; keep just one version line. Then:
deploy/install.sh
```

The installer selects `nook_master_key` for version 1, `nook_master_key_vN` for later versions,
requires the selected secret to exist, and mounts `nook_old_master_keys` as a Podman secret.
It never generates a replacement for a configured version. On a fresh/pre-rotation install,
the old-key secret is created once with whitespace (an empty ring). Ensure the image contains
the rotation command before starting the procedure. The checked-in network Quadlet explicitly sets `NetworkName=nook`, used by the command above.

If rewrap fails, keep the app stopped, fix missing keys/schema/DB access and retry unchanged.
To return to version 1 **before any successful rewrap**, restore `old-ring` as the
`nook_old_master_keys` secret; the new ring contains version 1 and would correctly fail as a
duplicate with current version 1. After successful rewrap, rolling back requires running the
command with current version 1 and old version 2 loaded, or restoring the coordinated backup
and its matching keyring. Never just downgrade the env version or remove the new key.

For later rotations, include **every older version still needed by live rows or retained
backups** in the staged new ring, plus the previous current key; do not repeat this first-rotation
example unchanged. Verify provider use, T3 credentials and push after restart; run the rewrap
command again offline to confirm zero pending rows. Back up the complete ring securely, then
remove the staging directory (`rm -r -- "$rotation_dir"; unset rotation_dir`). Filesystem deletion
is not guaranteed secure erasure on SSD/snapshots. Old keys may be removed from the live ring
only once no live row uses them; retain them separately until all corresponding backups expire.
A keyring does not protect against compromise of the running app/host or both keys and dumps.

Local regression test (only the assigned throwaway DB, app stopped):
`DATABASE_URL=postgres://nook@127.0.0.1:5433/nook_s4 node tests/step4-rotation.mjs`.
