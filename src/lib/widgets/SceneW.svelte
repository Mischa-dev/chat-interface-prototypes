<script lang="ts">
  import SceneCanvas from '../scenes/SceneCanvas.svelte';
  import Icon from '../ui/Icon.svelte';
  import { scenes } from '../scenes/scenes';
  import { rice } from '../core/rice.svelte';
  import { ui } from '../ui/ui.svelte';
  const i = $derived(scenes.findIndex((s) => s.id === rice.r.scene));
  const go = (d: number) => rice.set('scene', scenes[(i + d + scenes.length) % scenes.length].id);
</script>
<div class="w sc">
  <button type="button" class="thumb" aria-label="Open scene picker" onclick={() => (ui.scenes = true)}>{#key rice.r.scene}<SceneCanvas id={rice.r.scene} thumb animate={false} seed={7} />{/key}</button>
  <div class="row">
    <button type="button" class="w-btn" aria-label="Previous scene" onclick={() => go(-1)}><Icon name="left" size={14} /></button>
    <span class="nm">{rice.scene.name.toLowerCase()}</span>
    <button type="button" class="w-btn" aria-label="Next scene" onclick={() => go(1)}><Icon name="right" size={14} /></button>
  </div>
  <label class="vis"><span>veil</span><input type="range" min="0" max="0.94" step="0.01" value={rice.r.dim} oninput={(e) => rice.set('dim', +e.currentTarget.value)} /></label>
</div>
<style>
  .sc { padding: 10px; gap: 8px; }
  .thumb { position: relative; flex: 1; min-height: 60px; border-radius: 4px; overflow: hidden; }
  .row { display: flex; align-items: center; gap: 6px; }
  .nm { flex: 1; text-align: center; font: 12px var(--mono); }
  .vis { display: flex; align-items: center; gap: 8px; font: 11px var(--mono); color: var(--fg-3); }
  .vis input { flex: 1; accent-color: var(--accent); }
</style>
