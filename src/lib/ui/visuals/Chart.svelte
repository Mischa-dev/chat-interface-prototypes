<script lang="ts">
  import { onMount } from 'svelte';
  import { palette } from './theme';
  import { validateChart } from './safety';
  let { spec, onerror }: { spec: Record<string, unknown>; onerror?: (error: string) => void } = $props();
  let host: HTMLDivElement;
  let width = $state(320), theme = $state(0);
  onMount(() => {
    const resize = new ResizeObserver(([entry]) => { width = Math.max(180, Math.floor(entry.contentRect.width)); });
    resize.observe(host);
    const observer = new MutationObserver(() => theme++);
    observer.observe(document.documentElement, { attributes: true, subtree: false });
    observer.observe(document.body, { attributes: true });
    if (host.closest('.app')) observer.observe(host.closest('.app')!, { attributes: true });
    return () => { resize.disconnect(); observer.disconnect(); };
  });
  $effect(() => {
    const s = spec, w = width; void theme;
    let cancelled = false, finish: (() => void) | undefined;
    async function draw() {
      try {
        validateChart(s);
        const { default: embed } = await import('vega-embed');
        if (cancelled) return;
        const p = palette(host);
        const chart = JSON.parse(JSON.stringify(s));
        delete chart.$schema;
        // Override model sizing/theme. Child views are bounded by CSS even for composed charts.
        const chartSpec = { ...chart, width: Math.max(120, w - 70), height: 230, background: 'transparent',
          config: { font: p.font, mark: { color: p.accent }, range: { category: [p.accent, p.second, p.muted, p.quiet] },
            axis: { labelColor: p.muted, titleColor: p.muted, domainColor: p.line, tickColor: p.line, gridColor: p.line, labelFontSize: 10, titleFontSize: 11 },
            legend: { labelColor: p.muted, titleColor: p.muted }, title: { color: p.fg }, view: { stroke: null }, text: { color: p.fg } } };
        const target = document.createElement('div');
        const blocked = async (): Promise<never> => { throw new Error('External chart loading is disabled'); };
        const result = await embed(target, chartSpec as Parameters<typeof embed>[1], { mode: 'vega-lite', renderer: 'svg', actions: false, tooltip: false, ast: true, defaultStyle: false,
          loader: { load: blocked, sanitize: blocked, http: blocked, file: blocked } });
        if (cancelled) { result.finalize(); return; }
        finish = () => result.finalize();
        host.replaceChildren(target);
        host.dataset.ready = 'true';
      } catch (e) { if (!cancelled) onerror?.((e as Error).message); }
    }
    void draw();
    return () => { cancelled = true; finish?.(); };
  });
</script>
<div class="chart" bind:this={host} aria-hidden="true"></div>
<style>
  .chart { width: 100%; min-width: 0; min-height: 240px; overflow: auto; }
  .chart :global(svg) { display: block; max-width: 100%; height: auto; }
</style>
