<!-- Recursive tiling renderer. Dividers between resizable siblings appear in edit mode. -->
<script lang="ts">
  import NodeView from './NodeView.svelte';
  import WidgetHost from './WidgetHost.svelte';
  import { shell } from './shell.svelte';
  import type { Node, Basis } from './layout';
  import { registry } from './registry';

  let { node, phone = false }: { node: Node; phone?: boolean } = $props();
  const flex = (b: Basis) => (b === 'auto' ? '0 0 auto' : b.endsWith('px') ? `0 0 ${b}` : `${parseFloat(b)} 1 0`);
  let box = $state<HTMLDivElement>();

  function drag(e: PointerEvent, i: number) {
    if (node.kind !== 'split' || !box) return;
    e.preventDefault();
    shell.checkpoint(true);
    const kids = Array.from(box.children).filter((c) => (c as HTMLElement).dataset.cid) as HTMLElement[];
    const row = node.dir === 'row';
    const a0 = row ? kids[i].offsetWidth : kids[i].offsetHeight;
    const b0 = row ? kids[i + 1].offsetWidth : kids[i + 1].offsetHeight;
    const start = row ? e.clientX : e.clientY;
    const minOf = (n: Node) => (n.kind === 'widget' ? ((row ? registry[n.type]?.min?.w : registry[n.type]?.min?.h) ?? 120) : 160);
    const minA = minOf(node.children[i].node), minB = minOf(node.children[i + 1].node);
    const t = e.currentTarget as HTMLElement;
    const pid = e.pointerId;
    try { t.setPointerCapture(pid); } catch { /* synthetic */ }
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      const d = Math.max(-a0 + minA, Math.min(b0 - minB, (row ? ev.clientX : ev.clientY) - start));
      shell.resize(node.id, i, a0 + d, b0 - d, phone);
    };
    const up = (ev: PointerEvent) => { if (ev.pointerId !== pid) return; t.removeEventListener('pointermove', move); t.removeEventListener('pointerup', up); t.removeEventListener('pointercancel', up); t.removeEventListener('lostpointercapture', up); };
    t.addEventListener('pointermove', move);
    t.addEventListener('pointerup', up);
    t.addEventListener('pointercancel', up);
    t.addEventListener('lostpointercapture', up);
  }
  const resizable = (b: Basis) => b !== 'auto';
  /** arrow keys nudge a focused divider (Shift = bigger steps) */
  function nudge(e: KeyboardEvent, i: number) {
    if (node.kind !== 'split' || !box) return;
    const row = node.dir === 'row';
    const k = e.key;
    const sign = (row ? k === 'ArrowRight' : k === 'ArrowDown') ? 1 : (row ? k === 'ArrowLeft' : k === 'ArrowUp') ? -1 : 0;
    if (!sign) return;
    e.preventDefault();
    const kids = Array.from(box.children).filter((c) => (c as HTMLElement).dataset.cid) as HTMLElement[];
    const a = row ? kids[i].offsetWidth : kids[i].offsetHeight, b = row ? kids[i + 1].offsetWidth : kids[i + 1].offsetHeight;
    const d = sign * (e.shiftKey ? 64 : 16);
    if (a + d < 80 || b - d < 80) return;
    shell.checkpoint();
    shell.resize(node.id, i, a + d, b - d, phone);
  }
</script>

{#if node.kind === 'widget'}
  <WidgetHost {node} {phone} />
{:else}
  <div bind:this={box} class="split" data-dir={node.dir} class:sframe={!!node.frame && node.frame.style !== 'none'} data-style={node.frame?.style} class:focus={node.frame?.focus} style:--fo={node.frame?.opacity ?? 1}>
    {#each node.children as c, i (c.node.id)}
      <div class="cell" data-cid={c.node.id} style:flex={flex(c.basis)}><NodeView node={c.node} {phone} /></div>
      {#if shell.edit && !phone && i < node.children.length - 1 && resizable(c.basis) && resizable(node.children[i + 1].basis)}
        <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (a focusable separator is the ARIA splitter pattern) -->
        <div class="div" role="separator" aria-orientation={node.dir === 'row' ? 'vertical' : 'horizontal'} aria-label="Resize (arrow keys)" tabindex="0" onpointerdown={(e) => drag(e, i)} onkeydown={(e) => nudge(e, i)}><i></i></div>
      {/if}
    {/each}
  </div>
{/if}

<style>
  .split { display: flex; height: 100%; width: 100%; min-height: 0; min-width: 0; gap: var(--gap); }
  .split[data-dir='col'] { flex-direction: column; }
  .cell { min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  .cell > :global(*) { flex: 1; }
  .div { position: relative; flex: 0 0 0; z-index: 20; margin: 0 calc(var(--gap) / -2); }
  .split[data-dir='row'] > .div { width: 0; cursor: col-resize; }
  .split[data-dir='col'] > .div { height: 0; cursor: row-resize; }
  .div::before { content: ''; position: absolute; inset: -6px; }
  .div i { position: absolute; background: var(--accent); opacity: 0.35; border-radius: 3px; transition: opacity var(--t1); }
  .split[data-dir='row'] > .div i { left: -1.5px; top: 30%; bottom: 30%; width: 3px; }
  .split[data-dir='col'] > .div i { top: -1.5px; left: 30%; right: 30%; height: 3px; }
  .div:hover i, .div:focus-visible i { opacity: 1; }
  .div:focus-visible { outline: none; }
</style>
