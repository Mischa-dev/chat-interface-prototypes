<script lang="ts">
  import { rice } from '../core/rice.svelte';
  import { chat } from '../core/chat.svelte';
  import { agents } from '../core/agents.svelte';
  import { shell } from '../shell/shell.svelte';
  import { snapshot } from '../scenes/snapshot';
  import { tick } from './store.svelte';
  let { w = 300 }: { w?: number } = $props();
  const start = Date.now();
  const up = $derived(Math.max(0, Math.floor((tick.now - start) / 60000)));
  const th = $derived(rice.themeObj);
  const msgs = $derived(chat.threads.reduce((n, t) => n + t.messages.length, 0));
  const img = $derived(snapshot(rice.r.scene, 3, 48, 48));
</script>
<div class="fx" class:compact={w < 300}>
  <img src={img} alt="" />
  <div class="lines">
    <b><span class="w-acc">you</span>@<span class="w-acc">nook</span></b>
    <span class="rule">─────────────</span>
    <span><i>model</i> {chat.model.short.toLowerCase()}</span>
    <span><i>theme</i> {th.name.toLowerCase()}</span>
    <span><i>scene</i> {rice.scene.name.toLowerCase()}</span>
    <span><i>layout</i> {shell.layout.name.toLowerCase()}</span>
    <span><i>agents</i> {agents.length}</span>
    <span><i>msgs</i> {msgs}</span>
    <span><i>uptime</i> {up}m</span>
    <span class="sw">{#each [th.accent, th.accent2, th.ok, th.warn, th.danger, th.fg, th.muted] as c, i (i)}<em style:background={c}></em>{/each}</span>
  </div>
</div>
<style>
  .fx { height: 100%; display: flex; gap: 14px; padding: 12px; font: 12px/1.6 var(--mono); overflow: hidden; }
  img { width: 72px; height: 72px; image-rendering: pixelated; border-radius: 4px; flex: none; }
  .compact { gap: 10px; } .compact img { width: 48px; height: 48px; } .compact i { width: 46px; }
  .lines { display: flex; flex-direction: column; min-width: 0; }
  .lines span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--fg); }
  i { font-style: normal; color: var(--acc2, var(--accent)); display: inline-block; width: 52px; }
  .rule { color: var(--fg-3) !important; }
  .sw { display: flex; gap: 3px; margin-top: 6px; } .sw em { width: 14px; height: 10px; }
</style>
