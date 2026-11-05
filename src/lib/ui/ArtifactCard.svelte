<script lang="ts">
  import Icon from './Icon.svelte';
  import { ui } from './ui.svelte';
  import type { Msg } from '../core/types';
  let { m }: { m: Msg } = $props();
  const a = $derived(m.artifact!);
  const building = $derived(a.progress < 1);
  const kindLabel = $derived({ palette: 'Palette', timer: 'Timer', checklist: 'Checklist' }[a.kind]);
  const sw = ['#1b1736', '#46295f', '#a4475f', '#f2955c', '#f8c27a', '#86b07a'];
</script>

<button type="button" class="art" class:building disabled={building} onclick={() => (ui.artifact = m.id)} aria-label={building ? `Building ${a.title}` : `Open ${a.title}`}>
  <span class="prev" aria-hidden="true">
    {#if a.kind === 'palette'}
      <span class="pal">{#each sw as c, i (c)}<i style:background={c} style:--i={i}></i>{/each}</span>
    {:else if a.kind === 'timer'}
      <svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" class="tr" /><circle cx="20" cy="20" r="16" class="pg" pathLength="1" /></svg><b>25:00</b>
    {:else}
      <span class="cl"><i class="d"></i><i></i><i></i></span>
    {/if}
    {#if building}<span class="shimmer"></span>{/if}
  </span>
  <span class="t"><small>{kindLabel} · artifact</small><b>{a.title}</b><em>{building ? `Building… ${Math.round(a.progress * 100)}%` : 'Open'}{#if !building}<Icon name="right" size={13} />{/if}</em></span>
  <span class="pline" style:transform="scaleX({a.progress})"></span>
</button>

<style>
  .art { position: relative; overflow: hidden; display: flex; align-items: center; gap: 14px; width: min(360px, 100%); margin-top: 12px; padding: 8px 16px 8px 8px; border-radius: calc(var(--r) * 0.7 + 4px); text-align: left; font-family: var(--font-ui); background: var(--surf); border: 1px solid var(--surf-line); backdrop-filter: var(--fx); -webkit-backdrop-filter: var(--fx); transition: transform var(--t2) var(--ease-out), border-color var(--t2); animation: artin calc(420ms * var(--m, 1)) var(--spring-bouncy); }
  @keyframes artin { from { transform: translateY(6px); opacity: 0; } }
  .art:not(.building):hover { border-color: var(--line-2); transform: translateY(-1px); }
  .art:not(.building):active { transform: scale(0.985); }
  .prev { position: relative; flex: none; width: 92px; height: 64px; border-radius: calc(var(--r) * 0.5 + 2px); background: rgb(0 0 0 / 0.25); display: grid; place-items: center; overflow: hidden; }
  :global(.app[data-mode='light']) .prev { background: rgb(0 0 0 / 0.06); }
  .pal { display: flex; width: 76px; height: 40px; border-radius: 6px; overflow: hidden; }
  .pal i { flex: 1; animation: sw calc(500ms * var(--m, 1)) var(--ease-out) both; animation-delay: calc(var(--i) * 50ms); }
  @keyframes sw { from { transform: scaleY(0.2); } }
  .prev svg { position: absolute; width: 52px; height: 52px; transform: rotate(-90deg); }
  .tr { fill: none; stroke: var(--hl-2); stroke-width: 3; }
  .pg { fill: none; stroke: var(--fg); stroke-width: 3; stroke-dasharray: 1; stroke-dashoffset: 0.25; stroke-linecap: round; }
  .prev b { font: 600 11px var(--mono); }
  .cl { display: flex; flex-direction: column; gap: 6px; width: 62px; }
  .cl i { height: 7px; border-radius: 4px; background: var(--hl-2); position: relative; padding-left: 12px; }
  .cl i::before { content: ''; position: absolute; left: -12px; top: -1px; width: 9px; height: 9px; border-radius: 3px; border: 1.5px solid var(--fg-3); }
  .cl i { margin-left: 12px; width: calc(100% - 12px); }
  .cl i.d::before { background: var(--fg); border-color: var(--fg); }
  .shimmer { position: absolute; inset: 0; background: linear-gradient(100deg, transparent 30%, rgb(255 255 255 / 0.12) 50%, transparent 70%); background-size: 200% 100%; animation: sh 1.2s linear infinite; }
  @keyframes sh { from { background-position: 150% 0; } to { background-position: -50% 0; } }
  .t { flex: 1; display: flex; flex-direction: column; line-height: 1.3; min-width: 0; }
  .t small { font-size: 11.5px; color: var(--fg-3); }
  .t b { font-weight: 600; font-size: 14.5px; }
  .t em { display: inline-flex; align-items: center; gap: 2px; font-style: normal; font-size: 12.5px; color: var(--fg-2); font-variant-numeric: tabular-nums; }
  .pline { position: absolute; left: 0; right: 0; bottom: 0; height: 2px; background: var(--fg-2); transform-origin: left; transition: transform 120ms linear, opacity var(--t3); }
  .art:not(.building) .pline { opacity: 0; }
</style>
