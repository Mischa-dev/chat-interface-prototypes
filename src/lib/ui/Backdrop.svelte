<!-- Scene + veil. Scenes crossfade on change; the veil keeps text readable. -->
<script lang="ts">
  import SceneCanvas from '../scenes/SceneCanvas.svelte';
  import { rice } from '../core/rice.svelte';
  import { fade } from '../core/motion';

  let { dim, blur, reading = false }: { dim: number; blur: number; reading?: boolean } = $props();
  // reduced motion (OS or in-app) shows a still frame of the scene
  const animate = $derived(rice.motion !== 'off' && !rice.systemReduce && rice.r.sceneSpeed > 0);
</script>

<div class="backdrop" class:reading aria-hidden="true" style:--rd={Math.min(1, dim * 2.2)} style:--d={dim}>
  {#key rice.r.scene + rice.r.detail}
    <div class="layer" in:fade={{ ms: 320 }} out:fade={{ ms: 320 }} style:filter={blur ? `blur(${blur}px)` : null} style:inset={blur ? `-${blur * 2}px` : null}>
      <SceneCanvas id={rice.r.scene} detail={rice.r.detail} speed={rice.r.sceneSpeed * (rice.motion === 'calm' ? 0.5 : 1)} {animate} />
    </div>
  {/key}
  <div class="veil" style:--d={dim}></div>
  <div class="floor"></div>
  {#if rice.r.grain}<div class="grain"></div>{/if}
</div>

<style>
  .backdrop { position: fixed; inset: 0; z-index: 0; overflow: hidden; background: var(--ink); }
  .layer { position: absolute; inset: 0; }
  .veil { position: absolute; inset: 0; background: linear-gradient(to bottom, rgb(var(--veil) / calc(var(--d) * 0.55)) 0%, rgb(var(--veil) / var(--d)) 42%, rgb(var(--veil) / min(0.94, calc(var(--d) * 1.45))) 100%); transition: --d calc(240ms * var(--m, 1)) ease-out; }
  .layer { transition: filter calc(800ms * var(--m, 1)) var(--ease-out); }
  .backdrop > :global(.layer) { filter: saturate(0.9); }
  .backdrop.reading > :global(.layer) { filter: saturate(calc(1 - var(--rd) * 0.35)) brightness(calc(1 - var(--rd) * 0.22)); }
  .floor { position: absolute; inset: auto 0 0 0; height: 40%; background: linear-gradient(to top, rgb(var(--veil) / calc(0.35 * min(1, var(--d) * 2.5))), transparent); pointer-events: none; }
  .grain { position: absolute; inset: -50%; opacity: 0.07; mix-blend-mode: overlay; background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>"); animation: grain 1s steps(4) infinite; }
  @keyframes grain { 25% { transform: translate(-3%, 2%); } 50% { transform: translate(2%, -3%); } 75% { transform: translate(-2%, -2%); } }
</style>
