<script lang="ts">
  import { onMount } from 'svelte';
  import { sceneById } from './scenes';

  let {
    id,
    speed = 1,
    detail = 'fine',
    animate = true,
    seed = 7,
    thumb = false
  }: { id: string; speed?: number; detail?: 'chunky' | 'fine' | 'crisp'; animate?: boolean; seed?: number; thumb?: boolean } = $props();

  let canvas: HTMLCanvasElement;
  let host: HTMLDivElement;
  const def = $derived(sceneById(id));

  onMount(() => {
    const ctx = canvas.getContext('2d', { alpha: true })!;
    let run: ReturnType<typeof def.setup> | null = null;
    let raf = 0, time = 8 + (seed % 5), prev = 0, acc = 0, visible = true;

    const build = () => {
      const r = host.getBoundingClientRect();
      const aspect = Math.max(0.3, (r.width || 16) / (r.height || 9));
      const kind = def.kind;
      // pixel scenes target a constant on-screen pixel size, so phones and desktops look alike
      const px = thumb ? Math.max(1.5, (r.height || 60) / 64) : detail === 'chunky' ? 6 : detail === 'crisp' ? 2.5 : 4;
      const H = kind === 'smooth' ? 54 : Math.max(48, Math.min(360, Math.round((r.height || 600) / px)));
      const W = Math.max(8, Math.round(H * aspect));
      canvas.width = W; canvas.height = H;
      ctx.imageSmoothingEnabled = false;
      run = def.setup({ ctx, w: W, h: H, seed });
      ctx.clearRect(0, 0, W, H);
      run.frame(time);
    };

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (!prev) prev = now;
      const dt = Math.min(0.1, (now - prev) / 1000);
      prev = now;
      if (!animate || !visible || !run || def.fps === 0) return;
      acc += dt;
      time += dt * speed;
      if (acc < 1 / def.fps) return;
      acc = 0;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      run.frame(time);
    };

    let rt = 0;
    const ro = new ResizeObserver(() => { clearTimeout(rt); rt = window.setTimeout(build, run ? 120 : 0); });
    ro.observe(host);
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
    io.observe(host);
    const vis = () => (visible = !document.hidden);
    document.addEventListener('visibilitychange', vis);
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); document.removeEventListener('visibilitychange', vis); clearTimeout(rt); };
  });
</script>

<div class="scene" bind:this={host} style:background={def.base} data-kind={def.kind} aria-hidden="true">
  <canvas bind:this={canvas}></canvas>
</div>

<style>
  .scene { position: absolute; inset: 0; overflow: hidden; }
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
  .scene[data-kind='pixel'] canvas { image-rendering: pixelated; image-rendering: crisp-edges; image-rendering: pixelated; }
</style>
