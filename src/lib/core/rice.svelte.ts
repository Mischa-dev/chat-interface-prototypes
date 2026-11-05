/* ------------------------------------------------------------------------
 * The "rice": every customisable knob in one serialisable object.
 * Presets are partial rices; export/import is plain JSON (dotfiles energy).
 * --------------------------------------------------------------------- */
import { sceneById } from '../scenes/scenes';
import { themeById } from '../shell/themes';

export type FontId = 'geist' | 'inter' | 'rounded' | 'serif' | 'mono' | 'pixel' | 'system';
export type MsgAction = 'regenerate' | 'reply' | 'menu' | 'copy' | 'react' | 'none';
export type KeyAction =
  | 'send' | 'queue' | 'newline' | 'newChat' | 'sidebar' | 'model' | 'attach' | 'voice'
  | 'scenes' | 'sceneNext' | 'scenePrev' | 'customize' | 'stop' | 'focus' | 'effortUp' | 'fast' | 'palette' | 'edit';

export interface Rice {
  // colour + material
  mode: 'dark' | 'light' | 'auto' | 'scene';
  /** colour scheme (shell/themes.ts) */
  theme: string;
  accentMode: 'theme' | 'scene' | 'custom';
  accent: string;
  surface: 'glass' | 'solid' | 'outline' | 'ghost';
  radius: number;
  barShape: 'match' | 'pill' | 'soft' | 'square';
  // type
  font: FontId;
  textSize: number;
  density: 'compact' | 'cozy' | 'airy';
  // scene
  scene: string;
  dim: number;
  /** local reading backdrop behind the conversation, independent of scene dim */
  readAid: number;
  blur: number;
  sceneSpeed: number;
  detail: 'chunky' | 'fine' | 'crisp';
  focusDim: boolean;
  grain: boolean;
  // messages
  msgStyle: 'log' | 'minimal' | 'bubbles' | 'terminal' | 'cards';
  groupStyle: 'bubbles' | 'transcript' | 'stage';
  avatars: 'auto' | 'always' | 'never';
  userSide: 'right' | 'left';
  timestamps: boolean;
  // layout
  sidebar: 'float' | 'dock' | 'rail';
  modelSpot: 'auto' | 'bar' | 'above' | 'top' | 'hidden';
  sendStyle: 'mono' | 'accent';
  msgMenu: 'list' | 'pills';
  uiFont: 'clean' | 'match';
  barWidth: number;
  showVoice: boolean;
  // behaviour
  sendDefault: 'steer' | 'queue';
  shiftEnter: 'queue' | 'newline';
  motion: 'full' | 'calm' | 'off';
  voice: string;
  keys: Record<KeyAction, string>;
  gestures: {
    swipeLeft: MsgAction;
    swipeRight: MsgAction;
    longPress: MsgAction;
    doubleTap: MsgAction;
    edgeSwipe: 'sidebar' | 'none';
    holdSend: 'menu' | 'queue';
  };
}

export const defaultKeys: Record<KeyAction, string> = {
  send: 'Enter',
  queue: 'Shift+Enter',
  newline: 'Mod+Enter',
  newChat: 'Mod+Shift+O',
  sidebar: 'Mod+\\',
  model: 'Mod+/',
  attach: 'Mod+U',
  voice: 'Mod+Shift+V',
  scenes: 'Mod+B',
  sceneNext: 'Alt+ArrowRight',
  scenePrev: 'Alt+ArrowLeft',
  customize: 'Mod+,',
  stop: 'Escape',
  focus: 'Mod+L',
  palette: 'Mod+K',
  edit: 'Mod+E',
  effortUp: 'Mod+Shift+E',
  fast: 'Mod+Shift+F'
};

export const keyLabels: Record<KeyAction, string> = {
  send: 'Send (steer)', queue: 'Queue message', newline: 'New line', newChat: 'New chat', sidebar: 'Toggle sidebar',
  model: 'Model & effort', attach: 'Add content', voice: 'Voice', scenes: 'Scene picker', sceneNext: 'Next scene',
  scenePrev: 'Previous scene', customize: 'Customize', stop: 'Stop reply', focus: 'Focus composer', palette: 'Command palette', edit: 'Edit layout', effortUp: 'Cycle effort', fast: 'Toggle fast'
};

