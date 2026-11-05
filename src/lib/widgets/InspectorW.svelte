<script lang="ts">
  import { chat } from '../core/chat.svelte';
  import { providers } from '../core/models';
  import { metrics } from './metrics.svelte';
  import { ui } from '../ui/ui.svelte';
  import type { Effort } from '../core/types';
  const efforts: Effort[] = ['low', 'medium', 'high', 'max'];
  const prov = $derived(providers[chat.model.provider]);
</script>
<div class="w"><div class="w-body">
  <div class="w-kv">
    <span>model</span><button type="button" class="lnk" data-model-anchor onclick={(e) => ui.open('model', e.currentTarget)}>{chat.model.name.toLowerCase()}</button>
    <span>provider</span><span>{prov.name.toLowerCase()}</span>
    <span>effort</span><span>{chat.model.caps.effort.length ? `${chat.effort} → ${prov.effortHint(chat.effort)}` : 'n/a'}</span>
    <span>speed</span><span>{chat.speed}{chat.model.caps.fast ? '' : ' (only)'}</span>
    <span>steer</span><span>{chat.model.caps.steer ? 'yes' : 'queues instead'}</span>
    <span>context</span><span>{metrics.ctxPct}% of {chat.model.ctx}</span>
  </div>
  <div class="w-meter" style="margin: 10px 0 12px"><i style:width="{metrics.ctxPct}%"></i></div>
  <div class="seg" role="radiogroup" aria-label="Effort">
    {#each efforts as e (e)}<button type="button" role="radio" class="w-btn" class:on={chat.effort === e} aria-checked={chat.effort === e} disabled={!chat.model.caps.effort.includes(e)} onclick={() => (chat.effort = e)}>{e}</button>{/each}
  </div>
  <button type="button" class="w-btn fastb" class:on={chat.speed === 'fast'} aria-pressed={chat.speed === 'fast'} disabled={!chat.model.caps.fast} title={chat.model.caps.fast ? 'Toggle fast mode' : 'This model has no fast mode'} onclick={() => chat.toggleFast()}><span>fast mode</span><span class="fv">{chat.model.caps.fast ? (chat.speed === 'fast' ? 'on' : 'off') : 'n/a'}</span></button>
</div></div>
<style>
  .lnk { text-align: left; color: var(--accent); font: inherit; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .seg { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; }
  .seg .w-btn { padding: 0; }
  .w-btn:disabled { opacity: 0.3; }
  .fastb { width: 100%; margin-top: 6px; justify-content: space-between; }
  .fastb .fv { color: var(--fg-3); }
  .fastb.on .fv { color: var(--accent); }
  .fastb:disabled { opacity: 0.45; }
</style>
