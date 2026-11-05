<!-- ⌘K: every command, thread, theme, scene and widget in one fuzzy list. -->
<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { commands, type Command } from './commands';
  import { shell } from './shell.svelte';
  import { chat } from '../core/chat.svelte';
  import { rice } from '../core/rice.svelte';
  import { themes } from './themes';
  import { trap } from '../ui/trap';
  import { fade } from '../core/motion';

  type Item = { key: string; title: string; group: string; hint?: string; run: () => void; cmd?: Command; on?: boolean; sw?: string[] };
  const active: Record<string, () => string> = { theme: () => rice.r.theme, layout: () => shell.activeId, scene: () => rice.r.scene, model: () => chat.modelId, effort: () => chat.effort };
  let q = $state('');
  let step = $state<Command | null>(null);
  let idx = $state(0);
  let input = $state<HTMLInputElement>();

  const score = (s: string, q: string) => {
    if (!q) return 1;
    s = s.toLowerCase(); q = q.toLowerCase();
    if (s.includes(q)) return 3 - s.indexOf(q) / 100;
    let i = 0; for (const ch of s) if (ch === q[i]) i++;
    return i === q.length ? 1 : 0;
  };
  const items = $derived.by<Item[]>(() => {
    if (step) return (step.arg?.() ?? []).map((o) => ({ key: o.v, title: o.l, group: step!.title.replace('…', ''), run: () => step!.run(o.v), on: active[step!.slash ?? '']?.() === o.v, sw: step!.slash === 'theme' ? ((t) => (t ? [t.bg, t.accent, t.accent2] : undefined))(themes.find((x) => x.id === o.v)) : undefined })).filter((x) => score(x.title, q) > 0).sort((a, b) => score(b.title, q) - score(a.title, q));
    const base: Item[] = [
      ...commands.map((c) => ({ key: c.id, title: c.title, group: c.group, hint: c.slash ? `/${c.slash}` : undefined, run: () => (c.arg ? null : c.run()), cmd: c })),
      ...chat.threads.filter((t) => t.messages.length).map((t) => ({ key: 't' + t.id, title: t.title, group: 'Threads', run: () => chat.select(t.id) })),
      // direct results: “tokyo” finds Theme → Tokyo Night without the two-step route
      ...(q ? commands.filter((c) => c.arg && c.slash).flatMap((c) => c.arg!().map((o) => ({ key: `${c.id}:${o.v}`, title: `${c.title.replace('…', '')} → ${o.l}`, group: c.group, run: () => c.run(o.v), on: active[c.slash!]?.() === o.v, sw: c.slash === 'theme' ? ((t) => (t ? [t.bg, t.accent, t.accent2] : undefined))(themes.find((x) => x.id === o.v)) : undefined }))) : [])
    ];
    return base.map((x) => ({ x, s: score(`${x.title} ${x.group}`, q) })).filter((r) => r.s > 0).sort((a, b) => b.s - a.s).map((r) => r.x).slice(0, 40);
  });
  $effect(() => { void q; void step; idx = 0; });

  async function choose(it: Item) {
    if (it.cmd?.arg && !step) { step = it.cmd; q = ''; await tick(); input?.focus(); return; }
    it.run();
    shell.palette = false;
  }
  function key(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); idx = Math.min(items.length - 1, idx + 1); scrollTo(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); idx = Math.max(0, idx - 1); scrollTo(); }
    else if (e.key === 'Enter') { e.preventDefault(); if (items[idx]) void choose(items[idx]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (step) { step = null; q = ''; } else shell.palette = false; }
    else if (e.key === 'Backspace' && !q && step) { step = null; }
  }
  function scrollTo() { tick().then(() => document.querySelector('.pal [aria-selected=true]')?.scrollIntoView({ block: 'nearest' })); }
  onMount(() => input?.focus());
</script>

