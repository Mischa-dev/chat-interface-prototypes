<script lang="ts">
  import { tick } from './store.svelte';
  const d = $derived(new Date(tick.now));
  const y = $derived(d.getFullYear()), mo = $derived(d.getMonth());
  const first = $derived((new Date(y, mo, 1).getDay() + 6) % 7);
  const days = $derived(new Date(y, mo + 1, 0).getDate());
  const cells = $derived([...Array(first).fill(0), ...Array.from({ length: days }, (_, i) => i + 1)]);
</script>
<div class="cal">
  <b>{d.toLocaleDateString([], { month: 'long', year: 'numeric' }).toLowerCase()}</b>
  <div class="g">{#each ['m', 't', 'w', 't', 'f', 's', 's'] as w, i (i)}<span class="h">{w}</span>{/each}{#each cells as c, i (i)}<span class:today={c === d.getDate()} class:ev={c && c % 6 === 0}>{c || ''}</span>{/each}</div>
</div>
<style>
  .cal { height: 100%; padding: 12px; font-family: var(--mono); display: flex; flex-direction: column; gap: 8px; }
  b { font-size: 12px; font-weight: 500; }
  .g { display: grid; grid-template-columns: repeat(7, 1fr); gap: 2px; font-size: 11px; text-align: center; }
  .h { color: var(--fg-3); }
  span { padding: 3px 0; border-radius: 3px; color: var(--fg-2); position: relative; }
  .today { background: var(--accent); color: var(--accent-fg); font-weight: 600; }
  .ev::after { content: ''; position: absolute; left: 50%; bottom: 0; width: 3px; height: 3px; margin-left: -1.5px; border-radius: 50%; background: var(--acc2, var(--accent)); }
</style>
