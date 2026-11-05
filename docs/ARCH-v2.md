# nook v2: everything is a widget

Owner direction (2026-11-05): mockup **B** ("bare": text floating over the dimmed scene, mono gutter with
who/when, a `›` command line, slim status line) is the default look. Go all in on customization: every
piece of UI is a widget, including the chat log and the composer. Layouts go beyond a fixed grid (a
window-manager model), and the phone stays simple. Scene visibility must be able to go all the way up.
Live-switch themes, layouts and widgets. A command palette and slash commands give power users the
keyboard path. v1 source is backed up at `../nook-v1-src-backup/`.

## Layout model (src/lib/shell/layout.ts)

```ts
type Basis = 'auto' | `${number}fr` | `${number}px`;
type Node =
  | { kind: 'split'; id; dir: 'row' | 'col'; children: { node: Node; basis: Basis }[] }
  | { kind: 'widget'; id; type: WidgetType; props: Record<string, unknown>; frame: Frame };
interface Float { id; type; props; frame; x; y; w; h }   // percent of stage, z-order = array order
interface Frame { style: 'none' | 'scrim' | 'tile' | 'panel' | 'glass'; opacity?: number; pad?: number }
interface Layout {
  id; name;
  desktop: { root: Node; floats: Float[] };
  phone: { pages: Node[] };              // each page = a col split; page 0 holds log + composer
  chrome: { gap: number; inset: number; radius: number; border: number; blur: number };
}
```
- Desktop renders the tiling tree with flexbox. Dividers sit between resizable (`fr`/`px`) siblings. Floats render absolutely on top.
- Phone renders pages as a horizontal pager (swipe on the status line or use the dots; right-edge swipe goes to the next page). Left-edge swipe still opens the threads drawer.
- Edit mode (`shell.edit`): enter it from the **layout** button in the status line, the sidebar footer, ⌘E, ⌘K or `/edit`. Every widget shows a grip with its name and a × to remove it. Drag a tiled widget (on phone, by its grip) onto another widget: dropping on an edge places it beside, and the centre swaps the two. The "drop here to float" target floats it. Drag a float against the left or right stage edge to dock it. Click a widget for its toolbar (change type, split, frame, settings). All of it is undoable (`shell/dnd.svelte.ts`, `shell.dropOn`).
- Layout presets are just Layouts: **Bare** (B), **Tiled** (A), **Panel** (C), **Dashboard**, **Focus**. The user's edits are saved as "custom" copies, persisted in `nook.layout.v1`.

## Widgets (src/lib/widgets/, registry in src/lib/shell/registry.ts)

Every widget gets `{ inst, props, size }`, where size comes from a ResizeObserver: `compact` / `regular` / `wide`. Each widget declares `{ type, name, icon, desc, defaults, settings schema, minW, minH }`.

| type | what |
|---|---|
| `log` | conversation (props: `thread: 'active' \| id`, `style: log/minimal/bubbles/terminal/cards`) |
| `composer` | command line (props: `variant: line/pill/box`, `hints`, `prompt` glyph) |
| `status` | status line (props: `items[]`: crumb, model, effort, ctx, rate, agents, clock, scene, queue) |
| `threads` | thread list |
| `inspector` | model / effort / speed / context readout + controls |
| `agents` | live agent roster |
| `clock` | big clock / date |
| `fetch` | neofetch-style card (logo + key: value lines) |
| `notes` | persistent scratchpad |
| `keys` | keybind hints |
| `scene` | scene switcher card |
| `artifact` | artifact pane (opens here if present, else overlay) |
| `queue` | queued / steering messages |

## Themes (src/lib/shell/themes.ts)
Ricer palettes: nook, Tokyo Night, Catppuccin Mocha/Latte, Gruvbox, Rosé Pine, Nord, Everforest, Kanagawa, Paper. Each theme sets `--fg/--fg-2/--fg-3/--accent/--acc2/--ok/--warn/--danger/--veil`. The scene veil strength is its own knob (0 = scene fully visible).

## Commands (src/lib/shell/commands.ts)
One registry powers ⌘K and `/slash` in the composer: `/theme`, `/layout`, `/scene`, `/model`, `/effort`, `/fast`, `/widget add|remove`, `/edit` (layout edit mode), `/new`, `/compact`, `/clear`, `/veil`, `/font`.

## Kept from v1
core/* (chat engine, rice, agents, motion, keys, artifacts), scenes/*, Overlay, MessageMenu, SendButton, ModelMenu, AttachMenu, Profile, Call, ArtifactView, ScenePicker, Toasts. App.svelte becomes the host: backdrop, Shell, overlays.
