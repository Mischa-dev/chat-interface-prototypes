<script lang="ts">
  import { wdata, tick } from './store.svelte';
  import { toast } from '../core/toast.svelte';
  let { props, id }: { props: Record<string, unknown>; id: string } = $props();
  const total = $derived(Number(props.mins ?? 25) * 60);
  const st = $derived(wdata.pomo[id] ?? { endAt: null, left: total, round: 1 });
  const left = $derived(st.endAt ? Math.max(0, Math.ceil((st.endAt - tick.now) / 1000)) : st.left);
  $effect(() => { if (st.endAt && left === 0) { wdata.pomo[id] = { endAt: null, left: total, round: st.round + 1 }; toast('Pomodoro done — take five'); } });
  function toggle() { wdata.pomo[id] = st.endAt ? { ...st, endAt: null, left } : { ...st, endAt: Date.now() + left * 1000 }; }
  function reset() { wdata.pomo[id] = { endAt: null, left: total, round: st.round }; }
  const frac = $derived(left / total);
</script>
<div class="pm">
  <svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="17" class="tr" /><circle cx="20" cy="20" r="17" class="pg" pathLength="1" style:stroke-dashoffset={1 - frac} /></svg>
  <div class="c"><b>{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</b><small>round {st.round}</small></div>
  <div class="btns"><button type="button" class="w-btn" class:on={!!st.endAt} onclick={toggle}>{st.endAt ? 'pause' : 'start'}</button><button type="button" class="w-btn" onclick={reset}>reset</button></div>
</div>
<style>
  .pm { height: 100%; display: grid; grid-template-columns: auto 1fr; grid-template-rows: 1fr auto; gap: 8px 12px; align-items: center; padding: 12px; }
  svg { width: 56px; height: 56px; transform: rotate(-90deg); grid-row: 1; }
  .tr { fill: none; stroke: var(--hl-2); stroke-width: 3; }
  .pg { fill: none; stroke: var(--accent); stroke-width: 3; stroke-dasharray: 1; stroke-linecap: round; transition: stroke-dashoffset 1s linear; }
  .c { display: flex; flex-direction: column; }
  b { font: 300 26px var(--mono); letter-spacing: -0.03em; font-variant-numeric: tabular-nums; }
  small { font: 11px var(--mono); color: var(--fg-3); }
  .btns { grid-column: 1 / -1; display: flex; gap: 6px; } .btns .w-btn { flex: 1; }
</style>
