<!--
  Send never greys out. Tap = default mode (steer while busy). Hold (or right-click)
  opens a menu you can slide onto and release, iOS-style.
-->
<script lang="ts">
  import Icon from './Icon.svelte';
  import { chat } from '../core/chat.svelte';
  import { rice } from '../core/rice.svelte';
  import { springs, motionScale } from '../core/motion';
  import { haptic } from '../core/util';
  import { portal } from './portal';
  import { ui } from './ui.svelte';
  import type { Effort, SendMode, Speed } from '../core/types';

  let { onsend, empty }: { onsend: (mode: SendMode, o?: { effort?: Effort; speed?: Speed }) => void; empty: boolean } = $props();

  type Opt = { id: string; icon: string; label: string; sub: string; run: () => void };
  const opts = $derived.by<Opt[]>(() => {
    if (chat.compacting) return [
      { id: 'queue', icon: 'queue', label: 'Queue', sub: 'Sends when compaction finishes', run: () => onsend('queue') }
    ];
    if (chat.busy) {
      const o: Opt[] = [];
      if (chat.canSteer) o.push({ id: 'steer', icon: 'steer', label: 'Steer', sub: 'Fold into the current reply', run: () => onsend('steer') });
      o.push({ id: 'queue', icon: 'queue', label: 'Queue', sub: 'Send after this reply', run: () => onsend('queue') });
      o.push({ id: 'interrupt', icon: 'stop', label: 'Stop & send', sub: 'Cancel the reply, send now', run: () => onsend('interrupt') });
      return o;
    }
    const o: Opt[] = [{ id: 'send', icon: 'send', label: 'Send', sub: `${chat.model.short} · ${chat.effort}`, run: () => onsend('steer') }];
    if (chat.model.caps.effort.includes('max')) o.push({ id: 'deep', icon: 'thought', label: 'Think harder', sub: 'Max effort, this message only', run: () => onsend('steer', { effort: 'max' }) });
    if (chat.model.caps.fast) o.push({ id: 'fast', icon: 'bolt', label: 'Send fast', sub: 'Fast mode, this message only', run: () => onsend('steer', { speed: 'fast' }) });
    return o;
  });

  const icon = $derived(chat.compacting ? 'queue' : chat.busy ? (chat.canSteer && rice.r.sendDefault === 'steer' ? 'steer' : 'queue') : 'send');
  const title = $derived(chat.compacting ? 'Queue (compacting)' : chat.busy ? (icon === 'steer' ? 'Steer' : 'Queue') : 'Send');

  let open = $state(false);
  $effect(() => { ui.sendMenu = open; });
  let rect = $state({ right: 0, bottom: 0, w: 34, h: 34, radius: '50%' });
  function measure() {
    const r = btn.getBoundingClientRect();
    rect = { right: innerWidth - r.right, bottom: innerHeight - r.top + 14, w: r.width, h: r.height, radius: getComputedStyle(btn).borderRadius };
  }
  $effect(() => { if (open) measure(); });
  let hot = $state<string | null>(null);
  let holding = $state(false);
  let btn: HTMLButtonElement;
  let timer = 0, pid = -1, slid = false, shake = $state(false);
  const HOLD = 360;

  function down(e: PointerEvent) {
    if (e.button !== 0) return;
    pid = e.pointerId; slid = false; holding = true;
    try { btn.setPointerCapture(pid); } catch { /* synthetic */ }
    timer = window.setTimeout(() => {
      holding = false;
      if (rice.r.gestures.holdSend === 'queue') { pid = -1; haptic(12); fire(() => onsend('queue')); return; }
      open = true; hot = null; haptic(14);
    }, HOLD);
  }
  function move(e: PointerEvent) {
    if (!open || e.pointerId !== pid) return;
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-opt]');
    const id = el?.dataset.opt ?? null;
    if (id !== hot) { hot = id; if (id) haptic(6); slid = true; }
  }
  function up(e: PointerEvent) {
    if (e.pointerId !== pid) return;
    pid = -1;
    clearTimeout(timer);
    if (holding) { holding = false; fire(() => onsend(rice.r.sendDefault === 'queue' && chat.busy ? 'queue' : 'steer')); return; }
    if (open && hot && slid) { const o = opts.find((x) => x.id === hot); open = false; if (o) fire(o.run); }
  }
  function cancel() { clearTimeout(timer); holding = false; pid = -1; }
  function fire(fn: () => void) {
    if (empty) { shake = true; setTimeout(() => (shake = false), 380); return; }
    fn();
  }
  function ctx(e: MouseEvent) { e.preventDefault(); open = true; hot = null; }
  // keyboard / assistive activation arrives as a click with detail 0; pointer path is handled above
  function click(e: MouseEvent) { if (e.detail === 0) fire(() => onsend(rice.r.sendDefault === 'queue' && chat.busy ? 'queue' : 'steer')); }
  function key(e: KeyboardEvent) {
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10') || e.key === 'ArrowUp') { e.preventDefault(); open = true; queueMicrotask(() => document.querySelector<HTMLElement>('.sendmenu [data-opt]')?.focus()); }
  }
  function choose(o: Opt) { open = false; fire(o.run); }
  function menuKey(e: KeyboardEvent) {
    const items = Array.from(document.querySelectorAll<HTMLElement>('.sendmenu [data-opt]'));
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') { e.stopPropagation(); open = false; btn.focus(); }
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
  }

  function fadeIn(_: Element) { return { duration: 220 * motionScale.v, css: (t: number) => `opacity:${t}` }; }
  function itemIn(_: Element, { i, n }: { i: number; n: number }) {
    const k = n - 1 - i;
    return { delay: 0, duration: 1, easing: (t: number) => 1 - Math.pow(1 - t, 3), css: (t: number) => `opacity:${t};transform:translateY(${(1 - t) * 6}px)` };
  }
  function menuIn(_: Element) {
    const c = springs.bouncy;
    return { duration: 200 * motionScale.v, easing: (t: number) => 1 - Math.pow(1 - t, 3), css: (t: number) => `opacity:${t};transform:translateY(${(1 - t) * 6}px) scale(${0.98 + 0.02 * t})` };
  }
  function menuOut(_: Element) { return { duration: 140 * motionScale.v, css: (t: number) => `opacity:${t};transform:scale(${0.97 + 0.03 * t})` }; }
