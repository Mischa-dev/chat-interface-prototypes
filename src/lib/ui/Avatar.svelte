<script lang="ts">
  import { pixelAvatar } from '../core/avatar';
  import type { AvatarSpec } from '../core/types';
  let { spec, size = 32, ring = false, status }: { spec: AvatarSpec; size?: number; ring?: boolean; status?: 'online' | 'idle' | 'busy' } = $props();
  const src = $derived(spec.kind === 'pixel' ? pixelAvatar(spec.seed, spec.hue) : spec.kind === 'image' ? spec.src : '');
</script>

<span class="av" class:ring style:--s="{size}px" data-kind={spec.kind}>
  {#if spec.kind === 'glyph'}
    <span class="glyph" style:--h={spec.hue}>{spec.ch}</span>
  {:else}
    <img {src} alt="" draggable="false" />
  {/if}
  {#if status}<i class="dot" data-s={status}></i>{/if}
</span>

<style>
  .av { position: relative; display: inline-block; width: var(--s); height: var(--s); flex: none; }
  img, .glyph { width: 100%; height: 100%; border-radius: calc(var(--s) * 0.32); display: block; object-fit: cover; }
  .av[data-kind='pixel'] img { image-rendering: pixelated; }
  .glyph { display: grid; place-items: center; border-radius: 50%; color: rgb(255 255 255 / 0.95); font: 500 calc(var(--s) * 0.42)/1 var(--font-ui, system-ui); letter-spacing: -0.01em; background: linear-gradient(150deg, hsl(var(--h) 30% 58%), hsl(calc(var(--h) + 24) 26% 38%)); }
  .av[data-kind='image'] img { border-radius: 50%; }
  .ring .glyph, .ring img { box-shadow: 0 0 0 2px var(--ink, #111), 0 0 0 3.5px color-mix(in srgb, var(--accent) 70%, transparent); }
  .dot { position: absolute; right: -2px; bottom: -2px; width: max(8px, calc(var(--s) * 0.28)); height: max(8px, calc(var(--s) * 0.28)); border-radius: 50%; border: 2px solid var(--ink, #111); background: #9aa0a6; }
  .dot[data-s='online'] { background: #4ade80; }
  .dot[data-s='busy'] { background: #f59e0b; }
</style>
