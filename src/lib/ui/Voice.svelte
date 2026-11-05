<!-- Mock voice capture: animated level meter + streaming transcript. Provider comes from the rice. -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { voiceProviders } from '../core/models';
  import { rice } from '../core/rice.svelte';

  let { ptt = false, transcript = $bindable('') }: { ptt?: boolean; transcript?: string } = $props();
  const N = 36;
  let bars = $state(Array.from({ length: N }, () => 0.1));
  let secs = $state(0);
  const prov = $derived(voiceProviders.find((v) => v.id === rice.r.voice)?.name ?? 'Voice');
  const phrases = [
    'okay so what if the scene dims a bit more while I am typing',
    'remind me to move the release to Thursday afternoon',
    'can you make the send menu feel a little springier'
  ];
  const phrase = phrases[Math.floor(Math.random() * phrases.length)].split(' ');

  onMount(() => {
    let raf = 0, t0 = performance.now(), w = 0, lastWord = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const t = (now - t0) / 1000;
      secs = Math.floor(t);
      const talking = Math.sin(t * 1.3) > -0.6;
      const level = talking ? 0.35 + 0.65 * Math.abs(Math.sin(t * 7.3) * Math.sin(t * 2.1)) : 0.06;
      bars = bars.map((b, i) => {
        const target = level * (0.35 + 0.65 * Math.abs(Math.sin(t * 9 + i * 0.7))) * (1 - Math.abs(i - N / 2) / (N * 0.75));
        return b + (Math.max(0.06, target) - b) * 0.35;
      });
      if (talking && now - lastWord > 260 && w < phrase.length) { transcript = phrase.slice(0, ++w).join(' '); lastWord = now; }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  });
</script>

<div class="voice" role="status" aria-live="polite">
  <div class="meter" aria-hidden="true">
    {#each bars as b, i (i)}<i style:transform="scaleY({b.toFixed(3)})"></i>{/each}
  </div>
  <div class="meta">
    <span class="rec"><i></i>{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</span>
    <span class="tr">{transcript || (ptt ? 'Release to insert…' : `Listening · ${prov}`)}</span>
  </div>
</div>

<style>
  .voice { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; padding: 6px 4px; animation: vin calc(380ms * var(--m, 1)) var(--ease-out); }
  @keyframes vin { from { opacity: 0; transform: scaleX(0.9); } }
  .meter { display: flex; align-items: center; gap: 3px; height: 28px; }
  .meter i { flex: 1; height: 100%; border-radius: 99px; background: linear-gradient(to top, var(--accent), color-mix(in srgb, var(--accent) 50%, white)); transform-origin: center; }
  .meta { display: flex; gap: 10px; align-items: center; font-size: 0.8em; color: var(--fg-2); min-width: 0; }
  .rec { display: inline-flex; align-items: center; gap: 6px; font-family: var(--mono); color: var(--fg-3); flex: none; }
  .rec i { width: 7px; height: 7px; border-radius: 50%; background: #ef4444; animation: blink 1.2s ease-in-out infinite; }
  @keyframes blink { 50% { opacity: 0.3; } }
  .tr { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