export const defaults: Rice = {
  mode: 'scene', theme: 'nook', accentMode: 'theme', accent: '#8b9cff', surface: 'glass', radius: 18, barShape: 'match',
  font: 'geist', textSize: 15, density: 'cozy',
  scene: 'dusk', dim: 0.4, readAid: 0.8, blur: 0, sceneSpeed: 1, detail: 'fine', focusDim: true, grain: false,
  msgStyle: 'log', groupStyle: 'transcript', avatars: 'auto', userSide: 'right', timestamps: false,
  sidebar: 'float', modelSpot: 'auto', sendStyle: 'mono', msgMenu: 'list', uiFont: 'clean', barWidth: 720, showVoice: true,
  sendDefault: 'steer', shiftEnter: 'queue', motion: 'full', voice: 'system',
  keys: { ...defaultKeys },
  gestures: { swipeLeft: 'reply', swipeRight: 'menu', longPress: 'menu', doubleTap: 'react', edgeSwipe: 'sidebar', holdSend: 'menu' }
};

export interface Preset { id: string; name: string; note: string; rice: Partial<Rice> }

export const presets: Preset[] = [
  { id: 'grove', name: 'Grove', note: 'The default. Dusk forest, glass, quiet type.', rice: { scene: 'dusk', mode: 'scene', surface: 'glass', font: 'geist', radius: 18, msgStyle: 'minimal', barShape: 'match', accentMode: 'scene', dim: 0.46, blur: 0 } },
  { id: 'rainy', name: 'Rainy Day', note: 'Rain on the lake, cool blues, soft corners.', rice: { scene: 'rain', mode: 'scene', surface: 'glass', font: 'inter', radius: 22, msgStyle: 'minimal', barShape: 'pill', accentMode: 'scene', dim: 0.3 } },
  { id: 'terminal', name: 'Terminal', note: 'Mono, square, transcript. For the tiling-WM crowd.', rice: { scene: 'aurora', mode: 'scene', surface: 'outline', font: 'mono', radius: 0, msgStyle: 'terminal', barShape: 'square', accentMode: 'custom', accent: '#7ee787', dim: 0.55, textSize: 14, groupStyle: 'transcript', uiFont: 'match', sendStyle: 'accent' } },
  { id: 'messenger', name: 'Messenger', note: 'Bubbles, avatars, round everything.', rice: { scene: 'sakura', mode: 'scene', surface: 'solid', font: 'rounded', radius: 24, msgStyle: 'bubbles', barShape: 'pill', accentMode: 'scene', dim: 0.42, avatars: 'always', groupStyle: 'bubbles', sendStyle: 'accent' } },
  { id: 'paper', name: 'Paper', note: 'Light, editorial serif, almost no chrome.', rice: { scene: 'dawn', mode: 'scene', surface: 'ghost', font: 'serif', radius: 10, msgStyle: 'minimal', barShape: 'soft', accentMode: 'scene', dim: 0.1, textSize: 16 } },
  { id: 'arcade', name: 'Arcade', note: 'Pixel font, chunky pixels, campfire glow.', rice: { scene: 'ember', mode: 'scene', surface: 'solid', font: 'pixel', radius: 4, msgStyle: 'cards', barShape: 'square', accentMode: 'scene', detail: 'chunky', dim: 0.25, textSize: 15, uiFont: 'match', sendStyle: 'accent' } },
  { id: 'sunset', name: 'Sunset', note: 'Ocean glitter, warm accent, cards.', rice: { scene: 'tide', mode: 'scene', surface: 'glass', font: 'geist', radius: 14, msgStyle: 'cards', barShape: 'soft', accentMode: 'scene', dim: 0.32 } },
  { id: 'void', name: 'Void', note: 'No scene. Pure, flat, focused.', rice: { scene: 'none', mode: 'scene', surface: 'solid', font: 'inter', radius: 12, msgStyle: 'minimal', barShape: 'soft', accentMode: 'custom', accent: '#9aa7ff', dim: 0 } }
];

