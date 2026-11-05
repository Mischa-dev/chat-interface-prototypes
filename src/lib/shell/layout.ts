/* Layout model: a tiling tree + floating widgets (desktop), stacked pages (phone).
 * See ARCH-v2.md. Pure data, so layouts can be saved, shared and switched live. */
import { uid } from '../core/util';

export type WidgetType =
  | 'log' | 'composer' | 'status' | 'threads' | 'inspector' | 'agents' | 'clock' | 'fetch' | 'notes' | 'keys' | 'scene'
  | 'artifact' | 'queue' | 'weather' | 'agenda' | 'tasks' | 'pomodoro' | 'usage' | 'music' | 'quote' | 'image' | 'launcher' | 'calendar' | 'spacer';
export type FrameStyle = 'none' | 'scrim' | 'tile' | 'panel' | 'glass';
export interface Frame { style: FrameStyle; opacity?: number; pad?: number; title?: boolean; focus?: boolean }
export type Basis = 'auto' | `${number}fr` | `${number}px`;
export interface WidgetNode { kind: 'widget'; id: string; type: WidgetType; props: Record<string, unknown>; frame: Frame }
export interface SplitNode { kind: 'split'; id: string; dir: 'row' | 'col'; children: { node: Node; basis: Basis }[]; align?: 'stretch' | 'center'; frame?: Frame }
export type Node = WidgetNode | SplitNode;
export interface Float extends Omit<WidgetNode, 'kind'> { x: number; y: number; w: number; h: number }
export interface Chrome { gap: number; inset: number; radius: number; border: number; blur: number; column: number }
export interface Layout {
  id: string;
  name: string;
  note: string;
  desktop: { root: Node; floats: Float[] };
  phone: { pages: Node[] };
  chrome: Chrome;
}

export const W = (type: WidgetType, props: Record<string, unknown> = {}, frame: Frame = { style: 'none' }): WidgetNode => ({ kind: 'widget', id: uid('w'), type, props, frame });
export const S = (dir: 'row' | 'col', children: [Node, Basis][], frame?: Frame): SplitNode => ({ kind: 'split', id: uid('s'), dir, children: children.map(([node, basis]) => ({ node, basis })), frame });
export const F = (type: WidgetType, x: number, y: number, w: number, h: number, props: Record<string, unknown> = {}, frame: Frame = { style: 'glass' }): Float => ({ id: uid('f'), type, props, frame, x, y, w, h });

const phoneDefault = (): Layout['phone'] => ({
  pages: [
    S('col', [[W('status', { items: ['menu', 'crumb'] }), 'auto'], [W('log'), '1fr'], [W('composer', { variant: 'line', model: true }), 'auto']]),
    S('col', [[W('clock', {}, { style: 'none' }), 'auto'], [W('inspector', {}, { style: 'tile' }), 'auto'], [W('agents', {}, { style: 'tile' }), 'auto'], [W('notes', {}, { style: 'tile' }), '1fr']])
  ]
});

/** presets get deterministic ids so saved widget data (notes, tasks…) survives preset refreshes */
function stamp(l: Layout): Layout {
  let n = 0;
  const fix = (x: Node) => { x.id = `${l.id}-${n++}`; if (x.kind === 'split') x.children.forEach((c) => fix(c.node)); };
  fix(l.desktop.root);
  l.desktop.floats.forEach((f) => (f.id = `${l.id}-f${n++}`));
  l.phone.pages.forEach((p) => fix(p));
  return l;
}

