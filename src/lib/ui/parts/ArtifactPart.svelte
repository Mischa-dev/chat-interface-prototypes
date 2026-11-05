<script lang="ts">
  import type { PartProps } from './registry';
  import type { Artifact } from '../visuals/schema';
  import Content from '../visuals/Content.svelte';
  let { part }: PartProps = $props();
  let artifact = $state<Artifact | null>(null), failure = $state('');
  let calcValues = $state<Record<string, number>>({});
  let dialog: HTMLDialogElement;
  let expanded = $state(false);
  const title = $derived(artifact?.title ?? String(part.title ?? 'Visual'));
  $effect(() => {
    const id = String(part.artifactId), version = Number(part.version);
    const controller = new AbortController();
    artifact = null; failure = '';
    void fetch(`/api/artifacts/${encodeURIComponent(id)}?version=${version}`, { signal: controller.signal })
      .then(async r => { if (!r.ok) throw new Error('Could not load visual'); return await r.json() as Artifact; })
      .then(a => { if (!controller.signal.aborted) { calcValues = a.kind === 'calc' ? Object.fromEntries(a.spec.inputs.map(i => [i.name, i.default])) : {}; artifact = a; } })
      .catch(e => { if (!controller.signal.aborted) failure = (e as Error).message; });
    return () => controller.abort();
  });
  function expand() { expanded = true; dialog.showModal(); }
</script>
<section onpointerdown={e => e.stopPropagation()} onpointermove={e => e.stopPropagation()} onpointerup={e => e.stopPropagation()} class="artifact" data-artifact-id={String(part.artifactId)} aria-label={title}>
  <header><div><span class="kind">{String(part.kind)} <span class="version">/ v{String(part.version)}</span></span><h3>{title}</h3></div><button type="button" class="expand" onclick={expand} aria-label="Expand {title}"><span aria-hidden="true">⤢</span><span class="word">Expand</span></button></header>
  <div class="body">
    {#if artifact}{#if expanded && artifact.kind === 'html'}<p class="status">Open in expanded view</p>{:else}<Content {artifact} bind:calcValues />{/if}{:else}<p class="status" role="status">{failure || 'Loading visual…'}</p>{/if}
  </div>
</section>
<dialog bind:this={dialog} onclose={() => { expanded = false; }} aria-label={title}>
  <div class="sheet"><header><div><span class="kind">{String(part.kind)} / v{String(part.version)}</span><h3>{title}</h3></div><button type="button" class="close" onclick={() => dialog.close()} aria-label="Close visual">Close <span aria-hidden="true">×</span></button></header>
    <div class="sheet-body">{#if expanded && artifact}<Content {artifact} bind:calcValues />{:else if failure}<p>{failure}</p>{/if}</div>
  </div>
</dialog>
<style>
  .artifact { min-width: 0; max-width: 100%; border: 1px solid var(--line); border-radius: 8px; background: color-mix(in srgb, var(--ink) 80%, transparent); overflow: hidden; margin: 12px 0; }
  header { display: flex; gap: 12px; align-items: center; justify-content: space-between; padding: 14px 16px; border-bottom: 1px solid var(--line); }
  header > div { min-width: 0; }
  .kind { font: 10px var(--mono); color: var(--accent); }
  .version { color: var(--fg-3); }
  h3 { font: 500 13px/1.5 var(--mono); color: var(--fg); margin: 5px 0 0; overflow-wrap: anywhere; }
  button { display: flex; align-items: center; gap: 7px; flex: none; color: var(--fg-2); background: none; border: 1px solid var(--line); border-radius: 4px; min-height: 36px; padding: 5px 10px; font: 10px var(--mono); cursor: pointer; }
  button:hover { color: var(--accent); border-color: var(--accent); }
  .expand > span:first-child { font-size: 18px; }
  .body { padding: 16px; min-width: 0; }
  .status { font: 11px var(--mono); color: var(--fg-3); }
  dialog { color: var(--fg); background: var(--ink); border: 1px solid var(--line); border-radius: 10px; width: min(1080px, calc(100vw - 64px)); max-width: none; max-height: calc(100dvh - 64px); padding: 0; }
  dialog::backdrop { background: #0009; backdrop-filter: blur(8px); }
  .sheet { display: flex; flex-direction: column; max-height: calc(100dvh - 66px); }
  .sheet header { flex: none; }
  .sheet-body { padding: 24px; overflow: auto; min-height: 0; }
  @media (max-width: 600px) {
    header { padding: 12px; }
    .body { padding: 12px; max-height: 300px; overflow: auto; }
    button { min-width: 44px; min-height: 44px; justify-content: center; }
    .word { display: none; }
    dialog { width: 100vw; height: 100dvh; max-height: none; max-width: none; margin: 0; border: 0; border-radius: 0; }
    .sheet { height: 100%; max-height: none; }
    .sheet header { padding-top: max(12px, env(safe-area-inset-top)); }
    .sheet-body { padding: 18px 12px max(18px, env(safe-area-inset-bottom)); flex: 1; }
  }
</style>