export const fonts: Record<FontId, { label: string; stack: string }> = {
  geist: { label: 'Geist', stack: "'Geist Variable', ui-sans-serif, system-ui, sans-serif" },
  inter: { label: 'Inter', stack: "'Inter Variable', ui-sans-serif, system-ui, sans-serif" },
  rounded: { label: 'Nunito', stack: "'Nunito Variable', ui-rounded, system-ui, sans-serif" },
  serif: { label: 'Fraunces', stack: "'Fraunces Variable', ui-serif, Georgia, serif" },
  mono: { label: 'JetBrains Mono', stack: "'JetBrains Mono Variable', ui-monospace, monospace" },
  pixel: { label: 'Pixelify', stack: "'Pixelify Sans', 'JetBrains Mono Variable', monospace" },
  system: { label: 'System', stack: "system-ui, -apple-system, 'Segoe UI', sans-serif" }
};

const KEY = 'nook.rice.v2';

/* ---- validation: only known keys, right types, allowed values, sane ranges ---- */
const enums: Partial<Record<keyof Rice, readonly string[]>> = {
  mode: ['dark', 'light', 'auto', 'scene'], accentMode: ['theme', 'scene', 'custom'], surface: ['glass', 'solid', 'outline', 'ghost'],
  barShape: ['match', 'pill', 'soft', 'square'], font: Object.keys(fonts), density: ['compact', 'cozy', 'airy'],
  detail: ['chunky', 'fine', 'crisp'], msgStyle: ['log', 'minimal', 'bubbles', 'terminal', 'cards'], groupStyle: ['bubbles', 'transcript', 'stage'],
  avatars: ['auto', 'always', 'never'], userSide: ['right', 'left'], sidebar: ['float', 'dock', 'rail'],
  modelSpot: ['auto', 'bar', 'above', 'top', 'hidden'], sendStyle: ['mono', 'accent'], msgMenu: ['list', 'pills'], uiFont: ['clean', 'match'],
  sendDefault: ['steer', 'queue'], shiftEnter: ['queue', 'newline'], motion: ['full', 'calm', 'off']
};
const ranges: Partial<Record<keyof Rice, [number, number]>> = { readAid: [0, 1], radius: [0, 28], textSize: [12, 22], dim: [0, 0.94], blur: [0, 24], sceneSpeed: [0, 2], barWidth: [480, 1100] };
const msgActs = ['regenerate', 'reply', 'menu', 'copy', 'react', 'none'];

export function sanitize(v: unknown): Rice {
  const out: Rice = structuredClone(defaults);
  if (!v || typeof v !== 'object') return out;
  const src = v as Record<string, unknown>;
  for (const k of Object.keys(defaults) as (keyof Rice)[]) {
    const val = src[k];
    if (val === undefined) continue;
    const def = defaults[k];
    if (k === 'keys' && val && typeof val === 'object') {
      for (const a of Object.keys(defaultKeys) as KeyAction[]) { const c = (val as Record<string, unknown>)[a]; if (typeof c === 'string' && c.length < 40) out.keys[a] = c; }
    } else if (k === 'gestures' && val && typeof val === 'object') {
      const g = val as Record<string, unknown>;
      for (const gk of ['swipeLeft', 'swipeRight', 'longPress', 'doubleTap'] as const) if (msgActs.includes(g[gk] as string)) out.gestures[gk] = g[gk] as MsgAction;
      if (g.edgeSwipe === 'sidebar' || g.edgeSwipe === 'none') out.gestures.edgeSwipe = g.edgeSwipe;
      if (g.holdSend === 'menu' || g.holdSend === 'queue') out.gestures.holdSend = g.holdSend;
    } else if (enums[k]) {
      if (enums[k]!.includes(val as string)) (out as unknown as Record<string, unknown>)[k] = val;
    } else if (typeof def === 'number') {
      const n = Number(val);
      const [lo, hi] = ranges[k] ?? [-Infinity, Infinity];
      if (Number.isFinite(n)) (out as unknown as Record<string, unknown>)[k] = Math.min(hi, Math.max(lo, n));
    } else if (typeof def === 'boolean') {
      if (typeof val === 'boolean') (out as unknown as Record<string, unknown>)[k] = val;
    } else if (k === 'accent') {
      if (typeof val === 'string' && /^#[0-9a-f]{6}$/i.test(val)) out.accent = val;
    } else if (typeof def === 'string' && typeof val === 'string' && val.length < 40) {
      (out as unknown as Record<string, unknown>)[k] = val; // scene, voice (unknown ids fall back at lookup)
    }
  }
  return out;
}

function load(): Rice {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? sanitize(JSON.parse(raw)) : structuredClone(defaults);
  } catch { return structuredClone(defaults); }
}

