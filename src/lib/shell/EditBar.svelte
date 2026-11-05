<!-- Toolbar for the selected widget in edit mode: swap, split, float/dock, frame, settings, remove. -->
<script lang="ts">
  import Icon from '../ui/Icon.svelte';
  import { portal } from '../ui/portal';
  import { chat } from '../core/chat.svelte';
  import { shell } from './shell.svelte';
  import { registry, widgetTypes } from './registry';
  import type { Frame, FrameStyle, WidgetType } from './layout';

  let { node, phone, floating, anchor }: { node: { id: string; type: WidgetType; props: Record<string, unknown>; frame: Frame }; phone: boolean; floating: boolean; anchor?: HTMLElement } = $props();
  // rendered in a viewport layer (never clipped by its widget) and kept pinned to the widget's corner
  let pos = $state({ top: 8, left: 8, maxH: 400 });
  let me = $state<HTMLDivElement>();
  $effect(() => {
    if (phone || !anchor) return;
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const r = anchor!.getBoundingClientRect();
      const w = me?.offsetWidth ?? 300;
      const top = Math.max(8, Math.min(innerHeight - 60, r.top + 36));
      const left = Math.max(8, Math.min(innerWidth - w - 8, r.left + 6));
      if (top !== pos.top || left !== pos.left) pos = { top, left, maxH: innerHeight - top - 64 };
    };
    tick();
    return () => cancelAnimationFrame(raf);
  });
  let open = $state<'type' | 'look' | 'settings' | null>(null);
  $effect.pre(() => { if (node.type === 'spacer' && open === null) open = 'type'; });
  const meta = $derived(registry[node.type] ?? registry.spacer);
  const frames: FrameStyle[] = ['none', 'scrim', 'tile', 'panel', 'glass'];
  const stop = (e: Event) => e.stopPropagation();
</script>

