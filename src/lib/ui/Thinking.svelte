<script lang="ts">
  import Icon from './Icon.svelte';
  import { rise } from '../core/motion';
  import type { Msg } from '../core/types';
  let { m }: { m: Msg } = $props();
  let open = $state(false);
  const live = $derived(m.state === 'thinking');
  const secs = $derived(Math.max(1, Math.round((m.thinkingMs ?? 0) / 1000)));
</script>

{#if live || m.thoughts?.length}
  <div class="think" class:live>
    <button type="button" aria-expanded={open} onclick={() => (open = !open)}>
      <Icon name="thought" size={14} />
      <span class="lbl">{live ? (m.thoughts?.at(-1) ?? 'Thinking') : `Thought for ${secs}s`}</span>
      <span class="chev"><Icon name="right" size={13} /></span>
    </button>
    {#if open && m.thoughts?.length}
      <ol>
        {#each m.thoughts as t, i (i)}<li in:rise={{ delay: i * 40, y: 6 }}>{t}</li>{/each}
      </ol>
    {/if}
  </div>
{/if}

<style>
  .think { margin: 0 0 8px; font-size: 0.84em; }
  button { display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px 4px 6px; margin-left: -6px; border-radius: 8px; color: color-mix(in srgb, var(--fg-2) 75%, var(--fg-3)); transition: background var(--t1), color var(--t1); }
  button:hover { background: var(--hl); color: var(--fg-2); }
  .lbl { max-width: 52ch; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .live .lbl {
    background: linear-gradient(90deg, var(--fg-3) 0%, var(--fg) 45%, var(--fg-3) 90%); background-size: 200% 100%;
    -webkit-background-clip: text; background-clip: text; color: transparent; animation: shimmer 1.8s linear infinite;
  }
  @keyframes shimmer { from { background-position: 100% 0; } to { background-position: -100% 0; } }
  .chev { display: grid; transition: transform var(--t2) var(--ease-out); }
  [aria-expanded='true'] .chev { transform: rotate(90deg); }
  ol { margin: 6px 0 4px; padding: 2px 0 2px 14px; border-left: 1.5px solid var(--line-2); list-style: none; color: var(--fg-2); display: flex; flex-direction: column; gap: 4px; }
</style>
