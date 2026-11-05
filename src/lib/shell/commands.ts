/* One command registry for the ⌘K palette, /slash commands and the Launcher widget. */
import { chat } from '../core/chat.svelte';
import { rice } from '../core/rice.svelte';
import { scenes } from '../scenes/scenes';
import { themes } from './themes';
import { shell } from './shell.svelte';
import { registry, widgetTypes } from './registry';
import { ui, bus } from '../ui/ui.svelte';
import { toast } from '../core/toast.svelte';
import type { WidgetType } from './layout';
import type { Effort } from '../core/types';

export interface Command { id: string; title: string; group: string; hint?: string; slash?: string; arg?: () => { v: string; l: string }[]; run: (arg?: string) => void }

const isPhone = () => ui.mobile;
const cycle = <T,>(list: T[], cur: T, d = 1) => list[(list.indexOf(cur) + d + list.length) % list.length];

export const commands: Command[] = [
  { id: 'new', title: 'New chat', group: 'Chat', slash: 'new', run: () => chat.newChat() },
  { id: 'compact', title: 'Compact context', group: 'Chat', slash: 'compact', run: () => void chat.compact() },
  { id: 'stop', title: 'Stop reply', group: 'Chat', slash: 'stop', run: () => chat.stop() },
  { id: 'clear', title: 'Clear this chat', group: 'Chat', slash: 'clear', run: () => chat.clear() },
  { id: 'model', title: 'Switch model…', group: 'Model', slash: 'model', arg: () => chat.models.map((m) => ({ v: m.id, l: m.name })), run: (a) => { if (a) chat.setModel(a); else ui.open('model', document.querySelector<HTMLElement>('[data-model-anchor]')); } },
  { id: 'effort', title: 'Set thinking effort…', group: 'Model', slash: 'effort', arg: () => chat.model.caps.effort.map((e) => ({ v: e, l: e })), run: (a) => { if (a && chat.model.caps.effort.includes(a as Effort)) chat.effort = a as Effort; else chat.cycleEffort(); } },
  { id: 'fast', title: 'Toggle fast mode', group: 'Model', slash: 'fast', run: () => chat.toggleFast() },
  { id: 'theme', title: 'Theme…', group: 'Look', slash: 'theme', arg: () => themes.map((t) => ({ v: t.id, l: t.name })), run: (a) => { if (a) rice.setTheme(a); } },
  { id: 'theme-next', title: 'Next theme', group: 'Look', run: () => rice.setTheme(cycle(themes.map((t) => t.id), rice.r.theme)) },
  { id: 'scene', title: 'Scene…', group: 'Look', slash: 'scene', arg: () => scenes.map((s) => ({ v: s.id, l: s.name })), run: (a) => { if (a) rice.set('scene', a); else ui.scenes = true; } },
  { id: 'scene-next', title: 'Next scene', group: 'Look', run: () => rice.set('scene', cycle(scenes.map((s) => s.id), rice.r.scene)) },
  { id: 'veil', title: 'Scene veil…', group: 'Look', slash: 'veil', arg: () => ['0', '25', '50', '75', '90'].map((v) => ({ v, l: `${v}%` })), run: (a) => rice.set('dim', Math.min(0.94, Math.max(0, Number(a ?? 40) / 100))) },
  { id: 'layout', title: 'Layout…', group: 'Layout', slash: 'layout', arg: () => shell.layouts.map((l) => ({ v: l.id, l: l.name })), run: (a) => { if (a) shell.use(a); } },
  { id: 'layout-next', title: 'Next layout', group: 'Layout', run: () => shell.use(cycle(shell.layouts.map((l) => l.id), shell.activeId)) },
  { id: 'edit', title: 'Edit layout', group: 'Layout', slash: 'edit', hint: 'arrange widgets', run: () => { shell.edit = !shell.edit; shell.selected = null; } },
  { id: 'widget', title: 'Add widget…', group: 'Layout', slash: 'widget', arg: () => widgetTypes.map((t) => ({ v: t, l: registry[t].name })), run: (a) => { if (a && a in registry) shell.add(a as WidgetType, isPhone()); } },
  { id: 'duplicate', title: 'Save layout as copy', group: 'Layout', run: () => shell.duplicate() },
  { id: 'reset-layout', title: 'Reset this layout', group: 'Layout', run: () => shell.resetLayout() },
  { id: 'customize', title: 'Open settings', group: 'App', slash: 'settings', run: () => (ui.customize = !ui.customize) },
  { id: 'threads', title: 'Toggle threads', group: 'App', run: () => (ui.sidebar = !ui.sidebar) },
  { id: 'voice', title: 'Voice input', group: 'App', slash: 'voice', run: () => bus.emit('voice') }
];

export function run(id: string, arg?: string) { commands.find((c) => c.id === id)?.run(arg); }

/** `/theme gruvbox` → true if handled */
export function runSlash(text: string): boolean {
  const m = text.trim().match(/^\/(\w+)(?:\s+(.+))?$/);
  if (!m) return false;
  const c = commands.find((x) => x.slash === m[1]);
  if (!c) return false;
  let arg = m[2]?.trim();
  if (arg && c.arg) {
    const opts = c.arg();
    const hit = opts.find((o) => o.v.toLowerCase() === arg!.toLowerCase()) ?? opts.find((o) => o.l.toLowerCase().includes(arg!.toLowerCase()));
    if (!hit) { toast(`No ${c.slash} called “${arg}”`); return true; }
    arg = hit.v;
  }
  c.run(arg);
  return true;
}
