/* Shell state: layouts (live-switchable, editable, persisted), edit mode, phone page. */
import { presetLayouts, findNode, walk, W, S, F, type Layout, type Node, type SplitNode, type WidgetNode, type WidgetType, type Frame, type Float, type Basis } from './layout';
import { uid } from '../core/util';
import { wdata } from '../widgets/store.svelte';
import { registry } from './registry';
import { toast } from '../core/toast.svelte';
import { persist } from '../core/persist.svelte';

const KEY = 'nook.layout.v1';
export type DropZone = 'left' | 'right' | 'top' | 'bottom' | 'center';
/** widgets that size to their content when stacked vertically */
const AUTO_H = new Set<WidgetType>(['status', 'composer', 'keys']);
/** bump when presets change: saved copies of presets are refreshed, custom layouts kept */
export const PRESET_VERSION = 7;

const FRAMES = new Set(['none', 'scrim', 'tile', 'panel', 'glass']);
const BASIS = /^(auto|\d+(\.\d+)?(fr|px))$/;
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
function okFrame(f: unknown): Frame { const x = (f ?? {}) as Partial<Frame>; return { style: FRAMES.has(x.style as string) ? (x.style as Frame['style']) : 'none', opacity: x.opacity == null ? undefined : num(x.opacity, 1), pad: x.pad == null ? undefined : num(x.pad, 0), title: !!x.title, focus: !!x.focus }; }
/** widget props are plain settings: keep only strings, finite numbers, booleans and string lists */
function okProps(p: unknown): Record<string, unknown> {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(p)) {
    if (typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) out[k] = v;
    else if (Array.isArray(v) && v.every((s) => typeof s === 'string')) out[k] = [...v];
  }
  return out;
}
/** one-per-layout widgets (composer, artifact…): later duplicates become empty slots */
function dedupeSingles(roots: Node[], floats: Float[] = []) {
  const seen = new Set<WidgetType>();
  const fix = (n: { type: WidgetType; props: Record<string, unknown> }) => {
    if (!registry[n.type].single) return;
    if (seen.has(n.type)) { n.type = 'spacer'; n.props = { pick: true }; } else seen.add(n.type);
  };
  roots.forEach((r) => walk(r, (x) => { if (x.kind === 'widget') fix(x); }));
  floats.forEach(fix);
}
/** deep-validate a saved node; unknown widgets become empty slots, duplicate ids are re-minted */
function okNode(n: unknown, seen: Set<string>): Node | null {
  const x = n as Record<string, unknown>;
  if (!x || typeof x !== 'object') return null;
  let id = typeof x.id === 'string' && x.id ? x.id : uid('n');
  if (seen.has(id)) id = uid('n');
  seen.add(id);
  if (x.kind === 'widget') {
    const type = (typeof x.type === 'string' && Object.hasOwn(registry, x.type) ? x.type : 'spacer') as WidgetType;
    return { kind: 'widget', id, type, props: okProps(x.props), frame: okFrame(x.frame) };
  }
  if (x.kind === 'split' && (x.dir === 'row' || x.dir === 'col') && Array.isArray(x.children)) {
    const children = (x.children as { node: unknown; basis: unknown }[]).map((c) => ({ node: c && okNode(c.node, seen), basis: (typeof c?.basis === 'string' && BASIS.test(c.basis) ? c.basis : '1fr') as Basis })).filter((c): c is { node: Node; basis: Basis } => !!c.node);
    if (!children.length) return null;
    return { kind: 'split', id, dir: x.dir, children, frame: x.frame ? okFrame(x.frame) : undefined };
  }
  return null;
}
function okLayout(l: unknown): Layout | null {
  const x = l as Record<string, unknown>;
  if (!x || typeof x.id !== 'string') return null;
  const seen = new Set<string>();
  const d = (x.desktop ?? {}) as Record<string, unknown>;
  const root = okNode(d.root, seen);
  const pages = Array.isArray((x.phone as Record<string, unknown>)?.pages) ? ((x.phone as { pages: unknown[] }).pages.map((p) => okNode(p, seen)).filter(Boolean) as Node[]) : [];
  if (!root || !pages.length) return null;
  const floats = (Array.isArray(d.floats) ? d.floats : []).map((f: Record<string, unknown>) => { const w = okNode({ ...f, kind: 'widget' }, seen) as Node | null; return w && w.kind === 'widget' ? { id: w.id, type: w.type, props: w.props, frame: w.frame, x: num(f.x, 10), y: num(f.y, 10), w: Math.max(5, num(f.w, 20)), h: Math.max(5, num(f.h, 20)) } : null; }).filter(Boolean) as Float[];
  dedupeSingles([root], floats);
  dedupeSingles(pages);
  const c = (x.chrome ?? {}) as Record<string, unknown>;
  return { id: x.id, name: typeof x.name === 'string' ? x.name : 'Layout', note: typeof x.note === 'string' ? x.note : '', desktop: { root, floats }, phone: { pages }, chrome: { gap: num(c.gap, 0), inset: num(c.inset, 0), radius: num(c.radius, 6), border: num(c.border, 1), blur: num(c.blur, 6), column: num(c.column, 720) } };
}

