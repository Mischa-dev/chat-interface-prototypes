<!--
  Long-press / right-click: the message lifts (rendered, opaque), the world
  recedes, and a compact reaction rail + action stack settle in beside it.
-->
<script lang="ts">
  import { REACTIONS } from './reactions';
  import { onMount } from 'svelte';
  import Icon from './Icon.svelte';
  import Markdown from '../core/Markdown.svelte';
  import { chat } from '../core/chat.svelte';
  import { copyText, haptic } from '../core/util';
  import { toast } from '../core/toast.svelte';
  import { springs, motionScale } from '../core/motion';
  import { ui, bus } from './ui.svelte';
  import { rice } from '../core/rice.svelte';
  import { trap } from './trap';
  const pills = rice.r.msgMenu === 'pills';

  const st = ui.menu!;
  const m = st.msg;
  const me = m.author === 'me';
  const close = () => (ui.menu = null);

  type Item = { id: string; icon: string; label: string; danger?: boolean; run: () => void };
  const items: Item[] = [
    { id: 'copy', icon: 'copy', label: 'Copy', run: () => copyText(m.text).then((ok) => toast(ok ? 'Copied' : 'Copy failed')) },
    { id: 'reply', icon: 'reply', label: 'Reply', run: () => { chat.replyTo = m; bus.emit('focus-composer'); } },
    me
      ? { id: 'edit', icon: 'edit', label: 'Edit', run: () => { ui.editing = m.id; chat.setDraft(m.text); bus.emit('edit'); } }
      : { id: 'regen', icon: 'redo', label: 'Regenerate', run: () => chat.regenerate(m.id) },
    { id: 'branch', icon: 'branch', label: 'Branch from here', run: () => chat.branch(m.id) },
    { id: 'speak', icon: 'speaker', label: 'Read aloud', run: () => toast('Reading aloud (mock)') },
    { id: 'delete', icon: 'trash', label: 'Delete', danger: true, run: () => chat.remove(m.id) }
  ];
  const reacts = REACTIONS;

  // ---- layout (visual viewport aware: works with the keyboard open) -------------
  const vv = window.visualViewport;
  const W = vv?.width ?? innerWidth, H = vv?.height ?? innerHeight, VT = vv?.offsetTop ?? 0;
  const rowH = pills ? 52 : 44, menuW = 220, gap = 10, reactH = 52, edge = 12;
  const fullList = items.length * rowH + (pills ? 8 : 23);
  const avail = H - edge * 2;
  // the action list always fits (scrolls if it must); the preview gives way first
  const listH = Math.min(fullList, avail - reactH - gap * 2);
  const prevH = Math.max(0, Math.min(st.rect.height, 220, avail - listH - reactH - gap * 2 - 24));
  // desktop (fine pointer): a small anchored context menu, no lifted preview, no blur
  const compact = !ui.mobile && !matchMedia('(pointer: coarse)').matches;
  const showPrev = !compact && prevH >= 40;
  const width = Math.min(Math.max(st.rect.width, 180), W - 24);
  const left = me ? Math.max(12, Math.min(st.rect.right, W - 12) - width) : Math.max(12, Math.min(st.rect.left, W - width - 12));
  const truncated = st.rect.height > prevH + 2;
  const blockH = (showPrev ? prevH + 24 + gap : 0);
  const cTop = Math.max(edge + reactH + 6, Math.min(st.y, H - edge - listH));
  const cLeft = Math.max(12, Math.min(st.x, W - menuW - 12));
  const top = compact ? cTop : VT + Math.min(Math.max(edge + reactH + gap, st.rect.top - VT), H - edge - listH - blockH) ;
  const shift = top - st.rect.top;
  const menuLeft = compact ? cLeft : me ? Math.max(12, left + width - menuW) : left;
  const listTop = compact ? cTop : top + blockH;
  const scrollList = listH < fullList;

  let hot = $state<string | null>(null);
  function run(it: Item) { haptic(8); close(); it.run(); }
  function react(r: string) { haptic(8); chat.react(m.id, r); close(); }

  onMount(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const list = Array.from(document.querySelectorAll<HTMLElement>('.mm-list button'));
        const i = list.indexOf(document.activeElement as HTMLElement);
        list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]?.focus();
      }
    };
    addEventListener('keydown', key);
    if (!matchMedia('(pointer: coarse)').matches) document.querySelector<HTMLElement>('.mm-list button')?.focus({ preventScroll: true });
    return () => removeEventListener('keydown', key);
  });

  const v = motionScale.v;
  function lift(_: Element) {
    const c = springs.snappy;
    return { duration: Math.min(460, c.ms) * v, css: (t: number) => { const e = c.ease(t); return `transform:translateY(${-shift * (1 - e)}px)`; } };
  }
  function listIn(_: Element) {
    if (compact) return { duration: 140 * v, easing: (t: number) => 1 - Math.pow(1 - t, 3), css: (t: number) => `opacity:${t};transform:translateY(${(1 - t) * -4}px) scale(${0.98 + 0.02 * t})` };
    const c = springs.bouncy;
    return { duration: Math.min(420, c.ms) * v, css: (t: number) => { const e = c.ease(t); return `opacity:${Math.min(1, t * 3)};transform:translateY(${(1 - e) * -10}px) scale(${0.9 + 0.1 * e})`; } };
  }
  function rowIn(node: Element, { i }: { i: number }) {
    if (pills) {
      const c = springs.bouncy;
      const r = (node as HTMLElement).getBoundingClientRect();
      const ox = (st.x - (r.left + r.width / 2)) * 0.35, oy = (st.y - (r.top + r.height / 2)) * 0.35;
      return { delay: i * 24 * v, duration: Math.min(480, c.ms) * v, css: (t: number) => { const e = c.ease(t); return `opacity:${Math.min(1, t * 4)};transform:translate(${ox * (1 - e)}px,${oy * (1 - e)}px) scale(${0.8 + 0.2 * e})`; } };
    }
    return { delay: (30 + i * 18) * v, duration: 260 * v, easing: (t: number) => 1 - Math.pow(1 - t, 3), css: (t: number) => `opacity:${t};transform:translateY(${(1 - t) * -6}px)` };
  }
  function reactIn(_: Element) {
    if (compact) return { duration: 140 * v, css: (t: number) => `opacity:${t}` };
    const c = springs.bouncy;
    return { duration: Math.min(420, c.ms) * v, css: (t: number) => { const e = c.ease(t); return `opacity:${Math.min(1, t * 3)};transform:translateY(${(1 - e) * 10}px) scale(${0.88 + 0.12 * e})`; } };
  }
  function out(_: Element) { return { duration: 140 * v, css: (t: number) => `opacity:${t};transform:scale(${0.97 + 0.03 * t})` }; }
  function scrim(_: Element) { return { duration: 240 * v, css: (t: number) => `opacity:${t}` }; }
