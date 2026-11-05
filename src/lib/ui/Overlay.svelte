<!--
  One component, two forms: an anchored popover on desktop and a draggable
  floating sheet on mobile. Springs come from core/motion so both feel related.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { onMount } from 'svelte';
  import { springs, motionScale, fade } from '../core/motion';
  import { ui } from './ui.svelte';
  import { trap } from './trap';

  let {
    anchor = null,
    onClose,
    label,
    place = 'top-start',
    width = 340,
    sheet = 'auto',
    tall = false,
    children
  }: {
    anchor?: HTMLElement | null;
    onClose: () => void;
    label: string;
    place?: 'top-start' | 'top-end' | 'bottom-start' | 'bottom-end' | 'right' | 'center';
    width?: number;
    sheet?: 'auto' | 'always' | 'never';
    tall?: boolean;
    children: Snippet;
  } = $props();

  const asSheet = $derived(sheet === 'always' || (sheet === 'auto' && ui.mobile));
  let node = $state<HTMLElement>();
  let pos = $state('');
  let origin = $state('50% 100%');
  let drag = $state(0);
  let dragging = $state(false);

  function place_() {
    if (asSheet || !anchor) { pos = ''; return; }
    const r = anchor.getBoundingClientRect();
    const W = innerWidth, H = innerHeight, m = 10;
    const w = Math.min(width, W - 24);
    let s = `width:${w}px;`;
    if (place === 'center') { s += `left:${(W - w) / 2}px;top:12vh;`; origin = '50% 0%'; }
    else if (place === 'right') { s += `left:${Math.min(r.right + m, W - w - 12)}px;top:${Math.max(12, r.top)}px;`; origin = '0% 0%'; }
    else {
      // flip to whichever side of the anchor has room (e.g. a model chip in the top bar)
      const above = r.top - 24, below = H - r.bottom - 24;
      const top = place.startsWith('top') ? !(above < Math.min(360, H * 0.45) && below > above) : (below < Math.min(360, H * 0.45) && above > below);
      const start = place.endsWith('start');
      const x = start ? Math.max(12, Math.min(r.left, W - w - 12)) : Math.max(12, Math.min(r.right - w, W - w - 12));
      s += `left:${x}px;`;
      s += top ? `bottom:${H - r.top + m}px;max-height:${Math.min(560, r.top - 24)}px;` : `top:${r.bottom + m}px;max-height:${Math.min(560, H - r.bottom - 24)}px;`;
      origin = `${r.left + r.width / 2 - x}px ${top ? '100%' : '0%'}`;
    }
    pos = s;
  }

  onMount(() => {
    place_();
    ui.sheets += asSheet ? 1 : 0;
    const counted = asSheet;
    const on = () => place_();
    addEventListener('resize', on);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); } };
    addEventListener('keydown', key, true);
    const down = (e: PointerEvent) => {
      if (asSheet) return;
      const t = e.target as Node;
      if (node && !node.contains(t) && !(anchor && anchor.contains(t))) onClose();
    };
    const id = setTimeout(() => addEventListener('pointerdown', down, true));
    queueMicrotask(() => {
      if (matchMedia('(pointer: coarse)').matches) { node?.focus({ preventScroll: true }); return; }
      const f = node?.querySelector<HTMLElement>('[data-autofocus]') ?? node?.querySelector<HTMLElement>('input,button,[tabindex]:not([tabindex="-1"])');
      f?.focus({ preventScroll: true });
    });
    return () => {
      if (counted) ui.sheets -= 1;
      removeEventListener('resize', on); removeEventListener('keydown', key, true); removeEventListener('pointerdown', down, true); clearTimeout(id);
    };
  });

  // ---- sheet drag ------------------------------------------------------------
  let sy = 0, lastY = 0, lastT = 0, vel = 0, pid = -1, scroller: HTMLElement | null = null;
  function pdown(e: PointerEvent) {
    if (!asSheet || e.button !== 0) return;
    const t = e.target as HTMLElement;
    if (t.closest('input,textarea,[data-nodrag]')) return;
    scroller = t.closest('[data-scroll]');
    if (scroller && scroller.scrollTop > 0) return;
    pid = e.pointerId; sy = lastY = e.clientY; lastT = e.timeStamp; vel = 0;
  }
  function pmove(e: PointerEvent) {
    if (e.pointerId !== pid) return;
    const dy = e.clientY - sy;
    if (!dragging) {
      if (Math.abs(dy) < 6) return;
      if (dy < 0 && scroller) { pid = -1; return; }
      dragging = true;
      try { node?.setPointerCapture(pid); } catch { /* synthetic */ }
    }
    vel = (e.clientY - lastY) / Math.max(1, e.timeStamp - lastT);
    lastY = e.clientY; lastT = e.timeStamp;
    drag = dy > 0 ? dy : -Math.pow(-dy, 0.7); // rubber-band upwards
  }
  function pup(e: PointerEvent) {
    if (e.pointerId !== pid) return;
    pid = -1;
    if (!dragging) return;
    dragging = false;
    const h = node?.offsetHeight ?? 400;
    if (drag > Math.min(140, h * 0.3) || vel > 0.55) { onClose(); return; }
    drag = 0;
  }

  function pcancel(e: PointerEvent) {
    if (e.pointerId !== pid) return;
    pid = -1; dragging = false; drag = 0;
  }

  // in: spring up from below; out: continue from wherever the finger left it
  function sheetIn(_: Element) {
    const ease = (t: number) => 1 - Math.pow(1 - t, 3.2);
    return { duration: Math.round(280 * motionScale.v), css: (t: number) => `transform:translateY(calc(${(1 - ease(t)).toFixed(4)} * (100% + 24px)))` };
  }
  function sheetOut(_: Element) {
    const from = drag;
    return { duration: Math.round(200 * motionScale.v), easing: (t: number) => t * t, css: (t: number) => `transform:translateY(calc(${from * t}px + ${1 - t} * (100% + 24px)))` };
  }
  function popIn(_: Element) {
    const e = (t: number) => 1 - Math.pow(1 - t, 3);
    return { duration: Math.round(160 * motionScale.v), css: (t: number) => `opacity:${t};transform:scale(${0.98 + 0.02 * e(t)}) translateY(${(1 - e(t)) * (place.startsWith('top') ? 4 : -4)}px)` };
  }
  function popOut(_: Element) {
    return { duration: Math.round(100 * motionScale.v), css: (t: number) => `opacity:${t};transform:scale(${0.98 + 0.02 * t})` };
  }
