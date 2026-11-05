<script lang="ts">
  import Icon from '../ui/Icon.svelte';
  import { snapshot } from '../scenes/snapshot';
  const tracks = [{ t: 'Stardew Lullaby', a: 'pixel orchestra', len: 214 }, { t: 'Rain on the Cabin', a: 'lofi nook', len: 187 }, { t: 'Aurora Drift', a: 'north & co', len: 241 }];
  let i = $state(0), playing = $state(true), at = $state(42);
  $effect(() => {
    const id = setInterval(() => { if (!playing) return; at += 1; if (at >= tracks[i].len) { i = (i + 1) % tracks.length; at = 0; } }, 1000);
    return () => clearInterval(id);
  });
  const tr = $derived(tracks[i]);
  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const art = $derived(snapshot(['sakura', 'rain', 'aurora'][i], 9, 48, 48));
</script>
<div class="mu">
  <img src={art} alt="" />
  <div class="info"><b>{tr.t.toLowerCase()}</b><span>{tr.a}</span>
    <div class="w-meter"><i style:width="{(at / tr.len) * 100}%"></i></div>
    <div class="row"><small>{fmt(at)}</small><span class="ctl"><button type="button" aria-label="Previous" onclick={() => { i = (i + tracks.length - 1) % tracks.length; at = 0; }}><Icon name="left" size={13} /></button><button type="button" aria-label={playing ? 'Pause' : 'Play'} onclick={() => (playing = !playing)}><Icon name={playing ? 'pause' : 'play'} size={13} /></button><button type="button" aria-label="Next" onclick={() => { i = (i + 1) % tracks.length; at = 0; }}><Icon name="right" size={13} /></button></span><small>{fmt(tr.len)}</small></div>
  </div>
</div>
<style>
  .mu { height: 100%; display: flex; gap: 12px; align-items: center; padding: 10px 12px; }
  img { width: 56px; height: 56px; image-rendering: pixelated; border-radius: 4px; flex: none; }
  .info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
  b { font-size: 13px; font-weight: 550; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .info > span { font: 11px var(--mono); color: var(--fg-3); margin-bottom: 4px; }
  .row { display: flex; align-items: center; justify-content: space-between; } small { font: 10.5px var(--mono); color: var(--fg-3); }
  .ctl { display: flex; gap: 2px; } .ctl button { display: grid; place-items: center; width: 24px; height: 24px; border-radius: 4px; color: var(--fg-2); } .ctl button:hover { background: var(--hl); }
</style>