function load(): { layouts: Layout[]; activeId: string } {
  const presets = presetLayouts();
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (v && Array.isArray(v.layouts)) {
      v.layouts = (v.layouts as unknown[]).map(okLayout).filter(Boolean);
      // keep saved edits, but bring in any new presets
      const fresh = v.ver !== PRESET_VERSION;
      const kept = (v.layouts as Layout[]).filter((l) => !fresh || !presets.some((p) => p.id === l.id));
      const ids = new Set(kept.map((l) => l.id));
      return { layouts: [...presets.filter((p) => !ids.has(p.id)), ...kept], activeId: typeof v.activeId === 'string' ? v.activeId : 'bare' };
    }
  } catch { /* fresh */ }
  return { layouts: presets, activeId: 'bare' };
}

const PRESET_IDS = new Set(presetLayouts().map((l) => l.id));
export const isPreset = (id: string) => PRESET_IDS.has(id);

class Shell {
  #undo: string[] = [];
  #redo: string[] = [];
  #lastCk = 0;
  canUndo = $state(false);
  canRedo = $state(false);
  #init = typeof localStorage !== 'undefined' ? load() : { layouts: presetLayouts(), activeId: 'bare' };
  layouts = $state<Layout[]>(this.#init.layouts);
  activeId = $state(this.#init.activeId);
  edit = $state(false);
  selected = $state<string | null>(null);
  page = $state(0);
  palette = $state(false);
  widgetSheet = $state(false);

  layout = $derived(this.layouts.find((l) => l.id === this.activeId) ?? this.layouts[0]);

  constructor() {
    persist(KEY, () => ({ ...$state.snapshot({ layouts: this.layouts, activeId: this.activeId }), ver: PRESET_VERSION }));
  }

  // ---- history: presets are never edited in place; the first edit forks a "· modified" copy ----
  checkpoint(force = false) {
    const now = Date.now();
    // coalesce rapid edits (slider drags, typing) into one undo step, but only within the same editable layout
    if (!force && now - this.#lastCk < 700 && this.#ckId === this.activeId && !isPreset(this.activeId)) {
      this.#lastCk = now;
      if (this.#redo.length) { this.#redo = []; this.canRedo = false; }
      return;
    }
    this.#lastCk = now;
    if (isPreset(this.activeId)) {
      const base = $state.snapshot(this.layout) as Layout;
      const fork: Layout = { ...structuredClone(base), id: `${base.id}-mod-${Date.now().toString(36)}`, name: `${base.name} · modified`, note: `Your edit of ${base.name}.` };
      this.layouts.push(fork);
      this.activeId = fork.id;
    }
    this.#undo.push(JSON.stringify({ id: this.activeId, l: $state.snapshot(this.layout) }));
    if (this.#undo.length > 30) this.#undo.shift();
    this.#redo = [];
    this.#ckId = this.activeId;
    this.canUndo = true; this.canRedo = false;
  }
  #ckId = '';
  #swap(from: string[], to: string[]) {
    const s = from.pop();
    if (!s) return;
    const { id, l } = JSON.parse(s) as { id: string; l: Layout };
    const i = this.layouts.findIndex((x) => x.id === id);
    if (i >= 0) to.push(JSON.stringify({ id, l: $state.snapshot(this.layouts[i]) }));
    if (i >= 0) this.layouts[i] = l; else this.layouts.push(l);
    this.activeId = id; this.selected = null; this.#lastCk = 0;
    this.canUndo = this.#undo.length > 0; this.canRedo = this.#redo.length > 0;
  }
  undo() { this.#swap(this.#undo, this.#redo); }
  redo() { this.#swap(this.#redo, this.#undo); }
  /** add a layout from an imported rice bundle (validated like saved data) */
  importLayout(raw: unknown): boolean {
    const l = okLayout(raw);
    if (!l) return false;
    l.id = `custom-${Date.now().toString(36)}`;
    this.layouts.push(l);
    this.use(l.id);
    return true;
  }
  rename(name: string) { const n = name.trim().slice(0, 40); if (!n || n === this.layout.name) return; this.checkpoint(true); this.layout.name = n; }

  use(id: string) {
    if (!this.layouts.some((l) => l.id === id)) return;
    this.activeId = id; this.selected = null; this.page = 0; this.#lastCk = 0;
  }
  resetLayout(id = this.activeId) {
    const p = presetLayouts().find((l) => l.id === id);
    const i = this.layouts.findIndex((l) => l.id === id);
    if (p && i >= 0) { this.checkpoint(true); this.layouts[i] = p; toast(`${p.name} reset`, { label: 'Undo', run: () => this.undo() }); }
    else if (this.activeId.includes('-mod-')) { const base = this.activeId.split('-mod-')[0]; this.use(base); toast('Back to the original layout'); }
  }
  /** reset needs a baseline: presets and preset edits have one, saved copies don't */
  get canReset() { return isPreset(this.activeId) || this.activeId.includes('-mod-'); }
  duplicate() {
    const c: Layout = { ...structuredClone($state.snapshot(this.layout)), id: `custom-${Date.now().toString(36)}`, name: `${this.layout.name} copy`, note: 'Your layout.' };
    // new ids so the copy has its own notes/tasks/timers (copied, not shared)
    const remap = (oldId: string) => { const nid = uid('w'); if (wdata.notes[oldId] != null) wdata.notes[nid] = wdata.notes[oldId]; if (wdata.tasks[oldId]) wdata.tasks[nid] = structuredClone($state.snapshot(wdata.tasks[oldId])); if (wdata.pomo[oldId]) wdata.pomo[nid] = { ...wdata.pomo[oldId] }; return nid; };
    const re = (n: Node) => { n.id = remap(n.id); if (n.kind === 'split') n.children.forEach((ch) => re(ch.node)); };
    re(c.desktop.root); c.phone.pages.forEach(re); c.desktop.floats.forEach((f) => (f.id = remap(f.id)));
    this.layouts.push(c); this.use(c.id); toast(`Saved as “${c.name}”`);
  }
  deleteLayout(id: string) {
    if (presetLayouts().some((p) => p.id === id)) return this.resetLayout(id);
    this.layouts = this.layouts.filter((l) => l.id !== id);
    if (this.activeId === id) this.use('bare');
  }

  // ---- lookup across tree, floats and phone pages -----------------------------
  #roots(phone: boolean): Node[] { return phone ? this.layout.phone.pages : [this.layout.desktop.root]; }
  find(id: string, phone: boolean) {
    for (const r of this.#roots(phone)) { const f = findNode(r, id); if (f) return { ...f, float: null as Float | null }; }
    const fl = this.layout.desktop.floats.find((f) => f.id === id);
    return fl ? { node: null, parent: null, index: -1, float: fl } : null;
  }
  has(type: WidgetType, phone: boolean) {
    let n = 0;
    for (const r of this.#roots(phone)) walk(r, (x) => { if (x.kind === 'widget' && x.type === type) n++; });
    if (!phone) n += this.layout.desktop.floats.filter((f) => f.type === type).length;
    return n > 0;
  }

  // ---- edits -------------------------------------------------------------------
  setType(id: string, type: WidgetType, phone: boolean) {
    this.checkpoint(true);
    const f = this.find(id, phone);
    const target = f?.float ?? (f?.node?.kind === 'widget' ? f.node : null);
    if (!target || target.type === type) return;
    if (registry[type].single && this.has(type, phone)) { toast(`${registry[type].name} is already on this layout`); return; }
    target.type = type; target.props = {}; target.frame = { style: registry[type].frame, title: registry[type].frame === 'tile' };
  }
  setProps(id: string, props: Record<string, unknown>, phone: boolean) {
    this.checkpoint();
    const f = this.find(id, phone);
    const target = f?.float ?? (f?.node?.kind === 'widget' ? f.node : null);
    if (target) target.props = { ...target.props, ...props };
  }
  setFrame(id: string, frame: Partial<Frame>, phone: boolean) {
    this.checkpoint();
    const f = this.find(id, phone);
    const target = f?.float ?? (f?.node?.kind === 'widget' ? f.node : null);
    if (target) target.frame = { ...target.frame, ...frame };
  }
  split(id: string, dir: 'row' | 'col', phone: boolean) {
    this.checkpoint(true);
    const f = this.find(id, phone);
    if (!f?.node) return;
    const fresh = W('spacer', { pick: true });
    if (f.parent && f.parent.dir === dir) { f.parent.children.splice(f.index + 1, 0, { node: fresh, basis: '1fr' }); this.selected = fresh.id; return; }
    const wrap: SplitNode = S(dir, [[f.node, '1fr'], [fresh, '1fr']]);
    this.#replace(f.node.id, wrap, phone);
    this.selected = fresh.id;
  }
  #replace(id: string, next: Node, phone: boolean) {
    const f = this.find(id, phone);
    if (!f?.node) return;
    if (f.parent) f.parent.children[f.index].node = next;
    else if (phone) { const i = this.layout.phone.pages.findIndex((p) => p.id === id); if (i >= 0) this.layout.phone.pages[i] = next; }
    else this.layout.desktop.root = next;
  }
  remove(id: string, phone: boolean) {
    if (!this.find(id, phone)) return;
    this.checkpoint(true);
    this.#detach(id, phone);
    toast('Widget removed', { label: 'Undo', run: () => this.undo() });
  }
  /** take a node out of the tree/floats without touching history */
  #detach(id: string, phone: boolean) {
    const f = this.find(id, phone);
    if (!f) return;
    if (f.float) { this.layout.desktop.floats = this.layout.desktop.floats.filter((x) => x.id !== id); this.selected = null; return; }
    if (!f.parent) { this.#replace(id, W('spacer', { pick: true }), phone); return; }
    f.parent.children.splice(f.index, 1);
    // never leave an empty split (it would drop the page/layout on reload); collapse single-child splits
    if (f.parent.children.length === 0) this.#replace(f.parent.id, W('spacer', { pick: true }), phone);
    else if (f.parent.children.length === 1) this.#replace(f.parent.id, f.parent.children[0].node, phone);
    this.selected = null;
  }
  move(id: string, delta: -1 | 1, phone: boolean) {
    this.checkpoint(true);
    const f = this.find(id, phone);
    if (!f?.parent) return;
    const j = f.index + delta;
    if (j < 0 || j >= f.parent.children.length) return;
    const c = f.parent.children;
    [c[f.index], c[j]] = [c[j], c[f.index]];
  }
  setBasis(id: string, basis: Basis, phone: boolean) {
    this.checkpoint(true);
    const f = this.find(id, phone);
    if (f?.parent) f.parent.children[f.index].basis = basis;
  }
  /** divider drag between children i and i+1 (sizes in px measured by the renderer) */
  resize(splitId: string, i: number, pa: number, pb: number, phone: boolean) {
    const f = this.find(splitId, phone);
    if (f?.node?.kind !== 'split') return;
    const a = f.node.children[i], b = f.node.children[i + 1];
    const fr = (x: Basis) => (x.endsWith('fr') ? parseFloat(x) : null);
    const fa = fr(a.basis), fb = fr(b.basis);
    if (fa !== null && fb !== null) { const tot = fa + fb; a.basis = `${+(tot * pa / (pa + pb)).toFixed(3)}fr`; b.basis = `${+(tot * pb / (pa + pb)).toFixed(3)}fr`; }
    else {
      if (a.basis.endsWith('px')) a.basis = `${Math.round(pa)}px`;
      if (b.basis.endsWith('px')) b.basis = `${Math.round(pb)}px`;
    }
  }
  float(id: string) {
    this.checkpoint(true);
    const f = this.find(id, false);
    if (!f?.node || f.node.kind !== 'widget') return;
    const n = f.node;
    const m = registry[n.type].float;
    this.#detach(id, false);
    toast('Widget floated', { label: 'Undo', run: () => this.undo() });
    this.layout.desktop.floats.push({ id: n.id, type: n.type, props: n.props, frame: { ...n.frame, style: n.frame.style === 'none' ? 'glass' : n.frame.style }, x: 50 - m.w / 2, y: 50 - m.h / 2, w: m.w, h: m.h });
    this.selected = n.id;
  }
  dock(id: string, side: 'left' | 'right' = 'right', checkpoint = true) {
    if (checkpoint) this.checkpoint(true);
    const fl = this.layout.desktop.floats.find((x) => x.id === id);
    if (!fl) return;
    this.layout.desktop.floats = this.layout.desktop.floats.filter((x) => x.id !== id);
    const node = { kind: 'widget' as const, id: fl.id, type: fl.type, props: fl.props, frame: fl.frame };
    const root = this.layout.desktop.root;
    // dock as a side column next to the main area
    this.layout.desktop.root = side === 'left' ? S('row', [[node, '300px'], [root, '1fr']]) : S('row', [[root, '1fr'], [node, '300px']]);
    if (checkpoint) this.selected = id; else this.#land(id);
    toast(`Docked ${side}`, { label: 'Undo', run: () => this.undo() });
  }
  /** brief highlight on the widget that just moved (instead of popping its toolbar) */
  landed = $state<string | null>(null);
  #landT = 0;
  #land(id: string) { this.selected = null; this.landed = id; clearTimeout(this.#landT); this.#landT = setTimeout(() => (this.landed = null), 900) as unknown as number; }
  /** drag-and-drop: put widget `srcId` beside `targetId` (edge zones) or swap the two (centre) */
  dropOn(srcId: string, targetId: string, zone: DropZone, phone: boolean) {
    if (srcId === targetId) return;
    const pre = this.find(srcId, phone);
    if (!pre || !this.find(targetId, phone) || (!pre.float && !pre.parent)) return; // a lone root widget has nowhere to come from
    // checkpoint first: it may fork a preset, and everything below must touch the fork, not the original
    this.checkpoint(true);
    const s = this.find(srcId, phone), t = this.find(targetId, phone);
    const sw = s?.float ?? (s?.node?.kind === 'widget' ? s.node : null);
    const tw = t?.node?.kind === 'widget' ? t.node : null;
    if (!s || !t || !sw || !tw) return;
    if (zone === 'center') {
      const a = { id: sw.id, type: sw.type, props: sw.props, frame: sw.frame };
      const b = { id: tw.id, type: tw.type, props: tw.props, frame: tw.frame };
      Object.assign(sw, b); Object.assign(tw, a);
      if (s.float && sw.frame.style === 'none') sw.frame = { ...sw.frame, style: 'glass' };
      // sizes travel with the widgets when both slots share an axis; never strand a filler in a content-sized slot
      if (s.parent && t.parent) {
        const bs = s.parent.children[s.index], bt = t.parent.children[t.index];
        if (s.parent.dir === t.parent.dir) [bs.basis, bt.basis] = [bt.basis, bs.basis];
        if (bs.basis === 'auto' && !AUTO_H.has(sw.type)) bs.basis = '1fr';
        if (bt.basis === 'auto' && !AUTO_H.has(tw.type)) bt.basis = '1fr';
      } else if (t.parent) { const bt = t.parent.children[t.index]; if (bt.basis === 'auto' && !AUTO_H.has(tw.type)) bt.basis = '1fr'; }
      this.#land(srcId);
      return;
    }
    const dir = zone === 'left' || zone === 'right' ? 'row' : 'col';
    const after = zone === 'right' || zone === 'bottom';
    const prev = s.parent ? { basis: s.parent.children[s.index].basis, dir: s.parent.dir } : null;
    const node: WidgetNode = s.float ? { kind: 'widget', id: sw.id, type: sw.type, props: sw.props, frame: sw.frame } : (s.node as WidgetNode);
    this.#detach(srcId, phone);
    const t2 = this.find(targetId, phone);
    if (!t2?.node) return;
    const fit = (n: WidgetNode): Basis => (dir === 'col' && AUTO_H.has(n.type) ? 'auto' : '1fr');
    // keep its size when it stays on the same axis; otherwise pick a sensible one
    const basis: Basis = prev && prev.dir === dir && (prev.basis !== 'auto' || AUTO_H.has(node.type)) ? prev.basis : fit(node);
    if (t2.parent && t2.parent.dir === dir) t2.parent.children.splice(t2.index + (after ? 1 : 0), 0, { node, basis });
    else {
      const tb = fit(tw);
      const wrap = S(dir, after ? [[t2.node, tb], [node, basis]] : [[node, basis], [t2.node, tb]]);
      this.#replace(targetId, wrap, phone);
      // the new pair inherits the target's slot; if that slot was content-sized (e.g. the status line)
      // but now holds a filler like the conversation, let it grow instead of collapsing to one line
      const w = this.find(wrap.id, phone);
      const slot = w?.parent?.children[w.index];
      if (slot && slot.basis === 'auto' && (!AUTO_H.has(node.type) || !AUTO_H.has(tw.type))) slot.basis = '1fr';
    }
    this.#land(srcId);
  }
  setFloatRect(id: string, r: Partial<Pick<Float, 'x' | 'y' | 'w' | 'h'>>) {
    const fl = this.layout.desktop.floats.find((x) => x.id === id);
    if (fl) Object.assign(fl, r);
  }
  raise(id: string) {
    const i = this.layout.desktop.floats.findIndex((x) => x.id === id);
    if (i < 0 || i === this.layout.desktop.floats.length - 1) return;
    const [fl] = this.layout.desktop.floats.splice(i, 1);
    this.layout.desktop.floats.push(fl);
  }
  add(type: WidgetType, phone: boolean) {
    const meta = registry[type];
    if (meta.single && this.has(type, phone)) { toast(`${meta.name} is already on this layout`); return; }
    this.checkpoint(true);
    const frame: Frame = { style: meta.frame, title: meta.frame === 'tile' };
    if (phone) {
      const pi = this.layout.phone.pages[this.page] ? this.page : 0;
      const page = this.layout.phone.pages[pi];
      const node = W(type, {}, frame);
      const basis: Basis = type === 'log' || type === 'notes' ? '1fr' : 'auto';
      if (page.kind === 'split' && page.dir === 'col') page.children.push({ node, basis });
      else this.layout.phone.pages[pi] = S('col', [[page, page.kind === 'widget' && page.type === 'log' ? '1fr' : 'auto'], [node, basis]]);
      this.selected = node.id;
    } else {
      const fl = F(type, 50 - meta.float.w / 2, 50 - meta.float.h / 2, meta.float.w, meta.float.h, {}, { ...frame, style: frame.style === 'none' ? 'glass' : frame.style });
      this.layout.desktop.floats.push(fl);
      this.selected = fl.id;
    }
    toast(`Added ${meta.name}`);
  }
  addPage() {
    this.checkpoint(true);
    this.layout.phone.pages.push(S('col', [[W('spacer', { pick: true }), '1fr']])); this.page = this.layout.phone.pages.length - 1; }
  removePage(i: number) { if (i === 0 || this.layout.phone.pages.length <= 1) return; this.checkpoint(true); this.layout.phone.pages.splice(i, 1); this.page = 0; }
  chrome(c: Partial<Layout['chrome']>) {
    this.checkpoint(); Object.assign(this.layout.chrome, c); }
}

export const shell = new Shell();
