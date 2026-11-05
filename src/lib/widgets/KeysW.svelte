<script lang="ts">
  import { rice, keyLabels, type KeyAction } from '../core/rice.svelte';
  import { fmtKey } from '../core/keys';
  const show: KeyAction[] = ['send', 'queue', 'focus', 'model', 'scenes', 'customize', 'sidebar'];
</script>
<div class="ks">{#each show as k (k)}{#if rice.r.keys[k]}<span><kbd>{fmtKey(rice.r.keys[k])}</kbd>{keyLabels[k].toLowerCase()}</span>{/if}{/each}<span><kbd>/</kbd>commands</span><span><kbd>{fmtKey(rice.r.keys.palette)}</kbd>palette</span></div>
<style>
  .ks { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 16px; padding: 6px 14px; font: 11px var(--mono); color: var(--fg-3); height: 100%; }
  span { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
  kbd { font: 500 10.5px var(--mono); padding: 1px 5px; border-radius: 3px; border: 1px solid var(--line-2); color: var(--fg-2); }
</style>