<div class="scrim" role="presentation" onclick={() => (shell.palette = false)} transition:fade={{ ms: 120 }}></div>
<div class="pal" use:trap role="dialog" aria-modal="true" aria-label="Command palette" tabindex="-1" onkeydown={(e) => { if (e.key === 'Escape' && e.target !== input) { e.preventDefault(); e.stopPropagation(); shell.palette = false; } }}>
  <div class="in">
    {#if step}<span class="chip">{step.title.replace('…', '')}</span>{:else}<span class="p">›</span>{/if}
    <input bind:this={input} bind:value={q} placeholder={step ? 'choose…' : 'type a command, thread, theme…'} onkeydown={key} aria-label="Search commands" />
    <kbd>esc</kbd>
  </div>
  <div class="list" role="listbox">
    {#each items as it, i (it.key)}
      {#if i === 0 || items[i - 1].group !== it.group}<div class="grp">{it.group.toLowerCase()}</div>{/if}
      <button type="button" role="option" aria-selected={i === idx} onpointerenter={() => (idx = i)} onclick={() => choose(it)}>
        {#if it.sw}<span class="sw">{#each it.sw as c, k (k)}<i style:background={c}></i>{/each}</span>{/if}<span class="t">{it.title}</span>{#if it.on}<span class="ck">●</span>{/if}{#if it.hint}<span class="h">{it.hint}</span>{/if}{#if it.cmd?.arg && !step}<span class="h">›</span>{/if}
      </button>
    {:else}
      <div class="empty">nothing matches “{q}”</div>
    {/each}
  </div>
</div>

<style>
  .scrim { position: fixed; inset: 0; z-index: 95; background: rgb(0 0 0 / 0.25); }
  .pal { position: fixed; z-index: 96; left: 50%; top: 14vh; translate: -50% 0; width: min(600px, calc(100vw - 20px)); border-radius: 12px; overflow: hidden; background: rgb(var(--veil) / 0.97); border: 1px solid var(--line-2); box-shadow: 0 30px 80px -20px rgb(0 0 0 / 0.7); font-family: var(--mono); animation: pin calc(160ms * var(--m, 1)) var(--ease-out); }
  @keyframes pin { from { opacity: 0; transform: translateY(-6px) scale(0.985); } }
  .in { display: flex; align-items: center; gap: 10px; padding: 0 14px; height: 52px; border-bottom: 1px solid var(--line); }
  .p { color: var(--accent); font-weight: 700; }
  .chip { padding: 2px 8px; border-radius: 5px; background: color-mix(in srgb, var(--accent) 20%, transparent); color: var(--accent); font-size: 12px; white-space: nowrap; }
  input { flex: 1; min-width: 0; border: 0; background: none; outline: none; color: var(--fg); font: 15px var(--mono); }
  @media (pointer: coarse) { input { font-size: 16px; } }
  kbd { font: 10.5px var(--mono); padding: 1px 5px; border-radius: 3px; border: 1px solid var(--line-2); color: var(--fg-3); }
  .list { max-height: min(420px, 60vh); overflow: auto; padding: 6px; }
  .grp { padding: 8px 10px 4px; font-size: 10.5px; color: var(--fg-3); }
  button { display: flex; align-items: center; gap: 10px; width: 100%; height: 36px; padding: 0 10px; border-radius: 7px; text-align: left; font-size: 13px; color: var(--fg-2); }
  button[aria-selected='true'] { background: var(--hl-2); color: var(--fg); }
  button[aria-selected='true'] .t::before { content: '› '; color: var(--accent); }
  .t { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .h { font-size: 11px; color: var(--fg-3); }
  .sw { display: inline-flex; border-radius: 3px; overflow: hidden; box-shadow: 0 0 0 1px var(--line-2); } .sw i { width: 9px; height: 14px; }
  .ck { color: var(--accent); font-size: 9px; }
  .empty { padding: 18px; text-align: center; color: var(--fg-3); font-size: 12px; }
  @media (pointer: coarse) { .pal { top: calc(env(safe-area-inset-top, 0px) + 10px); } button { height: 44px; } }
</style>
