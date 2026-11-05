/* Transient UI state (what's open). Kept apart from the rice (persisted) and chat (data). */
import type { Msg } from '../core/types';

export type Panel = null | 'attach' | 'model' | 'send';

class UI {
  mobile = $state(false);
  sidebar = $state(false);
  customize = $state(false);
  customizeTab = $state<'look' | 'scene' | 'chat' | 'controls'>('look');
  scenes = $state(false);
  panel = $state<Panel>(null);
  /** anchor element for the open popover */
  anchor = $state<HTMLElement | null>(null);
  profile = $state<string | null>(null); // agent id or 'group'
  call = $state<{ agentId: string; from: { x: number; y: number } } | null>(null);
  menu = $state<{ msg: Msg; x: number; y: number; rect: DOMRect } | null>(null);
  artifact = $state<string | null>(null); // message id
  voice = $state<null | 'listening' | 'ptt'>(null);
  editing = $state<string | null>(null);
  sendMenu = $state(false);
  composerFocused = $state(false);
  /** drawer drag progress 0..1 (mobile), null when not dragging */
  drawerDrag = $state<number | null>(null);
  /** count of open mobile sheets (the stage recedes behind them) */
  sheets = $state(0);

  open(p: Panel, anchor: HTMLElement | null) {
    if (this.panel === p) { this.panel = null; return; }
    this.panel = p; this.anchor = anchor;
  }
  close() { this.panel = null; }
}
export const ui = new UI();

/** Tiny event bus so shortcuts can poke components (e.g. focus composer). */
type Ev = 'focus-composer' | 'open-attach' | 'open-model' | 'voice' | 'edit';
const subs = new Map<Ev, Set<() => void>>();
export const bus = {
  on(e: Ev, fn: () => void) { if (!subs.has(e)) subs.set(e, new Set()); subs.get(e)!.add(fn); return () => subs.get(e)!.delete(fn); },
  emit(e: Ev) { subs.get(e)?.forEach((f) => f()); }
};
