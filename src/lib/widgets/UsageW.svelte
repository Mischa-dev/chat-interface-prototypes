<script lang="ts">
  import { metrics } from './metrics.svelte';
  import { chat } from '../core/chat.svelte';
  let { w = 220, h = 120 }: { w?: number; h?: number } = $props();
  const pts = $derived(metrics.perMsg.length ? metrics.perMsg : [0]);
  const max = $derived(Math.max(1, ...pts));
  const W = $derived(Math.max(80, w - 24)), H = $derived(Math.max(24, h - 64));
  const path = $derived(pts.map((v, i) => `${i ? 'L' : 'M'}${(i / Math.max(1, pts.length - 1)) * W},${H - (v / max) * H}`).join(' '));
</script>
<div class="us">
  <div class="hd"><b>{metrics.tokens.toLocaleString()}</b><span>tokens · {chat.active.messages.length} msgs</span></div>
  <svg width={W} height={H} viewBox="0 0 {W} {H}" aria-hidden="true"><path d="{path} L{W},{H} L0,{H} Z" class="fill" /><path d={path} class="ln" /></svg>
</div>
<style>
  .us { height: 100%; display: flex; flex-direction: column; gap: 8px; padding: 12px; }
  .hd { display: flex; align-items: baseline; gap: 8px; font-family: var(--mono); }
  b { font-size: 20px; font-weight: 400; } span { font-size: 11px; color: var(--fg-3); }
  .ln { fill: none; stroke: var(--accent); stroke-width: 1.5; vector-effect: non-scaling-stroke; }
  .fill { fill: color-mix(in srgb, var(--accent) 14%, transparent); }
</style>
