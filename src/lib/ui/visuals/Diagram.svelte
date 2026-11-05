<script module lang="ts">
  // Mermaid has shared configuration; serialize renders across cards and expanded sheets.
  let queue: Promise<unknown> = Promise.resolve();
  let counter = 0;
</script>
<script lang="ts">
  import { onMount } from 'svelte';
  import { palette } from './theme';
  import { validateDiagram } from './safety';
  let { source, onerror }: { source: string; onerror: (error: string) => void } = $props();
  let host: HTMLDivElement;
  let theme = $state(0);
  onMount(() => {
    const observer = new MutationObserver(() => theme++);
    observer.observe(document.documentElement, { attributes: true }); observer.observe(document.body, { attributes: true });
    if (host.closest('.app')) observer.observe(host.closest('.app')!, { attributes: true });
    return () => observer.disconnect();
  });
  $effect(() => {
    const text = source; void theme;
    let cancelled = false;
    queue = queue.catch(() => {}).then(async () => {
      let id = '';
      try {
        validateDiagram(text);
        const [{ default: mermaid }, { default: purify }] = await Promise.all([import('mermaid'), import('dompurify')]);
        if (cancelled) return;
        const p = palette(host);
        mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', htmlLabels: false, theme: 'base', suppressErrorRendering: true,
          maxTextSize: 30_000, maxEdges: 250, flowchart: { htmlLabels: false, useMaxWidth: true },
          themeVariables: { fontFamily: p.font, primaryColor: p.bg, primaryTextColor: p.fg, primaryBorderColor: p.accent, lineColor: p.muted, secondaryColor: p.bg, tertiaryColor: p.bg, mainBkg: p.bg, nodeBorder: p.accent, textColor: p.fg, edgeLabelBackground: p.bg, clusterBkg: p.bg, clusterBorder: p.line } });
        id = `nook-diagram-${++counter}`;
        const { svg } = await mermaid.render(id, text);
        if (cancelled) return;
        const safe = purify.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true }, ADD_TAGS: ['style'], FORBID_TAGS: ['foreignObject', 'a', 'image'], FORBID_ATTR: ['href', 'xlink:href'] });
        const doc = new DOMParser().parseFromString(safe, 'image/svg+xml');
        // Preserve Mermaid's internal style rules, reject CSS that could load anything.
        for (const el of doc.querySelectorAll('*')) {
          if (el.localName === 'style' && /url\s*\(|@import|@font-face|\\/i.test((el.textContent ?? '').replace(/url\(["']?#[\w-]+["']?\)/g, ''))) el.remove();
          for (const attr of [...el.attributes]) {
            if (/url\s*\(|\\|@import/i.test(attr.value.replace(/url\(["']?#[\w-]+["']?\)/g, ''))) el.removeAttribute(attr.name);
          }
        }
        host.replaceChildren(document.importNode(doc.documentElement, true));
        host.dataset.ready = 'true';
      } catch (e) { if (!cancelled) onerror((e as Error).message); }
      finally { if (id) document.getElementById(`d${id}`)?.remove(); }
    });
    return () => { cancelled = true; };
  });
</script>
<div class="diagram" bind:this={host} aria-hidden="true"></div>
<style>
  .diagram { width: 100%; overflow: auto; min-height: 100px; }
  .diagram :global(svg) { display: block; width: 100%; max-height: 420px; height: auto; margin: auto; }
</style>