</script>

<div class="mm" use:trap role="dialog" aria-modal="true" aria-label="Message actions">
  <div class="scrim" class:clear={compact} onclick={close} oncontextmenu={(e) => { e.preventDefault(); close(); }} role="presentation" in:scrim out:scrim></div>

  <div class="react" role="group" aria-label="React" style="top:{compact ? cTop - reactH - 6 : top - reactH - gap}px;{compact ? `left:${cLeft}px` : me ? `right:${W - (left + width)}px` : `left:${left}px`}" class:compact in:reactIn out:out>
    {#each reacts as r, i (r.v)}
      <button type="button" onclick={() => react(r.v)} style:--d="{40 + i * 22}ms" aria-label="React: {r.label}" title={r.label} aria-pressed={!!m.reactions?.includes(r.v)} class:on={m.reactions?.includes(r.v)}><Icon name={r.icon} size={18} /></button>
    {/each}
  </div>

  {#if showPrev}
    <div class="preview" class:me class:cut={truncated} style="top:{top}px;left:{left}px;width:{width}px;max-height:{prevH + 24}px" in:lift out:out>
      {#if me}<div class="plain">{m.text}</div>{:else}<Markdown text={m.text} />{/if}
    </div>
  {/if}

  <div class="mm-list" class:pills class:right={me} role="menu" style="top:{listTop}px;left:{menuLeft}px;width:{menuW}px;max-height:{listH}px" class:scroll={scrollList} in:listIn out:out>
    {#each items as it, i (it.id)}
      {#if it.danger && !pills}<span class="sep" in:rowIn={{ i }}></span>{/if}
      <button type="button" role="menuitem" class:danger={it.danger} class:hot={hot === it.id} in:rowIn={{ i }} onclick={() => run(it)} onpointerenter={() => (hot = it.id)} onpointerleave={() => (hot = null)}>
        <span>{it.label}</span><Icon name={it.icon} size={17} />
      </button>
    {/each}
  </div>
</div>

<style>
  .mm { position: fixed; inset: 0; z-index: 90; font-family: var(--font-ui); }
  .scrim { position: absolute; inset: 0; background: rgb(var(--veil) / 0.5); backdrop-filter: blur(14px) saturate(1.1); -webkit-backdrop-filter: blur(14px) saturate(1.1); }
  .scrim.clear { background: transparent; backdrop-filter: none; -webkit-backdrop-filter: none; }
  .react.compact { padding: 2px; }
  .react.compact button { width: 34px; height: 34px; font-size: 18px; }
  .preview {
    position: absolute; overflow: hidden; padding: 11px 15px; border-radius: var(--ov-r);
    background: var(--surf-2); border: 1px solid var(--surf-line); box-shadow: var(--shadow-pop);
    font-family: var(--font); font-size: var(--fs); line-height: 1.6; transform-origin: 50% 50%;
    --md-accent: var(--accent); --md-mono: var(--mono); --md-code-bg: rgb(0 0 0 / 0.3); --md-radius: var(--r-sm);
  }
  :global(.app[data-mobile='true']) .preview { font-size: max(16px, calc(var(--fs) + 1px)); }
  .preview.me { background: var(--content); }
  .preview.cut { -webkit-mask-image: linear-gradient(to bottom, black calc(100% - 40px), transparent); mask-image: linear-gradient(to bottom, black calc(100% - 40px), transparent); }
  .plain { white-space: pre-wrap; overflow-wrap: anywhere; }
  .react { position: absolute; display: flex; gap: 0; padding: 3px; border-radius: var(--ov-r); background: var(--surf-2); border: 1px solid var(--line-2); box-shadow: var(--ov-shadow); backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px); }
  .react button { width: 44px; height: 44px; border-radius: 6px; color: var(--fg-2); display: grid; place-items: center; transition: transform calc(260ms * var(--m, 1)) var(--spring-bouncy), background var(--t1); }
  .react button:hover, .react button:focus-visible { transform: scale(1.18); background: var(--hl); }
  .react button.on { background: var(--hl-2); color: var(--accent); }
  .mm-list { position: absolute; padding: 5px; border-radius: var(--ov-r); background: var(--surf-2); border: 1px solid var(--line-2); box-shadow: var(--ov-shadow); backdrop-filter: blur(28px) saturate(1.5); -webkit-backdrop-filter: blur(28px) saturate(1.5); transform-origin: 50% 0%; }
  .mm-list button { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; height: 44px; padding: 0 12px; border-radius: 5px; font: 450 13.5px var(--mono); color: var(--fg); transition: background var(--t1); }
  .mm-list button :global(svg) { color: var(--fg-2); }
  .mm-list button.hot, .mm-list button:focus-visible { background: var(--hl-2); outline: none; }
  .mm-list button:active { background: var(--hl-2); transform: scale(0.98); }
  .mm-list .danger, .mm-list .danger :global(svg) { color: var(--danger); }
  .mm-list.pills { padding: 0; background: none; border: 0; box-shadow: none; backdrop-filter: none; -webkit-backdrop-filter: none; display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
  .mm-list.pills button { width: auto; height: 46px; padding: 0 18px 0 16px; gap: 10px; flex-direction: row-reverse; justify-content: flex-end; border-radius: 999px; background: var(--surf-2); border: 1px solid var(--surf-line); box-shadow: var(--shadow-pop); backdrop-filter: blur(24px) saturate(1.5); -webkit-backdrop-filter: blur(24px) saturate(1.5); transition: transform calc(260ms * var(--m, 1)) var(--spring-bouncy), background var(--t1); }
  .mm-list.pills button.hot { transform: scale(1.04); }
  :global(.app[data-mode='light']) .mm-list.pills button { border-color: var(--line-2); box-shadow: none; }
  .mm-list.pills.right { align-items: flex-end; }
  .mm-list.scroll { overflow-y: auto; overscroll-behavior: contain; }
  .sep { display: block; height: 1px; margin: 5px 8px; background: var(--line); }
</style>