</script>

<svelte:window onkeydowncapture={(e) => { if (open && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); open = false; btn.focus(); } }} onpointerdown={(e) => { if (open && !(e.target as HTMLElement).closest('.sendmenu, .send')) open = false; }} onresize={() => (open = false)} />

<div class="wrap">
  <button
    bind:this={btn}
    class="send"
    class:holding
    class:shake
    data-icon={icon}
    type="button"
    aria-label={title}
    aria-haspopup="menu"
    aria-expanded={open}
    title="{title} · hold for options"
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={cancel}
    oncontextmenu={ctx}
    onkeydown={key}
    onclick={click}
  >
    <svg class="ring" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18.5" pathLength="1" /></svg>
    {#key icon}<span class="glyph"><Icon name={icon} size={18} stroke={2.2} /></span>{/key}
  </button>

  {#if open}
    <div use:portal class="sendlayer">
      <div class="sscrim" role="presentation" onclick={() => (open = false)} in:fadeIn out:fadeIn></div>
      <div class="sendmenu" role="menu" aria-label="Send options" tabindex="-1" onkeydown={menuKey} style="right:{rect.right}px;bottom:{rect.bottom}px" in:menuIn out:menuOut>
        {#each opts as o, i (o.id)}
          <button role="menuitem" type="button" data-opt={o.id} class:hot={hot === o.id} in:itemIn={{ i, n: opts.length }} onclick={() => choose(o)} onpointerenter={() => (hot = o.id)}>
            <span class="tx"><b>{o.label}</b><small>{o.sub}</small></span>
            <Icon name={o.icon} size={17} />
          </button>
        {/each}
      </div>
      <div class="ghost" style="right:{rect.right}px;bottom:{rect.bottom - 14 - rect.h}px;width:{rect.w}px;height:{rect.h}px;border-radius:{rect.radius}" aria-hidden="true"><Icon name={icon} size={18} stroke={2.2} /></div>
    </div>
  {/if}
</div>

<style>
  .wrap { position: relative; flex: none; display: grid; place-items: center; }
  .send {
    position: relative; display: grid; place-items: center;
    width: 32px; height: 32px; border-radius: var(--r-send, 50%);
    background: var(--send-bg, var(--accent)); color: var(--send-fg, var(--accent-fg));
    box-shadow: 0 1px 2px rgb(0 0 0 / 0.2);
    transition: transform var(--t2) var(--ease-out), box-shadow var(--t2), border-radius var(--t2);
    touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
  }
  @media (pointer: coarse) { .send { width: 36px; height: 36px; } .send::after { content: ''; position: absolute; inset: -4px; } }
  .send:hover { transform: scale(1.02); }
  .send:active, .send.holding { transform: scale(0.95); transition-duration: 60ms; }
  .glyph { display: grid; animation: glyph-in calc(110ms * var(--m, 1)) var(--ease-out); }
  @keyframes glyph-in { from { opacity: 0; transform: translateY(2px); } }
  .ring { position: absolute; inset: -4px; width: calc(100% + 8px); height: calc(100% + 8px); transform: rotate(-90deg); pointer-events: none; }
  .ring circle { fill: none; stroke: var(--fg); stroke-width: 2; stroke-dasharray: 1; stroke-dashoffset: 1; opacity: 0; stroke-linecap: round; }
  .holding .ring circle { opacity: 0.9; stroke-dashoffset: 0; transition: stroke-dashoffset 360ms linear, opacity 80ms; }
  .shake { animation: shake 360ms var(--ease-out); }
  @keyframes shake { 20% { transform: translateX(-4px); } 40% { transform: translateX(4px); } 60% { transform: translateX(-3px); } 80% { transform: translateX(2px); } }

  .sendlayer { position: fixed; inset: 0; z-index: 85; pointer-events: none; font-family: var(--font-ui); }
  .sendlayer > * { pointer-events: auto; }
  .sscrim { position: absolute; inset: 0; background: rgb(0 0 0 / 0.18); backdrop-filter: blur(3px); -webkit-backdrop-filter: blur(3px); }
  .ghost { position: absolute; display: grid; place-items: center; background: var(--send-bg, var(--accent)); color: var(--send-fg, var(--accent-fg)); transform: scale(0.92); pointer-events: none; }
  .sendmenu { position: absolute; width: 248px; padding: 5px; border-radius: var(--ov-r); background: var(--surf-2); border: 1px solid var(--surf-line); box-shadow: var(--shadow-pop); backdrop-filter: blur(28px) saturate(1.5); -webkit-backdrop-filter: blur(28px) saturate(1.5); transform-origin: 100% 100%; outline: none; }
  .sendmenu button { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; min-height: 50px; padding: 6px 12px; border-radius: calc(var(--r) * 0.5 + 4px); text-align: left; color: var(--fg); transition: background var(--t1); }
  .sendmenu button :global(svg) { color: var(--fg-2); flex: none; }
  .sendmenu button.hot, .sendmenu button:focus-visible { background: var(--hl-2); outline: none; }
  .tx { display: flex; flex-direction: column; line-height: 1.25; }
  .tx b { font: 550 13.5px var(--mono); }
  .tx small { font-size: 12px; color: var(--fg-3); }
</style>