const COUNTERPART: Record<string, string> = { mocha: 'latte', latte: 'mocha', nook: 'paper', paper: 'nook' };

class RiceStore {
  r = $state<Rice>(typeof localStorage === 'undefined' ? structuredClone(defaults) : load());
  systemDark = $state(true);
  systemReduce = $state(false);
  preset = $state<string | null>(null);

  scene = $derived(sceneById(this.r.scene));
  themeObj = $derived(themeById(this.r.theme));
  dark = $derived(this.r.mode === 'dark' ? true : this.r.mode === 'light' ? false : this.r.mode === 'auto' ? this.systemDark : this.themeObj.tone === 'dark');
  /** the palette actually painted: a theme whose tone fights the light/dark mode swaps to its counterpart */
  palette = $derived(this.themeObj.tone === (this.dark ? 'dark' : 'light') ? this.themeObj : themeById(COUNTERPART[this.themeObj.id] ?? (this.dark ? 'nook' : 'paper')));
  accent = $derived(this.r.accentMode === 'scene' ? this.scene.accent : this.r.accentMode === 'theme' ? this.palette.accent : this.r.accent);
  motion = $derived(this.systemReduce && this.r.motion === 'full' ? 'calm' : this.r.motion);

  init() {
    const dm = matchMedia('(prefers-color-scheme: dark)');
    const rm = matchMedia('(prefers-reduced-motion: reduce)');
    this.systemDark = dm.matches; this.systemReduce = rm.matches;
    dm.addEventListener('change', (e) => (this.systemDark = e.matches));
    rm.addEventListener('change', (e) => (this.systemReduce = e.matches));
  }
  save() { try { localStorage.setItem(KEY, JSON.stringify(this.r)); } catch { /* private mode */ } }
  /** the one way to pick a theme (palette, slash, cycling, settings): a custom accent yields to the theme */
  setTheme(id: string) { this.r.theme = id; if (this.r.accentMode === 'custom') this.r.accentMode = 'theme'; this.preset = null; this.save(); }
  set<K extends keyof Rice>(k: K, v: Rice[K]) { this.r[k] = v; this.preset = null; this.save(); }
  apply(p: Preset) {
    const keep = { keys: this.r.keys, gestures: this.r.gestures, voice: this.r.voice, sendDefault: this.r.sendDefault, shiftEnter: this.r.shiftEnter, motion: this.r.motion };
    this.r = { ...structuredClone(defaults), ...p.rice, ...keep };
    this.preset = p.id;
    this.save();
  }
  reset() { this.r = structuredClone(defaults); this.preset = 'grove'; this.save(); }
  export() { return JSON.stringify(this.r, null, 2); }
  import(json: string) {
    const v = JSON.parse(json);
    if (typeof v !== 'object' || !v || Array.isArray(v)) throw new Error('Not a rice');
    this.r = sanitize(v);
    this.preset = null;
    this.save();
  }
}

export const rice = new RiceStore();
