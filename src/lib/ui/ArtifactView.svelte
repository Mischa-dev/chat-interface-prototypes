<!-- Live "artifacts" the model builds. Each kind is a tiny self-contained app. -->
<script lang="ts">
  import { onMount } from 'svelte';
  import Icon from './Icon.svelte';
  import { chat } from '../core/chat.svelte';
  import { rice } from '../core/rice.svelte';
  import { copyText } from '../core/util';
  import { toast } from '../core/toast.svelte';
  import { rise } from '../core/motion';
  import { ui } from './ui.svelte';
  import { timerFor, listFor, secondsLeft, toggleTimer, resetTimer } from '../core/artifacts.svelte';

  const msg = $derived(chat.active.messages.find((m) => m.id === ui.artifact));
  const a = $derived(msg?.artifact);

  // palette: sample the live scene canvas
  let swatches = $state<string[]>([]);
  onMount(() => {
    const c = document.querySelector<HTMLCanvasElement>('.backdrop canvas');
    if (!c) { swatches = ['#1b1736', '#46295f', '#a4475f', '#f2955c', '#f8c27a', '#86b07a']; return; }
    const ctx = c.getContext('2d')!;
    const out = new Set<string>();
    for (let i = 0; i < 9; i++) {
      const y = Math.floor((c.height - 1) * (i / 8));
      const d = ctx.getImageData(Math.floor(c.width * (0.2 + (i % 3) * 0.3)), y, 1, 1).data;
      out.add('#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join(''));
    }
    swatches = [...out].slice(0, 8);
  });

  // timer + checklist state lives in core/artifacts so it survives closing the view
  const aid = ui.artifact ?? '';
  const kind = chat.active.messages.find((m) => m.id === aid)?.artifact?.kind;
  const tstate = kind === 'timer' ? timerFor(aid) : null;
  const items = kind === 'checklist' ? listFor(aid) : [];
  let now = $state(Date.now());
  $effect(() => {
    if (!tstate?.endAt) return;
    const id = setInterval(() => {
      now = Date.now();
      if (tstate.endAt && now >= tstate.endAt) { tstate.endAt = null; tstate.remaining = 0; toast('Focus session done'); }
    }, 250);
    return () => clearInterval(id);
  });
  const left = $derived(tstate ? secondsLeft(tstate, now) : 0);
  const running = $derived(!!tstate?.endAt);
  const frac = $derived(tstate ? left / tstate.total : 0);
  const done = $derived(items.filter((i) => i.d).length);
</script>

{#if a}
  <div class="av">
    <header>
      <h2>{a.title}</h2>
      <button class="ibtn" type="button" aria-label="Close artifact" onclick={() => (ui.artifact = null)}><Icon name="x" /></button>
    </header>
    <div class="stage">
      {#if a.kind === 'palette'}
        <div class="pal">
          {#each swatches as s, i (s + i)}
            <button type="button" class="sw" style:background={s} in:rise={{ delay: i * 45, y: 16 }} onclick={() => copyText(s).then(() => toast(`Copied ${s}`))}>
              <span>{s}</span>
            </button>
          {/each}
        </div>
        <p class="note">Sampled from <b>{rice.scene.name}</b>. Click to copy.</p>
      {:else if a.kind === 'timer'}
        <div class="timer">
          <svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52" class="track" /><circle cx="60" cy="60" r="52" class="prog" pathLength="1" style:stroke-dashoffset={1 - frac} /></svg>
          <div class="num">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</div>
        </div>
        <div class="tctl">
          <button type="button" class="big" onclick={() => { if (tstate) { toggleTimer(tstate); now = Date.now(); } }}><Icon name={running ? 'pause' : 'play'} size={18} />{running ? 'Pause' : 'Start'}</button>
          <button type="button" class="ghost" onclick={() => { if (tstate) resetTimer(tstate); }}>Reset</button>
        </div>
      {:else}
        <div class="prog2"><span style:transform="scaleX({done / items.length})"></span></div>
        <p class="note">{done} of {items.length} done</p>
        <ul class="cl">
          {#each items as it, i (it.t)}
            <li in:rise={{ delay: i * 50 }}>
              <label class:d={it.d}><input type="checkbox" bind:checked={it.d} /><span class="box"><Icon name="check" size={13} stroke={3} /></span>{it.t}</label>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  </div>
{/if}

<style>
  .av { display: flex; flex-direction: column; height: 100%; min-height: 0; }
  header { display: flex; align-items: center; gap: 10px; padding: 12px 10px 12px 18px; border-bottom: 1px solid var(--line); }
  h2 { flex: 1; margin: 0; font-size: var(--t-title); font-weight: 650; letter-spacing: -0.015em; }
  .stage { flex: 1; overflow: auto; padding: 22px 18px; display: flex; flex-direction: column; align-items: center; }
  .pal { display: grid; grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); gap: 10px; width: 100%; }
  .sw { height: 110px; border-radius: var(--r-md); display: flex; align-items: flex-end; padding: 8px; box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.08), 0 8px 20px -10px rgb(0 0 0 / 0.5); transition: transform var(--t2) var(--spring-bouncy); }
  .sw:hover { transform: translateY(-4px) scale(1.03); }
  .sw span { font: 600 11px var(--mono); padding: 3px 6px; border-radius: 6px; background: rgb(0 0 0 / 0.45); color: white; }
  .note { margin: 14px 0 0; font-size: 0.82em; color: var(--fg-3); }
  .timer { position: relative; width: 220px; height: 220px; margin-top: 8px; }
  .timer svg { width: 100%; height: 100%; transform: rotate(-90deg); }
  .track { fill: none; stroke: var(--hl-2); stroke-width: 6; }
  .prog { fill: none; stroke: var(--accent); stroke-width: 6; stroke-linecap: round; stroke-dasharray: 1; transition: stroke-dashoffset 1s linear; }
  .num { position: absolute; inset: 0; display: grid; place-items: center; font: 600 46px var(--mono); font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }
  .tctl { display: flex; gap: 10px; margin-top: 22px; }
  .big { display: inline-flex; align-items: center; gap: 8px; height: 44px; padding: 0 22px; border-radius: 999px; background: var(--accent); color: var(--accent-fg); font-weight: 600; transition: transform var(--t2) var(--ease-out); }
  .big:active { transform: scale(0.95); }
  .ghost { height: 44px; padding: 0 18px; border-radius: 999px; background: var(--hl); }
  .prog2 { width: 100%; height: 6px; border-radius: 99px; background: var(--hl-2); overflow: hidden; }
  .prog2 span { display: block; height: 100%; background: var(--fg); transform-origin: left; transition: transform var(--t3) var(--spring-bouncy); }
  .cl { list-style: none; padding: 0; margin: 14px 0 0; width: 100%; display: flex; flex-direction: column; }
  .cl label { display: flex; align-items: center; gap: 14px; min-height: 52px; padding: 0 4px; border-bottom: 1px solid var(--line); cursor: pointer; font-size: var(--t-label); transition: color var(--t2); }
  .cl input { position: absolute; opacity: 0; pointer-events: none; }
  .box { display: grid; place-items: center; width: 20px; height: 20px; border-radius: 6px; flex: none; border: 1.5px solid var(--line-2); color: transparent; transition: all var(--t2) var(--spring-bouncy); }
  .d .box { background: var(--fg); border-color: var(--fg); color: var(--ink); }
  .d { color: var(--fg-3); text-decoration: line-through; }
  .cl label:has(input:focus-visible) { outline: 2px solid var(--accent); }
</style>
