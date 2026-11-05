<!-- Scene preview mode: chrome fades away, arrow/swipe through scenes live, Enter keeps, Esc reverts. -->
<script lang="ts">
  import { onMount } from 'svelte';
  import Icon from './Icon.svelte';
  import SceneCanvas from '../scenes/SceneCanvas.svelte';
  import { scenes } from '../scenes/scenes';
  import { rice } from '../core/rice.svelte';
  import { rise } from '../core/motion';
  import { haptic } from '../core/util';
  import { ui } from './ui.svelte';
  import { trap } from './trap';

  const original = rice.r.scene;
  let idx = $state(Math.max(0, scenes.findIndex((s) => s.id === original)));
  const cur = $derived(scenes[idx]);
  let strip = $state<HTMLDivElement>();

  function go(i: number) {
    idx = (i + scenes.length) % scenes.length;
    rice.r.scene = scenes[idx].id;
    haptic(6);
    strip?.querySelectorAll('button')[idx]?.scrollIntoView({ behavior: rice.motion === 'off' ? 'auto' : 'smooth', inline: 'center', block: 'nearest' });
  }
  function keep() { rice.set('scene', scenes[idx].id); ui.scenes = false; }
  function revert() { rice.r.scene = original; ui.scenes = false; }

  onMount(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      // let real controls handle their own keys (slider arrows, button Enter)
      if (t.matches?.('input') && e.key !== 'Escape') return;
      if (t.matches?.('button:not(.card)') && (e.key === 'Enter' || e.key === ' ')) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); go(idx + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); go(idx - 1); }
      else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); keep(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); revert(); }
      else return;
      e.stopPropagation();
    };
    addEventListener('keydown', key, true);
    (document.activeElement as HTMLElement | null)?.blur?.();
    queueMicrotask(() => { go(idx); strip?.querySelectorAll<HTMLElement>('button')[idx]?.focus({ preventScroll: true }); });
    return () => removeEventListener('keydown', key, true);
  });

  // swipe anywhere to flip scenes (mobile)
  let sx = 0, pid = -1;
  function down(e: PointerEvent) { if ((e.target as HTMLElement).closest('button,input,.strip')) return; pid = e.pointerId; sx = e.clientX; }
  function up(e: PointerEvent) {
    if (e.pointerId !== pid) return;
    pid = -1;
    const dx = e.clientX - sx;
    if (Math.abs(dx) > 50) go(idx + (dx < 0 ? 1 : -1));
  }
</script>

<div class="picker" use:trap aria-modal="true" role="dialog" aria-label="Choose a scene" tabindex="-1" onpointerdown={down} onpointerup={up}>
  <div class="label" in:rise={{ y: -10 }}>
    {#key cur.id}<h2 in:rise={{ y: 6 }}>{cur.name}</h2><p in:rise={{ y: 6, delay: 40 }}>{cur.blurb}</p>{/key}
  </div>

  <div class="panel surface" in:rise={{ y: 30 }}>
    <div class="strip" bind:this={strip}>
      {#each scenes as s, i (s.id)}
        <button type="button" class="card" aria-pressed={i === idx} aria-label={s.name} onclick={() => go(i)}>
          <span class="tv"><SceneCanvas id={s.id} thumb animate={i === idx && rice.motion !== 'off' && !rice.systemReduce} seed={7} /></span>
          <span class="nm">{s.name}</span>
        </button>
      {/each}
    </div>
    <div class="ctl">
      <label class="dim"><Icon name="moon" size={15} /><input type="range" min="0" max="0.9" step="0.01" value={rice.r.dim} oninput={(e) => rice.set('dim', +e.currentTarget.value)} aria-label="Dim" style:--p="{(rice.r.dim / 0.9) * 100}%" /></label>
      <span class="hint">{ui.mobile ? 'Swipe to browse' : '← → to browse · Esc to cancel'}</span>
      <button type="button" class="ghost" onclick={revert}>Cancel</button>
      <button type="button" class="use" onclick={keep}>Use scene</button>
    </div>
  </div>
</div>

<style>
  .picker { position: fixed; inset: 0; z-index: 70; display: flex; flex-direction: column; justify-content: space-between; padding: calc(24px + env(safe-area-inset-top, 0px)) 16px calc(16px + env(safe-area-inset-bottom, 0px)); outline: none; }
  .label { text-align: center; color: white; text-shadow: 0 2px 20px rgb(0 0 0 / 0.5); }
  h2 { margin: 0; font-size: 1.5em; font-weight: 650; letter-spacing: -0.01em; }
  p { margin: 4px 0 0; opacity: 0.8; font-size: 0.9em; }
  .panel { width: min(860px, 100%); margin: 0 auto; border-radius: calc(var(--r) + 8px); padding: 10px; }
  .strip { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; scroll-snap-type: x proximity; padding: 10px 4px 4px; }
  .card { flex: none; width: 128px; display: flex; flex-direction: column; gap: 6px; scroll-snap-align: center; transition: transform calc(380ms * var(--m, 1)) var(--spring-bouncy); }
  .card:hover { transform: translateY(-3px); }
  .card[aria-pressed='true'] { transform: none; }
  .tv { position: relative; aspect-ratio: 16 / 10; border-radius: var(--r-md); overflow: hidden; box-shadow: 0 0 0 1px var(--line); transition: box-shadow var(--t2); }
  .card[aria-pressed='true'] .tv { box-shadow: 0 0 0 2px var(--accent), 0 10px 24px -10px rgb(0 0 0 / 0.6); }
  .nm { font-size: 0.76em; color: var(--fg-2); text-align: center; }
  .card[aria-pressed='true'] .nm { color: var(--fg); font-weight: 600; }
  .ctl { display: flex; align-items: center; gap: 10px; padding: 10px 6px 2px; }
  .dim { display: flex; align-items: center; gap: 8px; color: var(--fg-3); flex: 1; min-width: 0; max-width: 220px; }
  .dim input { flex: 1; width: 100%; min-width: 0; -webkit-appearance: none; appearance: none; height: 20px; background: transparent; }
  .dim input::-webkit-slider-runnable-track { height: 5px; border-radius: 99px; background: linear-gradient(to right, var(--accent) var(--p), var(--hl-2) var(--p)); }
  .dim input::-webkit-slider-thumb { -webkit-appearance: none; width: 16px; height: 16px; margin-top: -5.5px; border-radius: 50%; background: white; box-shadow: 0 1px 3px rgb(0 0 0 / 0.4); }
  .hint { flex: 1; text-align: center; font-size: 0.76em; color: var(--fg-3); }
  .ghost, .use { flex: none; height: 40px; padding: 0 16px; border-radius: 99px; font-size: 14px; font-weight: 600; }
  .ghost { background: var(--hl); }
  .use { background: var(--fg); color: var(--ink); }
  @media (max-width: 720px) { .hint { display: none; } }
</style>
