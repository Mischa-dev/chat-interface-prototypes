<!-- Floating widgets, positioned in % of the stage. Drag / resize with edge snapping + guides in edit mode. -->
<script lang="ts">
  import { onDestroy } from 'svelte';
  import WidgetHost from './WidgetHost.svelte';
  import { shell } from './shell.svelte';
  import { registry } from './registry';
  let layer = $state<HTMLDivElement>();
  let guides = $state<{ x: number[]; y: number[] }>({ x: [], y: [] });
  /** dragging a float against the left/right stage edge docks it there (window-snap style) */
  let dockSide = $state<'left' | 'right' | null>(null);
  let cleanup: (() => void) | null = null;
  onDestroy(() => cleanup?.());

  function start(e: PointerEvent, id: string, mode: 'move' | 'size') {
    if (!shell.edit || !layer || cleanup) return;
    const t = e.target as HTMLElement;
    if (mode === 'move' && !t.closest('[data-drag-handle]')) return;
    if (t.closest('.eb')) return;
    shell.checkpoint(true);
    const f = shell.layout.desktop.floats.find((x) => x.id === id);
    if (!f) return;
    e.preventDefault();
    shell.selected = id; shell.raise(id);
    const r = layer.getBoundingClientRect();
    const min = registry[f.type]?.min ?? { w: 120, h: 60 };
    const minW = Math.max(6, (min.w / r.width) * 100), minH = Math.max(4, (min.h / r.height) * 100);
    const tolX = (8 / r.width) * 100, tolY = (8 / r.height) * 100;
    const others = shell.layout.desktop.floats.filter((x) => x.id !== id);
    const xs = [0, 50, 100, ...others.flatMap((o) => [o.x, o.x + o.w])];
    const ys = [0, 50, 100, ...others.flatMap((o) => [o.y, o.y + o.h])];
    const near = (v: number, list: number[], tol: number) => list.find((l) => Math.abs(l - v) <= tol);
    const pid = e.pointerId, sx = e.clientX, sy = e.clientY, o = { x: f.x, y: f.y, w: f.w, h: f.h };
    const mv = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      const dx = ((ev.clientX - sx) / r.width) * 100, dy = ((ev.clientY - sy) / r.height) * 100;
      const gx: number[] = [], gy: number[] = [];
      if (mode === 'move') {
        let x = Math.max(0, Math.min(100 - o.w, o.x + dx)), y = Math.max(0, Math.min(100 - o.h, o.y + dy));
        // snap either edge (or the centre) to stage edges/centre and to other floats' edges
        const sxL = near(x, xs, tolX), sxR = near(x + o.w, xs, tolX), sxC = near(x + o.w / 2, [50], tolX);
        if (sxL != null) { x = sxL; gx.push(sxL); } else if (sxR != null) { x = sxR - o.w; gx.push(sxR); } else if (sxC != null) { x = 50 - o.w / 2; gx.push(50); }
        const syT = near(y, ys, tolY), syB = near(y + o.h, ys, tolY);
        if (syT != null) { y = syT; gy.push(syT); } else if (syB != null) { y = syB - o.h; gy.push(syB); }
        shell.setFloatRect(id, { x: +x.toFixed(2), y: +y.toFixed(2) });
        dockSide = ev.clientX < r.left + 28 ? 'left' : ev.clientX > r.right - 28 ? 'right' : null;
      } else {
        let w = Math.max(minW, Math.min(100 - o.x, o.w + dx)), h = Math.max(minH, Math.min(100 - o.y, o.h + dy));
        const sr = near(o.x + w, xs, tolX), sb = near(o.y + h, ys, tolY);
        if (sr != null && sr - o.x >= minW) { w = sr - o.x; gx.push(sr); }
        if (sb != null && sb - o.y >= minH) { h = sb - o.y; gy.push(sb); }
        shell.setFloatRect(id, { w: +w.toFixed(2), h: +h.toFixed(2) });
      }
      guides = { x: gx, y: gy };
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      const side = ev.type === 'pointerup' ? dockSide : null;
      cleanup?.();
      if (side) shell.dock(id, side, false);
    };
    addEventListener('pointermove', mv);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
    cleanup = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); guides = { x: [], y: [] }; dockSide = null; cleanup = null; };
  }
</script>

<div class="fl" bind:this={layer}>
  {#each shell.layout.desktop.floats as f (f.id)}
    <div class="fw" style:left="{f.x}%" style:top="{f.y}%" style:width="{f.w}%" style:height="{f.h}%" onpointerdowncapture={(e) => start(e, f.id, 'move')} role="group" aria-label={f.type}>
      <WidgetHost node={f} floating />
      {#if shell.edit}<span class="rs" onpointerdown={(e) => start(e, f.id, 'size')} role="presentation"></span>{/if}
    </div>
  {/each}
  {#each guides.x as g, i (i)}<i class="gx" style:left="{g}%"></i>{/each}
  {#if dockSide}<div class="dk" data-side={dockSide}><span>dock {dockSide}</span></div>{/if}
  {#each guides.y as g, i (i)}<i class="gy" style:top="{g}%"></i>{/each}
</div>

<style>
  .fl { position: absolute; inset: var(--inset); pointer-events: none; z-index: 12; }
  .fw { position: absolute; pointer-events: auto; animation: fin calc(220ms * var(--m, 1)) var(--ease-out); }
  @keyframes fin { from { opacity: 0; transform: scale(0.97); } }
  .rs { position: absolute; right: -4px; bottom: -4px; width: 16px; height: 16px; z-index: 40; cursor: nwse-resize; border-right: 2px solid var(--accent); border-bottom: 2px solid var(--accent); border-radius: 0 0 4px 0; }
  .gx, .gy { position: absolute; z-index: 45; background: var(--accent); opacity: 0.7; pointer-events: none; }
  .dk { position: absolute; top: 0; bottom: 0; width: min(300px, 30%); z-index: 44; display: grid; place-items: center; border: 2px solid var(--accent); border-radius: var(--tile-r, 6px); background: color-mix(in srgb, var(--accent) 16%, transparent); pointer-events: none; font: 500 11.5px var(--mono); animation: fin 140ms var(--ease-out); }
  .dk[data-side='left'] { left: 0; } .dk[data-side='right'] { right: 0; }
  .dk span { padding: 4px 9px; border-radius: 6px; background: rgb(var(--veil) / 0.92); color: var(--fg); border: 1px solid var(--line-2); }
  .gx { top: 0; bottom: 0; width: 1px; } .gy { left: 0; right: 0; height: 1px; }
</style>
