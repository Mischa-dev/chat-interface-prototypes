<!-- The structured parts of a reply: a compact row of tool chips, then block parts (artifacts…). -->
<script lang="ts">
  import type { Msg, MsgPart } from '../../core/types';
  import { partRenderers, inlineParts } from './registry';

  let { parts, message }: { parts: MsgPart[]; message: Msg } = $props();
  const inline = $derived(parts.filter((p) => inlineParts.has(p.type) && partRenderers[p.type]));
  const blocks = $derived(parts.filter((p) => !inlineParts.has(p.type) && partRenderers[p.type]));
</script>

{#if inline.length}
  <div class="chips">
    {#each inline as part, i (String(part.id ?? i))}
      {@const R = partRenderers[part.type]}
      <R {part} {message} />
    {/each}
  </div>
{/if}
{#each blocks as part, i (String(part.artifactId ?? part.id ?? i))}
  {@const R = partRenderers[part.type]}
  <div class="block"><R {part} {message} /></div>
{/each}

<style>
  .chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0 2px; }
  .block { margin: 8px 0 2px; }
</style>
