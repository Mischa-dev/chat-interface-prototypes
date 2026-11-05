<!-- Phone: each page is a simple vertical stack; swipe sideways (or tap the dots) between pages. -->
<script lang="ts">
  import NodeView from './NodeView.svelte';
  import { shell } from './shell.svelte';
  import Icon from '../ui/Icon.svelte';
  let track = $state<HTMLDivElement>();
  const pages = $derived(shell.layout.phone.pages);
  function onscroll() { if (track) shell.page = Math.round(track.scrollLeft / track.clientWidth); }
  function go(i: number) { track?.scrollTo({ left: i * (track?.clientWidth ?? 0), behavior: 'smooth' }); }
  $effect(() => { const i = shell.page; if (track && Math.round(track.scrollLeft / track.clientWidth) !== i) go(i); });
</script>

<div class="pager" bind:this={track} {onscroll} class:one={pages.length < 2}>
  {#each pages as p, i (p.id)}
    <section class="page" aria-label="Page {i + 1}">
      {#if i > 0 && !shell.edit}
        <header class="strip">
          <button type="button" class="back" onclick={() => go(0)}><Icon name="left" size={16} />chat</button>
          <span class="ttl">{i === 1 ? 'workspace' : `page ${i + 1}`}</span>
          <span class="pd">{#each pages as q, j (q.id)}<button type="button" aria-label="Page {j + 1}" aria-current={j === i} onclick={() => go(j)}></button>{/each}</span>
        </header>
      {/if}
      <NodeView node={p} phone />
      {#if shell.edit}
        <div class="padd">
          <button type="button" onclick={() => { shell.page = i; shell.selected = null; shell.widgetSheet = true; }}><Icon name="plus" size={14} />widget</button>
          {#if i > 0}<button type="button" onclick={() => shell.removePage(i)}><Icon name="trash" size={14} />page</button>{/if}
          {#if i === pages.length - 1}<button type="button" onclick={() => shell.addPage()}><Icon name="plus" size={14} />page</button>{/if}
        </div>
      {/if}
    </section>
  {/each}
</div>

<style>
  .pager { position: absolute; inset: 0; display: flex; overflow-x: auto; overflow-y: hidden; scroll-snap-type: x mandatory; scrollbar-width: none; overscroll-behavior-x: contain; }
  .pager::-webkit-scrollbar { display: none; }
  .pager.one { overflow-x: hidden; }
  .page { position: relative; flex: 0 0 100%; min-width: 0; width: 100%; height: 100%; scroll-snap-align: start; scroll-snap-stop: always; display: flex; flex-direction: column; padding: 0 var(--inset-p, 0); }
  .page > :global(.split) { flex: 1; }
  .page:not(:first-child) { padding: 0 10px 14px; overflow-y: auto; }
  .strip { position: sticky; top: 0; z-index: 5; display: flex; align-items: center; gap: 8px; height: calc(52px + env(safe-area-inset-top, 0px)); padding: env(safe-area-inset-top, 0px) 0 0; margin: 0 -10px 8px; padding-left: 4px; padding-right: 14px; font: 500 12.5px var(--mono); color: var(--fg-2); background: linear-gradient(rgb(var(--veil) / 0.85), rgb(var(--veil) / 0.5) 80%, transparent); }
  .back { display: inline-flex; align-items: center; gap: 4px; height: 44px; padding: 0 10px; border-radius: 8px; color: var(--fg); }
  .ttl { flex: 1; text-align: center; color: var(--fg-3); }
  .pd { display: inline-flex; gap: 4px; } .pd button { position: relative; width: 6px; height: 6px; border-radius: 3px; background: var(--fg-3); opacity: 0.6; } .pd button::after { content: ''; position: absolute; inset: -14px -6px; } .pd button[aria-current='true'] { width: 14px; opacity: 1; background: var(--fg); }
  .page:not(:first-child) > :global(.split) { gap: 10px; height: auto; min-height: 100%; }
  .padd { display: flex; gap: 6px; justify-content: center; padding: 8px; }
  .padd button { display: inline-flex; align-items: center; gap: 6px; height: 36px; padding: 0 12px; border-radius: 8px; border: 1px dashed var(--line-2); font: 12px var(--mono); color: var(--fg-2); }
</style>
