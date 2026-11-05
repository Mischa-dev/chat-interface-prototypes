# Deploying nook to the Red Hat server

nook runs as two rootless Podman containers managed by systemd (Quadlets): `nook-db`
(Postgres 17, never published) and `nook` (the app, published only on `127.0.0.1:3900`).
Your existing `cloudflared` forwards `chat.mischanelson.dev` to it, and **Cloudflare Access**
(sign in with Google) guards the door. The app itself also verifies every request's Access token,
so even a misconfigured tunnel can't let a stranger in.

## 1. Cloudflare Access + Google login (Cloudflare dashboard, ~5 min)

1. **Zero Trust → Settings → Authentication → Login methods → Add new → Google.**
   Follow Cloudflare's prompt (it walks you through making a Google OAuth client and pasting
   the client id/secret). Test it with the "Test" button.
2. **Zero Trust → Access → Applications → Add an application → Self-hosted.**
   - Application domain: `chat.mischanelson.dev`
   - Session duration: e.g. `1 month` (how often your phone has to sign in again)
   - Identity providers: **Google** only
   - Policy: name `owner`, action **Allow**, include **Emails** → `mischa.nelson07@gmail.com`
3. Open the app's **Overview** and copy the **Application Audience (AUD) Tag**.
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
- Backup (daily is plenty for now):
  `podman exec nook-db pg_dump -U nook nook | gzip > ~/nook-backup-$(date +%F).sql.gz`
- A restart never loses a conversation: a reply that was mid-stream is kept and marked
  "interrupted" with a retry button.
