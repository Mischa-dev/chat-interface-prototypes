<script lang="ts">
  import type { Artifact } from './schema';
  import { sanitizeSvgClient } from './safety';
  import Diagram from './Diagram.svelte';
  import Chart from './Chart.svelte';
  import Table from './Table.svelte';
  import Calc from './Calc.svelte';
  import Html from './Html.svelte';
  let { artifact, calcValues = $bindable<Record<string, number>>({}) }: { artifact: Artifact; calcValues?: Record<string, number> } = $props();
  let failure = $state('');
  const fail = (error: string) => { failure = error; };
  const svg = $derived.by(() => {
    if (artifact.kind !== 'svg') return '';
    try { return sanitizeSvgClient(artifact.spec.source); } catch { return ''; }
  });
</script>
<div class="content" data-kind={artifact.kind} data-failed={!!failure}>
  {#if failure || (artifact.kind === 'svg' && !svg)}
    <p class="notice" role="status" title={failure}>Visual unavailable · text equivalent below</p>
    <p class="alt">{artifact.text_alt}</p>
  {:else}
    {#if artifact.kind === 'mermaid'}<Diagram source={artifact.spec.source} onerror={fail} />
    {:else if artifact.kind === 'vega-lite'}<Chart spec={artifact.spec} onerror={fail} />
    {:else if artifact.kind === 'table'}<Table spec={artifact.spec} />
    {:else if artifact.kind === 'svg'}<div class="svg" aria-hidden="true">{@html svg}</div>
    {:else if artifact.kind === 'html'}<Html source={artifact.spec.source} title={artifact.title} stateKey={`${artifact.id}.${artifact.version}`} />
    {:else if artifact.kind === 'calc'}<Calc spec={artifact.spec} bind:values={calcValues} onerror={fail} />{/if}
    <details><summary>Text equivalent</summary><p class="alt">{artifact.text_alt}</p></details>
    <span class="sr">{artifact.text_alt}</span>
  {/if}
</div>
<style>
  .content { min-width: 0; }
  .svg { overflow: auto; }
  .svg :global(svg) { display: block; max-width: 100%; max-height: 420px; height: auto; margin: auto; color: var(--fg); }
  details { margin-top: 14px; font: 10px/1.6 var(--mono); color: var(--fg-3); }
  summary { cursor: pointer; padding: 6px 0; }
  .alt { white-space: pre-wrap; color: var(--fg-2); font: 12px/1.7 var(--mono); overflow-wrap: anywhere; }
  .notice { font: 11px var(--mono); color: var(--fg-3); }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
</style>
