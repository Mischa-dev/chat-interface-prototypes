<!--
  One uniform control for every provider: effort and speed are normalised, and
  each shows how it maps to the provider's native parameter. Unsupported knobs
  stay visible but explain themselves.
-->
<script lang="ts">
  import Icon from './Icon.svelte';
  import { chat } from '../core/chat.svelte';
  import { providers, effortLabel } from '../core/models';
  import { tick } from 'svelte';
  import { ui } from './ui.svelte';
  import type { Effort, ProviderId } from '../core/types';

  let q = $state('');
  const order: ProviderId[] = ['anthropic', 'openai', 'google', 'local'];
  const groups = $derived(order.map((p) => ({ p: providers[p], items: chat.models.filter((m) => m.provider === p && (!q || m.name.toLowerCase().includes(q.toLowerCase()))) })).filter((g) => g.items.length));
  const efforts: Effort[] = ['low', 'medium', 'high', 'max'];
  const effortCopy: Record<Effort, string> = { low: 'Quick answers, minimal thinking', medium: 'Balanced thinking for everyday work', high: 'Thinks it through before answering', max: 'Deepest reasoning, slowest' };
  const caps = $derived(chat.model.caps);
  const prov = $derived(chat.provider);

  function pick(id: string) { chat.setModel(id); }
  function key(e: KeyboardEvent) {
    if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
    const list = Array.from((e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="option"]'));
    const i = list.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    if (e.key === 'ArrowUp' && i === 0) { (document.querySelector('.mm .search input') as HTMLElement | null)?.focus(); return; }
    list[e.key === 'ArrowDown' ? Math.min(list.length - 1, i + 1) : Math.max(0, i - 1)]?.focus();
  }
  function effortKey(e: KeyboardEvent) {
    const av = caps.effort;
    if (!av.length) return;
    const i = av.indexOf(chat.effort);
    const next = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? av.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    chat.effort = av[Math.max(0, Math.min(av.length - 1, next))];
    tick().then(() => (document.querySelector('.mm .seg [aria-checked=true]') as HTMLElement | null)?.focus());
  }
</script>

<div class="mm">
  <header class="sum">
    {#if ui.mobile}<h2 class="ttl">Model</h2>{/if}
    <div class="cur">
      <span class="ct"><b>{chat.model.name}</b><small>{chat.provider.name} · {chat.model.note}</small></span>
      <Icon name="check" size={18} stroke={2.2} />
    </div>
  </header>

  <section class="knobs" aria-label="Effort and speed">
    <span class="lbl">Thinking</span>
    <div class="seg" role="radiogroup" aria-label="Effort" tabindex="-1" onkeydown={effortKey}>
      {#each efforts as e (e)}
        {@const ok = caps.effort.includes(e)}
        <button type="button" role="radio" aria-checked={chat.effort === e && ok} disabled={!ok} tabindex={chat.effort === e ? 0 : -1} onclick={() => (chat.effort = e)}>{effortLabel[e]}</button>
      {/each}
      {#if caps.effort.length}<span class="thumb" style:--x={efforts.indexOf(chat.effort)}></span>{/if}
    </div>
    <p class="hint" title={caps.effort.length ? `${prov.name}: ${prov.effortHint(chat.effort)}` : undefined}>{caps.effort.length ? effortCopy[chat.effort] : `${chat.model.short} doesn’t have a thinking setting`}</p>
    <span class="lbl">Speed</span>
    <div class="seg two" role="radiogroup" aria-label="Speed">
      <button type="button" role="radio" aria-checked={chat.speed === 'standard'} onclick={() => (chat.speed = 'standard')}>Standard</button>
      <button type="button" role="radio" aria-checked={chat.speed === 'fast'} disabled={!caps.fast} onclick={() => (chat.speed = 'fast')}>Fast</button>
      <span class="thumb" style:--x={chat.speed === 'fast' ? 1 : 0}></span>
    </div>
    <p class="hint" title={caps.fast ? `${prov.name}: ${prov.speedHint(chat.speed)}` : undefined}>{caps.fast ? (chat.speed === 'fast' ? 'About twice as fast, costs more' : 'Normal speed and price') : `${chat.model.short} runs at one speed`}</p>
  </section>

  <div class="others">
    <span class="lbl">Other models</span>
    {#if !ui.mobile}<label class="search"><Icon name="search" size={15} /><input placeholder="Search" bind:value={q} data-autofocus onkeydown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); (document.querySelector<HTMLElement>('.mm .opt[aria-selected=true]') ?? document.querySelector<HTMLElement>('.mm .opt'))?.focus(); } }} /></label>{/if}
  </div>
  <div class="list scroll-thin" role="listbox" aria-label="Models" tabindex="-1" onkeydown={key} data-scroll>
    {#each groups as g (g.p.id)}
      <div class="grp">
        <span class="gname">{g.p.name}</span>
        {#each g.items as m (m.id)}
          <button type="button" role="option" aria-selected={chat.modelId === m.id} class="opt" onclick={() => pick(m.id)} title={[m.caps.steer && 'Can steer replies', m.caps.vision && 'Supports images', m.caps.fast && 'Has fast mode'].filter(Boolean).join(' · ')}>
            <span class="t"><b>{m.name}</b><small>{m.note} · {m.ctx} context</small></span>
            <span class="tick">{#if chat.modelId === m.id}<Icon name="check" size={17} stroke={2.2} />{/if}</span>
          </button>
        {/each}
      </div>
    {/each}
  </div>
</div>

<style>
  .mm { display: flex; flex-direction: column; min-height: 0; max-height: inherit; }
  .sum { padding: 6px 12px 0; }
  .ttl { margin: 0; padding: 0 4px 10px; font: 600 14px/24px var(--mono); }
  .cur { display: flex; align-items: center; gap: 12px; min-height: 56px; padding: 8px 12px; border-radius: 6px; background: var(--hl); color: var(--accent); }
  .ct { flex: 1; display: flex; flex-direction: column; color: var(--fg); min-width: 0; }
  .ct b { font-size: var(--t-label); line-height: 20px; font-weight: 600; letter-spacing: -0.01em; }
  .ct small { font-size: var(--t-sec); line-height: 18px; color: var(--fg-3); }
  .knobs { padding: 12px 16px 4px; display: flex; flex-direction: column; }
  .lbl { font: 500 11.5px var(--mono); color: var(--fg-3); margin: 4px 0 6px; text-transform: lowercase; }
  .seg { position: relative; display: grid; grid-template-columns: repeat(4, 1fr); padding: 3px; border-radius: min(11px, calc(var(--r) * 0.6 + 2px)); background: var(--hl); }
  .seg.two { grid-template-columns: 1fr 1fr; }
  .seg button { position: relative; z-index: 1; height: 32px; border-radius: min(8px, calc(var(--r) * 0.45)); font-size: 13px; font-weight: 550; color: var(--fg-2); transition: color var(--t2); }
  @media (pointer: coarse) { .seg button { height: 44px; font-size: 14px; } }
  .seg button[aria-checked='true'] { color: var(--fg); }
  .seg button:disabled { opacity: 0.3; cursor: not-allowed; }
  .thumb { position: absolute; top: 3px; bottom: 3px; left: 3px; width: calc((100% - 6px) / 4); border-radius: min(8px, calc(var(--r) * 0.45)); background: var(--surf-2); box-shadow: 0 1px 3px rgb(0 0 0 / 0.2), inset 0 0 0 1px var(--line); transform: translateX(calc(var(--x) * 100%)); transition: transform calc(160ms * var(--m, 1)) cubic-bezier(.2, .8, .2, 1); }
  .two .thumb { width: calc((100% - 6px) / 2); }
  .hint { margin: 6px 2px 10px; font-size: var(--t-sec); line-height: 18px; color: var(--fg-3); min-height: 18px; }
  .others { display: flex; align-items: center; gap: 10px; padding: 8px 16px 2px; border-top: 1px solid var(--line); }
  .others .lbl { flex: 1; }
  .search:focus-within { outline: 2px solid var(--accent); outline-offset: 1px; }
  .search { display: flex; align-items: center; gap: 6px; width: 150px; padding: 0 8px; height: 30px; border-radius: 8px; background: var(--hl); color: var(--fg-3); }
  .search input { flex: 1; min-width: 0; border: 0; background: none; outline: none; color: var(--fg); font-size: 13px; }
  .list { overflow-y: auto; padding: 2px 8px 10px; min-height: 0; flex: 1; overscroll-behavior: contain; }
  .gname { display: block; padding: 10px 8px 4px; font: 500 11px var(--mono); color: var(--fg-3); text-transform: lowercase; }
  .opt { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 48px; padding: 7px 8px; border-radius: min(10px, calc(var(--r) * 0.55)); text-align: left; transition: background var(--t1); }
  @media (pointer: coarse) { .opt { min-height: 56px; } }
  .opt:hover, .opt:focus-visible { background: var(--hl); }
  .t { flex: 1; display: flex; flex-direction: column; min-width: 0; }
  .t b { font-weight: 550; font-size: var(--t-label); line-height: 20px; }
  .t small { font-size: var(--t-sec); line-height: 18px; color: var(--fg-3); }
  .tick { width: 20px; color: var(--fg); display: grid; }
</style>