<div bind:this={me} use:portal class="eb" class:phone style={phone ? undefined : `top:${pos.top}px;left:${pos.left}px;--maxh:${pos.maxH}px`} role="toolbar" aria-label="Edit {meta.name}" onpointerdown={stop} onclick={stop} onkeydown={stop} tabindex="-1">
  <div class="row">
    <button type="button" class="nm" aria-expanded={open === 'type'} onclick={() => (open = open === 'type' ? null : 'type')}><Icon name={meta.icon} size={13} />{meta.name}<Icon name="down" size={12} /></button>
    {#if !phone && !floating}
      <button type="button" onclick={() => shell.split(node.id, 'row', false)}><span class="g">⫼</span>split right</button>
      <button type="button" onclick={() => shell.split(node.id, 'col', false)}><span class="g">⊟</span>split below</button>
      <button type="button" onclick={() => shell.float(node.id)}><span class="g">⧉</span>float</button>
    {:else if floating}
      <button type="button" onclick={() => shell.dock(node.id)}><span class="g">⊞</span>dock</button>
    {/if}
    {#if !floating}
      <button type="button" title="Move earlier" aria-label="Move earlier" onclick={() => shell.move(node.id, -1, phone)}>{phone ? '↑' : '←'}</button>
      <button type="button" title="Move later" aria-label="Move later" onclick={() => shell.move(node.id, 1, phone)}>{phone ? '↓' : '→'}</button>
    {/if}
    <button type="button" title="Look" aria-label="Frame style" aria-expanded={open === 'look'} onclick={() => (open = open === 'look' ? null : 'look')}><Icon name="brush" size={13} /></button>
    {#if meta.settings.length}<button type="button" title="Settings" aria-label="Widget settings" aria-expanded={open === 'settings'} onclick={() => (open = open === 'settings' ? null : 'settings')}><Icon name="gear" size={13} /></button>{/if}
    <button type="button" class="rm" title="Remove" aria-label="Remove widget" onclick={() => shell.remove(node.id, phone)}><Icon name="x" size={13} /></button>
  </div>

  {#if open === 'type'}
    <div class="pane types">
      {#each widgetTypes as t (t)}
        <button type="button" class:on={t === node.type} onclick={() => { shell.setType(node.id, t, phone); open = null; }}><Icon name={registry[t].icon} size={14} /><span><b>{registry[t].name}</b><small>{registry[t].desc}</small></span></button>
      {/each}
    </div>
  {:else if open === 'look'}
    <div class="pane">
      <div class="seg">{#each frames as f (f)}<button type="button" class:on={node.frame.style === f} onclick={() => shell.setFrame(node.id, { style: f }, phone)}>{f}</button>{/each}</div>
      <label class="rng"><span>opacity</span><input type="range" min="0.2" max="1.4" step="0.05" value={node.frame.opacity ?? 1} oninput={(e) => shell.setFrame(node.id, { opacity: +e.currentTarget.value }, phone)} /></label>
      <label class="rng"><span>padding</span><input type="range" min="0" max="32" step="2" value={node.frame.pad ?? 0} oninput={(e) => shell.setFrame(node.id, { pad: +e.currentTarget.value }, phone)} /></label>
      <label class="chk"><input type="checkbox" checked={!!node.frame.title} onchange={(e) => shell.setFrame(node.id, { title: e.currentTarget.checked }, phone)} />title bar</label>
      {#if !phone && !floating}
        <div class="seg">{#each ['auto', '1fr', '2fr', '240px', '320px'] as b (b)}<button type="button" onclick={() => shell.setBasis(node.id, b as never, phone)}>{b}</button>{/each}</div>
      {/if}
    </div>
  {:else if open === 'settings'}
    <div class="pane">
      {#each meta.settings.filter((s) => !(node.type === 'log' && s.key === 'style' && node.props.thread && node.props.thread !== 'active')) as s (s.key)}
        {#if s.kind === 'toggle'}
          <label class="chk"><input type="checkbox" checked={!!node.props[s.key]} onchange={(e) => shell.setProps(node.id, { [s.key]: e.currentTarget.checked }, phone)} />{s.label}</label>
        {:else if s.kind === 'select'}
          {@const opts = node.type === 'log' && s.key === 'thread' ? [...s.options, ...chat.threads.filter((t) => t.messages.length).map((t) => ({ v: t.id, l: t.title }))] : s.options}
          <label class="sel"><span>{s.label}</span><select value={(node.props[s.key] as string) ?? s.default ?? opts[0].v} onchange={(e) => shell.setProps(node.id, { [s.key]: e.currentTarget.value }, phone)}>{#each opts as o (o.v)}<option value={o.v}>{o.l}</option>{/each}</select></label>
        {:else if s.kind === 'text'}
          <label class="sel"><span>{s.label}</span><input value={(node.props[s.key] as string) ?? ''} placeholder={s.placeholder} oninput={(e) => shell.setProps(node.id, { [s.key]: e.currentTarget.value }, phone)} /></label>
        {:else}
          {@const cur = (node.props[s.key] as string[] | undefined) ?? []}
          <div class="items"><span>{s.label}</span>
            {#each s.options as o (o.v)}<button type="button" class:on={cur.includes(o.v)} onclick={() => shell.setProps(node.id, { [s.key]: cur.includes(o.v) ? cur.filter((x) => x !== o.v) : [...cur, o.v] }, phone)}>{o.l}</button>{/each}
          </div>
        {/if}
      {/each}
    </div>
  {/if}
</div>

<style>
  .eb { position: fixed; z-index: 75; max-width: calc(100vw - 16px); min-width: 0; font: 500 11.5px var(--mono); color: var(--fg); animation: ebin calc(140ms * var(--m, 1)) var(--ease-out); }
  @keyframes ebin { from { opacity: 0; transform: translateY(-3px); } }
  .row { display: flex; flex-wrap: wrap; gap: 2px; padding: 3px; border-radius: 7px; background: rgb(var(--veil) / 0.96); border: 1px solid var(--line-2); box-shadow: 0 10px 30px -10px rgb(0 0 0 / 0.5); width: max-content; max-width: 100%; }
  .row button { display: inline-flex; align-items: center; gap: 5px; height: 26px; min-width: 26px; padding: 0 7px; border-radius: 5px; color: var(--fg-2); justify-content: center; }
  .row button:hover, .row button[aria-expanded='true'] { background: var(--hl-2); color: var(--fg); }
  .row .nm { color: var(--fg); }
  .row .rm:hover { color: var(--danger); }
  .g { color: var(--accent); font-size: 13px; }
  @media (pointer: coarse) { .row button { height: 36px; min-width: 36px; } }
  .pane { margin-top: 4px; padding: 8px; border-radius: 8px; background: rgb(var(--veil) / 0.97); border: 1px solid var(--line-2); box-shadow: 0 16px 40px -12px rgb(0 0 0 / 0.6); display: flex; flex-direction: column; gap: 8px; width: min(320px, 86vw); max-height: min(52vh, var(--maxh, 52vh)); overflow: auto; }
  /* phone: the toolbar becomes a bottom sheet with 44px targets */
  .eb.phone { left: 8px; right: 8px; bottom: calc(8px + env(safe-area-inset-bottom, 0px)); display: flex; flex-direction: column-reverse; gap: 6px; animation-name: ebsheet; }
  @keyframes ebsheet { from { opacity: 0; transform: translateY(16px); } }
  .eb.phone .row { width: 100%; flex-wrap: nowrap; justify-content: space-between; padding: 6px; border-radius: 12px; overflow-x: auto; }
  .eb.phone .row .nm { flex: 1; justify-content: flex-start; }
  .eb.phone .row button { height: 44px; min-width: 44px; }
  .eb.phone .pane { width: 100%; max-height: 50vh; border-radius: 12px; }
  .eb.phone :is(.seg button, .items button) { height: 44px; padding: 0 12px; }
  .eb.phone :is(.sel select, .sel input) { height: 44px; }
  .eb.phone .chk { min-height: 44px; }
  .eb.phone .types button { min-height: 52px; }
  .types { gap: 2px; }
  .types button { display: flex; align-items: center; gap: 10px; padding: 6px 8px; border-radius: 6px; text-align: left; color: var(--fg-2); }
  .types button:hover, .types button.on { background: var(--hl-2); color: var(--fg); }
  .types span { display: flex; flex-direction: column; min-width: 0; font-family: var(--font-ui); }
  .types b { font-weight: 550; font-size: 12.5px; color: var(--fg); } .types small { font-size: 11px; color: var(--fg-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .seg { display: flex; flex-wrap: wrap; gap: 3px; }
  .seg button, .items button { height: 26px; padding: 0 8px; border-radius: 5px; border: 1px solid var(--line); color: var(--fg-2); }
  .seg button.on, .items button.on { border-color: var(--accent); color: var(--accent); }
  .rng, .sel { display: flex; align-items: center; gap: 10px; } .rng span, .sel span { width: 64px; color: var(--fg-3); flex: none; }
  .rng input { flex: 1; accent-color: var(--accent); }
  .sel select, .sel input { flex: 1; min-width: 0; height: 28px; border-radius: 5px; border: 1px solid var(--line); background: var(--hl); color: var(--fg); font: inherit; padding: 0 6px; }
  .chk { display: flex; align-items: center; gap: 10px; cursor: pointer; }
  .chk input { appearance: none; -webkit-appearance: none; flex: none; width: 15px; height: 15px; margin: 0; border-radius: 4px; border: 1.5px solid var(--line-2); background: transparent; transition: background var(--t1), border-color var(--t1), box-shadow var(--t1); }
  .chk input:checked { background: var(--accent); border-color: var(--accent); box-shadow: inset 0 0 0 2.5px rgb(var(--veil)); }
  .chk input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .items { display: flex; flex-wrap: wrap; gap: 3px; } .items > span { width: 100%; color: var(--fg-3); margin-bottom: 2px; }
</style>
