# nook status (5 Nov 2026)

Production: https://chat.mischanelson.dev runs commit 87dffe1 (RHEL 10.2, rootless Podman, Cloudflare
Access with Google + required MFA). Database migrations 001–012 are applied. Daily backups of the
database and uploaded files are taken.

## Plan coverage (docs/PLAN-v3.md)

| Step | Status |
|---|---|
| 0 T3 spike | Done (spikes/t3/FINDINGS.md) |
| 1 Real chat | Done and live: OpenAI + Anthropic tested live; server-owned runs; stop/queue/interrupt/retry/edit; restart recovery |
| 2 Personal workspace | Done and live: tool calling; visuals (mermaid, vega-lite, tables, SVG, calc); automatic memory, memory log/undo, past-chat search, Memory panel, recall eval; uploads (images/PDF/text); context checkpoints and /compact; OpenAI-compatible adapter; import of old browser chats. The Mem0 bake-off was attempted and documented (docs/memory-bakeoff.md); the native store ships. |
| 3 Coding handoffs | Built, reviewed twice and live, but **not configured**: launch cards with approval, code-only watching, wake rules (all done → chat model; partial → small model; questions per standing instructions), limits, ntfy + Web Push. Blocked on reaching T3 from the server (see below). |
| 4 Richer assistance | Done and live: interactive HTML visuals (opt-in, sandboxed; limits in docs/sandbox.md); steering at tool and sentence boundaries; Web Push; master-key rotation. Hybrid (vector) memory search is **deferred**: the recall eval doesn't need it (22/22) and pgvector isn't in the stack. |
| Backlog | Voice and calls (owner decision) |

Each step went through GPT-6.1 Sol deep reviews. Every finding from those reviews was fixed and
re-verified with the reviewer's own reproductions. The final gate on c219d04 found no P0–P2 issues
and said both "deploy" and "T3 safe to enable".

## Needs the owner

1. **Server → T3 reachability (blocks step 3 in production).** The RHEL host can't open any TCP
   connection to the NixOS machine over the tailnet. Even ports the phone can reach fail, so a
   Tailscale access rule most likely stops `redhat` from reaching `nixos`. Options are in
   docs/t3-connector.md. Recommended:
   - (a) a Tailscale grant that lets only the `redhat` node reach one HTTPS port on `nixos`;
   - (b) on nixos, `tailscale serve --bg --https=<port> http://127.0.0.1:3773`, which exposes T3
     to the tailnet only;
   - (c) checking that the nook container can resolve and reach that HTTPS name (rootless DNS);
   - (d) issuing tokens on nixos (`t3 auth session issue --scope orchestration:read --scope
     orchestration:operate --subject mcp-client …` plus a second, ordinary token) and pasting them
     into Customize → Chat → Coding (T3), with the project allowlist.
2. **Notifications.** An ntfy topic (and the ntfy app on the phone), and/or Add to Home Screen on
   the iPhone, then enable push in Customize.
3. **A live check of the new tools.** One chat message on the site, e.g. "compare three options as
   a chart", is the first live provider test of tool calling and visuals. Automated tests used mock
   and fake providers.
4. **Optional:** a separate registrable domain for interactive HTML, so a runaway widget can't
   freeze the tab (docs/sandbox.md).
5. **Physical iPhone pass:** keyboard, safe areas, PWA push.

## Known limits

- Single-server watch coordination.
- Ambiguous T3 dispatches need manual reconciliation.
- Automation limits count operations, not dollars.
- Memory privacy filters are heuristic.
- Provider request shapes were verified against fake servers; live acceptance was checked only for
  plain chat.
