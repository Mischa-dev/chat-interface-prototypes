<script lang="ts">
  import { toasts } from '../core/toast.svelte';
  import { pop, popOut } from '../core/motion';
</script>

<div class="toasts" aria-live="polite">
  {#each toasts.list as t (t.id)}
    <div class="toast surface-2" in:pop={{ y: 16, from: 0.9 }} out:popOut={{ y: 8 }}>
      <span>{t.text}</span>
      {#if t.action}<button type="button" onclick={() => { t.action?.run(); toasts.dismiss(t.id); }}>{t.action.label}</button>{/if}
    </div>
  {/each}
</div>

<style>
  .toasts { position: fixed; left: 50%; translate: -50% 0; bottom: calc(var(--dock-h) + 26px + var(--kb, 0px)); z-index: 95; display: flex; flex-direction: column-reverse; align-items: center; gap: 6px; pointer-events: none; }
  .toast { pointer-events: auto; display: flex; align-items: center; gap: 12px; padding: 7px 7px 7px 14px; min-height: 38px; border-radius: var(--ov-r); font: 12.5px var(--mono); white-space: nowrap; }
  .toast:not(:has(button)) { padding-right: 16px; }
  button { height: 26px; padding: 0 10px; border-radius: 5px; background: var(--hl-2); color: var(--accent); font-weight: 650; font-size: 0.95em; }
</style>