export function presetLayouts(): Layout[] {
  return ([
    {
      id: 'bare', name: 'Bare', note: 'Text over the scene. A status line, the log, a command line.',
      desktop: {
        root: S('col', [
          [W('status', { items: ['menu', 'crumb', 'spacer', 'ctx', 'model'] }), 'auto'],
          [W('log', { column: true }), '1fr'],
          [W('composer', { variant: 'line', column: true, hints: true }), 'auto']
        ]),
        floats: []
      },
      phone: phoneDefault(),
      chrome: { gap: 0, inset: 0, radius: 6, border: 1, blur: 6, column: 720 }
    },
    {
      id: 'tiled', name: 'Tiled', note: 'Tiling-WM panes with gaps over the wallpaper.',
      desktop: {
        root: S('col', [
          [W('status', { items: ['workspaces', 'crumb', 'spacer', 'model', 'ctx', 'rate', 'clock'] }, { style: 'tile' }), 'auto'],
          [S('row', [
            [W('threads', {}, { style: 'tile', title: true }), '260px'],
            [S('col', [[W('log', {}, { style: 'none' }), '1fr'], [W('composer', { variant: 'line', hints: true }, { style: 'none', pad: 12 }), 'auto']], { style: 'tile', focus: true }), '1fr'],
            [S('col', [[W('inspector', {}, { style: 'tile', title: true }), 'auto'], [W('agents', {}, { style: 'tile', title: true }), 'auto'], [W('notes', {}, { style: 'tile', title: true }), '1fr']]), '280px']
          ]), '1fr']
        ]),
        floats: []
      },
      phone: phoneDefault(),
      chrome: { gap: 8, inset: 8, radius: 6, border: 1, blur: 6, column: 760 }
    },
    {
      id: 'panel', name: 'Panel', note: 'One sharp instrument panel with readouts.',
      desktop: {
        root: S('row', [[W('spacer'), '1fr'], [S('col', [
          [W('status', { items: ['readouts'] }), 'auto'],
          [W('log', { column: true }), '1fr'],
          [W('composer', { variant: 'box', column: true }), 'auto'],
          [W('keys'), 'auto']
        ], { style: 'panel' }), '980px'], [W('spacer'), '1fr']]),
        floats: []
      },
      phone: phoneDefault(),
      chrome: { gap: 0, inset: 18, radius: 0, border: 1, blur: 4, column: 720 }
    },
    {
      id: 'dashboard', name: 'Dashboard', note: 'Chat in the middle, widgets floating around it.',
      desktop: {
        root: S('col', [
          [W('status', { items: ['menu', 'crumb', 'spacer', 'model', 'clock'] }), 'auto'],
          [W('log', { column: true }), '1fr'],
          [W('composer', { variant: 'line', column: true, hints: true }), 'auto']
        ]),
        floats: [
          F('clock', 2, 9, 17, 16, { big: true }, { style: 'none' }),
          F('fetch', 2, 30, 18, 28, {}, { style: 'glass' }),
          F('agents', 80.5, 9, 17.5, 30, {}, { style: 'glass' }),
          F('notes', 80.5, 44, 17.5, 32, {}, { style: 'glass' })
        ]
      },
      phone: phoneDefault(),
      chrome: { gap: 0, inset: 0, radius: 10, border: 1, blur: 10, column: 680 }
    },
    {
      id: 'focus', name: 'Focus', note: 'Nothing but the conversation.',
      desktop: { root: S('col', [[W('log', { column: true }), '1fr'], [W('composer', { variant: 'line', column: true }), 'auto']]), floats: [] },
      phone: { pages: [S('col', [[W('log'), '1fr'], [W('composer', { variant: 'line' }), 'auto']])] },
      chrome: { gap: 0, inset: 0, radius: 6, border: 1, blur: 6, column: 680 }
    }
  ] as Layout[]).map(stamp);
}

/* ---- tree helpers (all immutable-friendly: they mutate the given $state proxies in place) ---- */
export function findNode(root: Node, id: string, parent: SplitNode | null = null): { node: Node; parent: SplitNode | null; index: number } | null {
  if (root.id === id) return { node: root, parent, index: parent ? parent.children.findIndex((c) => c.node.id === id) : -1 };
  if (root.kind === 'split') for (const c of root.children) { const r = findNode(c.node, id, root); if (r) return r; }
  return null;
}
export function walk(root: Node, fn: (n: Node) => void) { fn(root); if (root.kind === 'split') root.children.forEach((c) => walk(c.node, fn)); }
export function countType(root: Node, type: WidgetType) { let n = 0; walk(root, (x) => { if (x.kind === 'widget' && x.type === type) n++; }); return n; }
