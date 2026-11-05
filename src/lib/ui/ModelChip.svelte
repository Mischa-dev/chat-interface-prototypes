<script lang="ts">
  import Icon from './Icon.svelte';
  import { chat } from '../core/chat.svelte';
  import { ui } from './ui.svelte';
  import { fmtKey } from '../core/keys';
  import { rice } from '../core/rice.svelte';

  let { variant = 'bar' }: { variant?: 'bar' | 'caption' | 'top' } = $props();
  let el: HTMLButtonElement;
  const levels = { low: 1, medium: 2, high: 3, max: 4 } as const;
  const lv = $derived(chat.model.caps.effort.length ? levels[chat.effort] : 0);
</script>

<button
  bind:this={el}
  class="chip"
  data-v={variant}
  type="button"
  aria-haspopup="dialog"
  aria-expanded={ui.panel === 'model'}
  aria-label="Model {chat.model.name}, effort {chat.effort}, {chat.speed} speed"
  title="Model, effort & speed ({fmtKey(rice.r.keys.model)})"
  onclick={() => ui.open('model', el)}
  data-model-anchor
>
  <span class="name">{chat.model.short}</span>
  {#if variant === 'top' && chat.model.caps.effort.length}<span class="eff">{chat.effort}</span>{/if}
  {#if lv}
    <span class="bars" aria-hidden="true">{#each [1, 2, 3, 4] as i (i)}<i class:on={i <= lv}></i>{/each}</span>
  {/if}
  {#if chat.speed === 'fast'}<span class="bolt"><Icon name="bolt" size={13} fill stroke={1.2} /></span>{/if}
  <span class="caret"><Icon name="down" size={14} /></span>
</button>

<style>
  .chip {
    display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 8px 0 10px; flex: none;
    border-radius: 999px; color: var(--fg-2); font-size: 0.84em; font-weight: 500; white-space: nowrap;
    transition: background var(--t1), color var(--t1), transform var(--t2) var(--ease-out);
  }
  .chip:hover, .chip[aria-expanded='true'] { background: var(--hl); color: var(--fg); }
  .chip:active { transform: scale(0.95); }
  .chip[data-v='caption'] { height: 26px; padding: 0 8px; font-size: 0.78em; color: var(--fg-3); }
  .chip[data-v='top'] { height: 36px; padding: 0 10px 0 14px; font-size: 15px; font-weight: 600; color: var(--fg); letter-spacing: -0.01em; }
  .chip[data-v='top'] .bars { display: none; }
  @media (pointer: coarse) { .chip { height: 40px; } }
  .bars { display: inline-flex; gap: 2px; align-items: flex-end; height: 11px; }
  .bars i { width: 3px; border-radius: 1px; background: currentColor; opacity: 0.25; transition: opacity var(--t2), background var(--t2); }
  .bars i:nth-child(1) { height: 4px; } .bars i:nth-child(2) { height: 6px; } .bars i:nth-child(3) { height: 8px; } .bars i:nth-child(4) { height: 11px; }
  .bars i.on { opacity: 1; background: var(--accent); }
  .eff { font-weight: 450; color: var(--fg-3); text-transform: capitalize; }
  .bolt { color: #fbbf24; display: grid; }
  .caret { opacity: 0.5; display: grid; transition: transform var(--t2) var(--ease-out); }
  .chip[aria-expanded='true'] .caret { transform: rotate(180deg); }
</style>
