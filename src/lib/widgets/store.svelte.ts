/* Persisted per-widget data (notes, tasks, pomodoro…), keyed by widget instance id. */
import { persist } from '../core/persist.svelte';
const KEY = 'nook.widgets.v1';
type Data = { notes: Record<string, string>; tasks: Record<string, { id: string; t: string; d: boolean }[]>; pomo: Record<string, { endAt: number | null; left: number; round: number }> };
function load(): Data {
  const d: Data = { notes: {}, tasks: {}, pomo: {} };
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v.notes ?? {})) if (typeof x === 'string') d.notes[k] = x.slice(0, 20000);
      for (const [k, x] of Object.entries(v.tasks ?? {})) if (Array.isArray(x)) d.tasks[k] = x.filter((t) => t && typeof t.t === 'string' && typeof t.d === 'boolean' && typeof t.id === 'string');
      for (const [k, x] of Object.entries(v.pomo ?? {})) { const p = x as Data['pomo'][string]; if (p && typeof p.left === 'number') d.pomo[k] = { endAt: typeof p.endAt === 'number' ? p.endAt : null, left: p.left, round: typeof p.round === 'number' ? p.round : 1 }; }
    }
  } catch { /* fresh */ }
  return d;
}
export const wdata = $state<Data>(typeof localStorage !== 'undefined' ? load() : { notes: {}, tasks: {}, pomo: {} });
persist(KEY, () => $state.snapshot(wdata));

/** a shared 1s clock for clocks/timers (one interval for every widget) */
export const tick = $state({ now: Date.now() });
if (typeof window !== 'undefined') setInterval(() => (tick.now = Date.now()), 1000);
