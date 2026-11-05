/* Live artifact state, kept outside the view so closing/reopening (or switching
 * threads) never resets a running timer or a ticked checklist. */
import { persist } from './persist.svelte';
export interface TimerState { total: number; endAt: number | null; remaining: number }
export interface Item { t: string; d: boolean }

const KEY = 'nook.artifacts.v1';
type Store = { timers: Record<string, TimerState>; lists: Record<string, Item[]> };
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
function load(): Store {
  const out: Store = { timers: {}, lists: {} };
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    for (const [k, x] of Object.entries(v?.timers ?? {})) {
      const t = x as TimerState;
      if (t && num(t.total) && num(t.remaining) && (t.endAt === null || num(t.endAt))) out.timers[k] = { total: t.total, remaining: Math.max(0, Math.min(t.total, t.remaining)), endAt: t.endAt };
    }
    for (const [k, x] of Object.entries(v?.lists ?? {})) {
      if (Array.isArray(x) && x.every((i) => i && typeof i.t === 'string' && typeof i.d === 'boolean')) out.lists[k] = x as Item[];
    }
  } catch { /* fresh */ }
  return out;
}
export const art = $state<Store>(typeof localStorage !== 'undefined' ? load() : { timers: {}, lists: {} });
persist(KEY, () => $state.snapshot(art));

export function timerFor(id: string): TimerState {
  if (!art.timers[id]) art.timers[id] = { total: 25 * 60, endAt: null, remaining: 25 * 60 };
  return art.timers[id];
}
export function listFor(id: string): Item[] {
  if (!art.lists[id]) art.lists[id] = [
    { t: 'Write the one-sentence pitch', d: false },
    { t: 'Record a 20-second demo', d: false },
    { t: 'Ship the theming PR', d: true },
    { t: 'Post the rice gallery', d: false }
  ];
  return art.lists[id];
}
/** seconds left, derived from a deadline so it keeps counting while the view is closed */
export const secondsLeft = (s: TimerState, now: number) => (s.endAt ? Math.max(0, Math.ceil((s.endAt - now) / 1000)) : s.remaining);
export function toggleTimer(s: TimerState, now = Date.now()) {
  if (s.endAt) { s.remaining = secondsLeft(s, now); s.endAt = null; }
  else if (s.remaining > 0) s.endAt = now + s.remaining * 1000;
}
export function resetTimer(s: TimerState) { s.endAt = null; s.remaining = s.total; }
