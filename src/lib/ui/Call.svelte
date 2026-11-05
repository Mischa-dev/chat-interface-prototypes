<!-- Voice call: reveals as a circle from the call button, pulses with the (mock) voice. -->
<script lang="ts">
  import { onMount } from 'svelte';
  import Icon from './Icon.svelte';
  import Avatar from './Avatar.svelte';
  import { agentById } from '../core/agents.svelte';
  import { voiceProviders } from '../core/models';
  import { rice } from '../core/rice.svelte';
  import { motionScale } from '../core/motion';
  import { ui } from './ui.svelte';
  import { trap } from './trap';

  const c = ui.call!;
  const a = agentById(c.agentId)!;
  let secs = $state(0), level = $state(0), speaking = $state(false), muted = $state(false), speaker = $state(true), captions = $state(true);
  const lines = ['Hey! Good timing, I was just finishing your calendar.', 'Want me to read you the three things that need you today?', 'Okay. First one is the print shop invoice…'];
  let line = $state('');
  const still = rice.motion === 'off' || rice.systemReduce;
  const prov = voiceProviders.find((v) => v.id === rice.r.voice)?.name ?? 'Voice';

  onMount(() => {
    let raf = 0, t0 = performance.now(), li = 0, wi = 0, lastW = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const t = (now - t0) / 1000;
      secs = Math.floor(t);
      speaking = t > 1.2 && Math.sin(t * 0.55) > -0.3;
      const target = speaking ? 0.4 + 0.6 * Math.abs(Math.sin(t * 6.1) * Math.sin(t * 2.7)) : muted ? 0 : 0.08 * Math.abs(Math.sin(t * 3));
      level += ((still ? 0 : target) - level) * 0.2;
      if (speaking && now - lastW > 230) {
        const words = lines[li % lines.length].split(' ');
        wi++; lastW = now;
        if (wi > words.length + 6) { li++; wi = 0; }
        line = words.slice(0, Math.min(wi, words.length)).join(' ');
      }
    };
    raf = requestAnimationFrame(loop);
    queueMicrotask(() => document.querySelector<HTMLElement>('.call .cb')?.focus({ preventScroll: true }));
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') end(); };
    addEventListener('keydown', key);
    return () => { cancelAnimationFrame(raf); removeEventListener('keydown', key); };
  });

  function end() { ui.call = null; }
  const R = Math.hypot(Math.max(c.from.x, innerWidth - c.from.x), Math.max(c.from.y, innerHeight - c.from.y));
  function reveal(_: Element) {
    return { duration: 620 * motionScale.v, easing: (t: number) => 1 - Math.pow(1 - t, 4), css: (t: number) => `clip-path:circle(${t * R}px at ${c.from.x}px ${c.from.y}px)` };
  }
  function hide(_: Element) {
    return { duration: 380 * motionScale.v, easing: (t: number) => t * t, css: (t: number) => `clip-path:circle(${t * R}px at ${c.from.x}px ${c.from.y}px)` };
  }
</script>

<div class="call" use:trap role="dialog" aria-modal="true" aria-label="Call with {a.name}" in:reveal out:hide style:--lv={level.toFixed(3)} style:--hue={a.hue}>
  <div class="top">
    <span class="enc"><Icon name="wave" size={14} />{prov}</span>
    <span class="time">{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</span>
  </div>
  <div class="center">
    <div class="orb">
      <i class="r r3"></i><i class="r r2"></i><i class="r r1"></i>
      <Avatar spec={a.avatar} size={132} />
    </div>
    <h2>{a.name}</h2>
    <p class="state">{muted ? 'You are muted' : speaking ? 'Speaking' : 'Listening…'}</p>
    {#if captions}<p class="cap" aria-live="polite">{line}</p>{/if}
  </div>
  <div class="ctl">
    <button type="button" class="cb" aria-pressed={muted} onclick={() => (muted = !muted)} aria-label={muted ? 'Unmute' : 'Mute'}><Icon name={muted ? 'mic-off' : 'mic'} size={22} /><small>{muted ? 'Unmute' : 'Mute'}</small></button>
    <button type="button" class="cb" aria-pressed={speaker} onclick={() => (speaker = !speaker)} aria-label="Speaker"><Icon name="speaker" size={22} /><small>Speaker</small></button>
    <button type="button" class="cb" aria-pressed={captions} onclick={() => (captions = !captions)} aria-label="Captions"><Icon name="list" size={22} /><small>Captions</small></button>
    <button type="button" class="cb end" onclick={end} aria-label="End call"><Icon name="phone-off" size={24} /><small>End</small></button>
  </div>
</div>

<style>
  .call { position: fixed; inset: 0; z-index: 100; display: flex; flex-direction: column; justify-content: space-between; padding: calc(18px + env(safe-area-inset-top, 0px)) 20px calc(28px + env(safe-area-inset-bottom, 0px)); color: white; background: radial-gradient(120% 80% at 50% 35%, hsl(var(--hue) 45% 22% / 0.75), rgb(6 5 12 / 0.9)); backdrop-filter: blur(30px) saturate(1.4); -webkit-backdrop-filter: blur(30px) saturate(1.4); }
  .top { display: flex; justify-content: space-between; font-size: 0.8em; opacity: 0.75; }
  .enc { display: inline-flex; align-items: center; gap: 6px; }
  .time { font-family: var(--mono); font-variant-numeric: tabular-nums; }
  .center { display: flex; flex-direction: column; align-items: center; text-align: center; }
  .orb { position: relative; width: 132px; height: 132px; display: grid; place-items: center; margin-bottom: 26px; }
  .orb :global(.av) { position: relative; z-index: 2; }
  .orb :global(img) { border-radius: 50% !important; }
  .r { position: absolute; inset: 0; border-radius: 50%; background: hsl(var(--hue) 80% 65%); }
  .r1 { opacity: 0.35; transform: scale(calc(1.06 + var(--lv) * 0.25)); }
  .r2 { opacity: 0.18; transform: scale(calc(1.14 + var(--lv) * 0.55)); }
  .r3 { opacity: 0.08; transform: scale(calc(1.24 + var(--lv) * 0.95)); }
  h2 { margin: 0; font-size: 1.7em; font-weight: 650; }
  .state { margin: 4px 0 0; opacity: 0.65; font-size: 0.9em; }
  .cap { margin: 22px 0 0; max-width: 32ch; min-height: 3em; font-size: 1.05em; line-height: 1.45; opacity: 0.92; }
  .ctl { display: flex; justify-content: center; gap: 18px; }
  .cb { display: flex; flex-direction: column; align-items: center; gap: 6px; color: white; }
  .cb :global(svg) { box-sizing: content-box; padding: 17px; border-radius: 50%; background: rgb(255 255 255 / 0.14); transition: background var(--t2), transform var(--t2) var(--spring-bouncy); }
  .cb:hover :global(svg) { background: rgb(255 255 255 / 0.22); }
  .cb:active :global(svg) { transform: scale(0.9); }
  .cb[aria-pressed='true'] :global(svg) { background: white; color: #111; }
  .cb small { font-size: 0.72em; opacity: 0.75; }
  .end :global(svg) { background: #ef4444; }
  .end:hover :global(svg) { background: #dc2626; }
</style>
