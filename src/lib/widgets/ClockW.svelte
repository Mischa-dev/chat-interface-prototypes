<script lang="ts">
  import { tick } from './store.svelte';
  let { props, w = 200 }: { props: Record<string, unknown>; w?: number } = $props();
  const d = $derived(new Date(tick.now));
  const hh = $derived(props.h24 === false ? ((d.getHours() + 11) % 12) + 1 : d.getHours());
  const time = $derived(`${String(hh).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}${props.seconds ? ':' + String(d.getSeconds()).padStart(2, '0') : ''}`);
  const size = $derived(props.big === false ? 28 : Math.max(28, Math.min(120, w / (props.seconds ? 4.6 : 3.2))));
</script>
<div class="ck"><b style:font-size="{size}px">{time}</b><span>{d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }).toLowerCase()}</span></div>
<style>
  .ck { height: 100%; display: flex; flex-direction: column; justify-content: center; padding: 6px 12px; }
  b { font-family: var(--mono); font-weight: 300; letter-spacing: -0.04em; line-height: 1; color: var(--fg); font-variant-numeric: tabular-nums; }
  span { margin-top: 8px; font: 12px var(--mono); color: var(--fg-3); }
</style>