</script>

{#if asSheet}
  <div class="scrim" transition:fade|global={{ ms: 180 }} onclick={onClose} role="presentation" style:opacity={drag > 0 ? Math.max(0, 1 - drag / 400) : null}></div>
  <div
    bind:this={node}
    use:trap
    class="sheet surface-2"
    class:tall
    class:dragging
    role="dialog"
    aria-modal="true"
    aria-label={label}
    tabindex="-1"
    style:transform={drag ? `translateY(${drag}px)` : null}
    style:--spring={springs.sheet.css}
    in:sheetIn|global
    out:sheetOut|global
    onpointerdown={pdown}
    onpointermove={pmove}
    onpointerup={pup}
    onpointercancel={pcancel}
  >
    <div class="grab" aria-hidden="true"><i></i></div>
    {@render children()}
  </div>
{:else}
  <div bind:this={node} use:trap class="pop surface-2" role="dialog" aria-label={label} tabindex="-1" style={pos} style:transform-origin={origin} in:popIn|global out:popOut|global>
    {@render children()}
  </div>
{/if}

<style>
  .scrim { position: fixed; inset: 0; z-index: 80; background: rgb(0 0 0 / 0.32); }
  .sheet {
    position: fixed; z-index: 81; left: 8px; right: 8px; bottom: calc(8px + var(--kb, 0px));
    max-height: min(78vh, calc(var(--vv-h, 100vh) - 60px)); display: flex; flex-direction: column;
    border-radius: var(--sheet-r); overflow: hidden; touch-action: none;
    padding-bottom: env(safe-area-inset-bottom, 0px);
    transition: transform 320ms cubic-bezier(.2, .8, .2, 1);
  }
  .sheet.tall { max-height: calc(var(--vv-h, 100vh) - 24px); height: calc(var(--vv-h, 100vh) - 48px); }
  .sheet.dragging { transition: none; }
  .sheet:focus, .pop:focus { outline: none; }
  .grab { display: grid; place-items: center; height: 22px; flex: none; cursor: grab; }
  .grab i { width: 38px; height: 5px; border-radius: 99px; background: var(--line-2); }
  .pop { position: fixed; z-index: 81; border-radius: var(--ov-r); box-shadow: var(--ov-shadow) !important; overflow: hidden; display: flex; flex-direction: column; max-height: min(560px, calc(100dvh - 96px)); }
</style>
