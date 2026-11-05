# chat-interface-prototypes

Working name. The app inside is **nook**: a minimal, extremely customizable AI chat interface
(pixel-art scenes, everything-is-a-widget layouts), on its way from a mocked UI prototype to a
real self-hosted assistant.

- Plan: [`docs/PLAN-v3.md`](docs/PLAN-v3.md) (architecture and build order)
- UI architecture: [`docs/ARCH-v2.md`](docs/ARCH-v2.md)
- Spikes: `spikes/` · Deployment: `deploy/`

---

# nook

> **v2 (current): everything is a widget.** Default look is "Bare" (text over the scene, mono gutter, `›` command line).
> Layouts are a window-manager model (tiling splits + floating widgets; phone = stacked pages) with presets
> Bare / Tiled / Panel / Dashboard / Focus, ~24 widgets, ricer themes, ⌘K palette with direct results, `/slash`
> commands and an edit mode (⌘E) with undo/redo that forks presets on first edit. Architecture: `docs/ARCH-v2.md`.
> Reviewed by GPT‑6.1 Sol over 4 scored rounds (6.5 → 7.6 → 7.9 → **8.1/10**). v1 source: `../nook-v1-src-backup/`.
>
> Edit: the **layout** button in the status line (or ⌘E). Drag widgets onto each other (edge = beside, centre = swap), × removes, and floats dock at the screen edges.
>
> Keys: ⌘K palette · ⌘E edit layout · ⌘B scenes · ⌘, settings · ⌘/ model · ⇧↵ queue · ⌘Z/⇧⌘Z undo in edit mode.

A minimal, extremely customizable ("riced") AI chat UI with calm animated pixel-art scenes.
UI prototype only: every provider, model, voice service, agent and reply is mocked locally.

## Open it

| What | URL |
|---|---|
| Phone over Tailscale (built app) | http://nixos.tail6b11cc.ts.net:4180 (or http://100.84.251.51:4180) |
| Live dev server (hot reload) | http://nixos.tail6b11cc.ts.net:5180 |

On iPhone: open the 4180 link in Safari → Share → **Add to Home Screen** for full-screen, safe-area-correct behaviour.

```bash
export PATH=/nix/store/frlyjd2wya3rk8xmdc98yq3x0rhpkh9n-nodejs-24.21.0/bin:$PATH
npm install
npm run dev      # http://localhost:5180 (also on LAN/Tailscale)
npm run check    # svelte-check, currently 0 errors / 0 warnings
npm run build && npm run serve   # static build on :4180 (crash-proof server, survives rebuilds)
```

## What's in it

- **Scenes**: Dusk Grove, Rain Lake, Aurora Peaks, Sakura Meadow, Low Tide, Ember Camp (procedural pixel art, no third-party assets), plus Drift, Paper Dawn (smooth) and Plain. They dim and desaturate behind conversations, follow a constant on-screen pixel size, pause when hidden, and become still frames under reduced motion.
  - Switch scenes: ⌘/Ctrl+B opens a full-screen preview with ←/→ (swipe on phone), Alt+←/→ cycles, or use the sidebar footer and Customize → Scene.
- **Composer** (always at the bottom):
  - **Send** never greys out. While a reply runs it *steers* at the next pause (end of a sentence or thinking step). While compacting it auto-queues. Shift+Enter queues. Hold Send (or right-click) for Steer / Queue / Stop & send, or Think harder / Send fast when idle.
  - **Voice**: tap to dictate, hold to push-to-talk. The provider is chosen in settings.
  - **One model control for every provider**: model, Thinking (effort) and Speed, with each provider's native parameter shown on hover.
  - **+ menu**: clipboard suggestion and recent photos first, then Photos / Files / Camera, with the rest under More. Paste and drag-and-drop work too.
- **Messages**:
  - **Styles**: Minimal, Bubbles, Terminal and Cards, plus group styles (Bubbles, Transcript, Stage).
  - Thinking disclosure, steer/queue tags, reactions, edit / regenerate / branch, and live **artifacts** (timer, palette, checklist) whose state survives closing.
- **Gestures**:
  - Phone: edge swipe opens the sidebar (Card / Edge / Full variants). Message swipe left/right, long-press and double-tap are each mappable to reply / regenerate / menu / copy / react / nothing.
  - Long-press menu comes in two styles: List or Janitor-style Pills.
  - Desktop gets a compact right-click menu.
- **Agents and groups**:
  - Persona chats with a profile picture header, call button (circle-reveal call screen) and a profile page: avatar (initial, pixel or upload), name, role/bio, model, tools, behaviour toggles.
  - Group chats with per-group reply policy (Everyone / Relevant / Round robin).
- **Customize** (⌘/Ctrl+,): 8 presets (Grove, Rainy Day, Terminal, Messenger, Paper, Arcade, Sunset, Void). Also mode (Scene / System / Dark / Light), accent, material (glass / solid / outline / ghost), radius, composer shape, 7 fonts, size, density, motion, scene dim/blur/speed/pixel size, message & group styles, sidebar style, model placement, send style, interface font, every shortcut (with conflict prompt) and gesture. Export / import the whole rice as JSON.
- **Persistence**: settings, chats, drafts, queues, pending attachments, agent edits and artifact state (running timers, checklists) are saved in localStorage and validated on load. Reset with Customize → Controls → Reset demo chats.

## Layout (framework-ish)

```
src/lib/core     contracts + state: types, models (provider catalogue), chat engine, agents, rice (settings/presets),
                 motion (spring solver + transitions), keys, artifacts, markdown
src/lib/scenes   pixel toolkit (dithering, ridges, pines, clouds) + scene definitions + SceneCanvas
src/lib/ui       App shell, Composer, SendButton, ModelMenu, AttachMenu, Overlay (popover ⇄ sheet), MessageMenu,
                 Thread/Message, Sidebar, TopBar, Customize, ScenePicker, Profile, Call, ArtifactView
```

A real backend replaces `core/chat.svelte.ts` (streaming, steer, queue, compaction) and `core/models.ts` (providers/capabilities). The UI branches only on normalized capabilities (`effort[]`, `fast`, `steer`, `vision`, `voice`), never on provider names.

## Known limits

- Everything is mock data. There are no network calls, real voice, real calls or real uploads (file pickers just read names and make local previews).
- Verified with headless Chrome at phone (390×844, touch) and desktop sizes, plus 5 GPT‑6.1 Sol review rounds. Not yet tested on a physical iPhone: the iOS keyboard, Safari edge-swipe conflicts, haptics and real GPU performance need a device pass.
- Scenes are procedural, drawn in code, so they are fully license-clean. Dropping in CC0 sprite sheets later would be easy: a scene is a `setup()` that returns `frame(t)`.
