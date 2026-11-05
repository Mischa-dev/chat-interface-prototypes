<!-- Hosts the active layout: tiling tree + floats on desktop, pager on phone, plus edit dock. -->
<script lang="ts">
  import NodeView from './NodeView.svelte';
  import FloatLayer from './FloatLayer.svelte';
  import PhonePager from './PhonePager.svelte';
  import EditDock from './EditDock.svelte';
  import DropOverlay from './DropOverlay.svelte';
  import ComposerW from '../widgets/ComposerW.svelte';
  import { shell } from './shell.svelte';
  import { ui } from '../ui/ui.svelte';
  const c = $derived(shell.layout.chrome);
  const noComposer = $derived(!shell.has('composer', ui.mobile));
  // protect the reading column: never let it run under floating widgets
  let sw = $state(1440);
  const bw = $derived.by(() => {
    // floated conversation/command widgets measure themselves; only side widgets push the column in
    const fl = shell.layout.desktop.floats.filter((f) => f.type !== 'log' && f.type !== 'composer');
    if (ui.mobile || !fl.length) return c.column;
    const side = Math.max(0, ...fl.map((f) => (f.x + f.w / 2 < 50 ? f.x + f.w : 100 - f.x)));
    return Math.max(360, Math.min(c.column, sw - 2 * ((side / 100) * sw + 24)));
  });
</script>

<div class="shell" class:edit={shell.edit} style:--gap="{c.gap}px" style:--inset="{ui.mobile ? 0 : c.inset}px" style:--tile-r="{c.radius}px" style:--tile-b="{c.border}px" style:--tile-blur="{c.blur}px" style:--bw="{bw}px" bind:clientWidth={sw}>
  {#if ui.mobile}
    <PhonePager />
  {:else}
    <div class="tree"><NodeView node={shell.layout.desktop.root} /></div>
    <FloatLayer />
  {/if}
  {#if noComposer && !shell.edit}<div class="fallback"><ComposerW props={{ variant: 'line', column: true }} phone={ui.mobile} /></div>{/if}
  {#if shell.edit}<EditDock /><DropOverlay />{/if}
</div>

<style>
  .shell { position: absolute; inset: 0; }
  .tree { position: absolute; inset: var(--inset); display: flex; animation: lay calc(260ms * var(--m, 1)) var(--ease-out); }
  .tree > :global(*) { flex: 1; }
  @keyframes lay { from { opacity: 0; transform: scale(0.992); } }
  .fallback { position: absolute; left: 0; right: 0; bottom: 0; z-index: 15; }
  .edit .tree { inset: calc(var(--inset) + 6px) calc(var(--inset) + 6px) calc(var(--inset) + 80px); }
  .edit :global(.pager) { top: calc(52px + env(safe-area-inset-top, 0px)); }
  .edit :global(.page) { padding-bottom: 132px; }
  .edit :global(.fl) { bottom: calc(var(--inset) + 80px); }
  .edit :global(.sframe) { overflow: visible; }
</style>
