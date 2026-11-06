<script lang="ts">
  import Icon from './Icon.svelte';
  import Parts from './parts/Parts.svelte';
  import { reaction } from './reactions';
  import Avatar from './Avatar.svelte';
  import Thinking from './Thinking.svelte';
  import ArtifactCard from './ArtifactCard.svelte';
  import Markdown from '../core/Markdown.svelte';
  import { chat } from '../core/chat.svelte';
  import { rice, type MsgAction } from '../core/rice.svelte';
  import { agentById } from '../core/agents.svelte';
  import { modelById } from '../core/models';
  import { copyText, haptic, timeLabel, isCoarse } from '../core/util';
  import { toast } from '../core/toast.svelte';
  import { pop } from '../core/motion';
  import { ui, bus } from './ui.svelte';
  import type { Msg } from '../core/types';

  let { m, first, last, showAvatar, showName }: { m: Msg; first: boolean; last: boolean; showAvatar: boolean; showName: boolean } = $props();

  const me = $derived(m.author === 'me');
  const agent = $derived(agentById(m.author));
  const name = $derived(me ? 'You' : agent?.name ?? modelById(m.modelId ?? 'opus').short);
  const live = $derived(m.state === 'thinking' || m.state === 'streaming');
  let el = $state<HTMLElement>()!;

  // ---- actions (shared by gestures, toolbar, menu) ----------------------------
  export function act(a: MsgAction, p?: { x: number; y: number }) {
    if (a === 'none') return;
    if (a === 'copy') { copyText(m.text).then((ok) => toast(ok ? 'Copied' : 'Copy failed')); return; }
    if (a === 'reply') { chat.replyTo = m; bus.emit('focus-composer'); return; }
    if (a === 'react') { chat.react(m.id, '❤️'); burst++; return; }
    if (a === 'regenerate') { if (me) chat.editMessage(m.id, m.text); else chat.regenerate(m.id); return; }
    if (a === 'menu') {
      const r = el.querySelector('.bubble')?.getBoundingClientRect() ?? el.getBoundingClientRect();
      ui.menu = { msg: m, x: p?.x ?? r.right - 20, y: p?.y ?? r.top + 20, rect: r };
    }
  }
  let burst = $state(0);

  // ---- touch gestures: swipe, long-press, double-tap -------------------------
  let dx = $state(0), swiping = $state(false), armed = $state(false);
  let sx = 0, sy = 0, pid = -1, lp = 0, lastTap = 0, decided = false, horiz = false, moved = false;
  const TH = 64;
  const g = $derived(rice.r.gestures);
  const leftAct = $derived(g.swipeLeft), rightAct = $derived(g.swipeRight);

  function down(e: PointerEvent) {
    if (e.pointerType === 'mouse' || ui.menu) return;
    if ((e.target as HTMLElement).closest('button,a,input,textarea,pre')) return;
    if (e.clientX < 28 && g.edgeSwipe === 'sidebar') return; // edge reserved for the sidebar
    pid = e.pointerId; sx = e.clientX; sy = e.clientY; decided = false; horiz = false; moved = false;
    clearTimeout(lp);
    lp = window.setTimeout(() => { if (!moved) { haptic(14); pid = -1; act(g.longPress, { x: sx, y: sy }); } }, 430);
  }
  function move(e: PointerEvent) {
    if (e.pointerId !== pid) return;
    const ddx = e.clientX - sx, ddy = e.clientY - sy;
    if (!decided && Math.hypot(ddx, ddy) > 8) {
      moved = true; clearTimeout(lp);
      decided = true; horiz = Math.abs(ddx) > Math.abs(ddy) * 1.3;
      if (horiz && ((ddx < 0 && leftAct === 'none') || (ddx > 0 && rightAct === 'none'))) horiz = false;
      if (horiz) { swiping = true; try { el.setPointerCapture(pid); } catch { /* synthetic */ } }
    }
    if (!horiz) return;
    const raw = ddx;
    const dir = raw < 0 ? leftAct : rightAct;
    if (dir === 'none') { dx = 0; return; }
    const mag = Math.abs(raw);
    dx = Math.sign(raw) * (mag < TH ? mag : TH + Math.pow(mag - TH, 0.6));
    const now = mag >= TH;
    if (now !== armed) { armed = now; if (now) haptic(10); }
  }
  function up(e: PointerEvent) {
    if (e.pointerId !== pid) return;
    clearTimeout(lp);
    pid = -1;
    if (swiping) {
      const a = dx < 0 ? leftAct : rightAct;
      swiping = false; dx = 0;
      if (armed && e.type === 'pointerup') act(a);
      armed = false;
      return;
    }
    if (!moved && e.type === 'pointerup') {
      const now = e.timeStamp;
      if (now - lastTap < 300) { lastTap = 0; act(g.doubleTap, { x: e.clientX, y: e.clientY }); }
      else lastTap = now;
    }
  }
  function cancel(e: PointerEvent) {
    if (e.pointerId !== pid) return;
    clearTimeout(lp); pid = -1; swiping = false; armed = false; dx = 0;
  }
  function ctx(e: MouseEvent) {
    if (isCoarse()) { e.preventDefault(); return; }
    if (window.getSelection()?.toString()) return;
    e.preventDefault(); act('menu', { x: e.clientX, y: e.clientY });
  }
  const swipeLabel = (a: MsgAction) => ({ regenerate: 'Regenerate', reply: 'Reply', menu: 'Menu', copy: 'Copy', react: 'Love', none: '' })[a];
  const swipeIcon = (a: MsgAction) => ({ regenerate: 'redo', reply: 'reply', menu: 'more', copy: 'copy', react: 'smile', none: '' })[a];
</script>

{#if m.author === 'nook'}
  <details class="nook-notice"><summary>{m.text.replace(/^\[nook notice\] /, '').split('\n')[0].slice(0,130)}</summary><p>{m.text.replace(/^\[nook notice\] /, '')}</p></details>
{:else}

{#if m.author === 'system'}
  <div class="sys" role="note"><span>{m.text}</span></div>
{:else}
  <article
    bind:this={el}
    class="msg"
    class:me
    class:first
    class:last
    class:live
    class:swiping
    class:lifted={ui.menu?.msg.id === m.id && (ui.mobile || isCoarse())}
    data-author={m.author}
    style:--hue={agent?.hue ?? 250}
    aria-label="{name}{m.delivery ? ` (${m.delivery})` : ''}"
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={cancel}
    oncontextmenu={ctx}
  >
    {#if dx !== 0}
      <span class="reveal" class:armed class:left={dx > 0} aria-hidden="true" style:--p={Math.min(1, Math.abs(dx) / TH)}>
        <Icon name={swipeIcon(dx < 0 ? leftAct : rightAct)} size={18} />
        <em>{swipeLabel(dx < 0 ? leftAct : rightAct)}</em>
      </span>
    {/if}

    <div class="lane" style:transform={dx ? `translateX(${dx}px)` : null}>
      <div class="gut" aria-hidden="true">{#if first}<b>{me ? 'you' : name.toLowerCase()}</b><time>{timeLabel(m.at)}</time>{/if}</div>
      {#if showAvatar}
        <div class="avcol">{#if first && agent}<button type="button" class="avbtn" aria-label="Open {agent.name}'s profile" onclick={() => (ui.profile = agent.id)}><Avatar spec={agent.avatar} size={30} /></button>{:else if first && !me && !agent}<span class="botmark"><Icon name="spark" size={16} /></span>{/if}</div>
      {/if}
      <div class="col">
        {#if showName && first}
          <div class="name">{name}{#if agent}<span class="role">{agent.role}</span>{/if}</div>
        {/if}
        {#if !me}<Thinking {m} />{/if}
        {#if m.delivery}
          <span class="tag" data-d={m.delivery}><Icon name={m.delivery === 'steered' ? 'steer' : 'queue'} size={12} />{m.delivery === 'steered' ? 'Steered' : 'Sent from queue'}</span>
        {/if}
        <div class="bubble">
          {#if m.attachments?.length}
            <div class="atts">
              {#each m.attachments as a (a.id)}
                {#if a.url}<a href={a.url} target="_blank" rel="noopener noreferrer" aria-label="Download {a.name}">
                {#if a.thumb}<span class="img" style:background-image={a.thumb} title={a.name}></span>{:else}<span class="file"><Icon name="file" size={15} />{a.name}</span>{/if}</a>
                {:else if a.thumb}<span class="img" style:background-image={a.thumb} title={a.name}></span>
                {:else}<span class="file"><Icon name={a.kind === 'link' ? 'link' : 'file'} size={15} />{a.name}</span>{/if}
              {/each}
            </div>
          {/if}
          {#if m.text || live}
            {#if me}<div class="plain">{m.text}</div>
            {:else if m.state === 'thinking' && !m.text}<span class="dots" aria-label="Thinking"><i></i><i></i><i></i></span>
            {:else}<Markdown text={m.text} streaming={m.state === 'streaming'} />{/if}
          {/if}
          {#if m.error}<span class="stopped err" role="status">{m.error}</span>{:else if m.state === 'stopped'}<span class="stopped">{m.delivery === 'steered' ? 'Steered' : 'Stopped'}</span>{/if}
          {#key burst}{#if burst}<span class="burst" aria-hidden="true"><Icon name="heart" size={40} stroke={1.5} /></span>{/if}{/key}
        </div>
        {#if m.artifact}<ArtifactCard {m} />{/if}
        {#if m.parts?.length}<Parts parts={m.parts} message={m} />{/if}
        {#if m.reactions?.length}
          <div class="reacts">{#each m.reactions as r (r)}{@const rx = reaction(r)}<button type="button" in:pop={{ from: 0.2 }} onclick={() => chat.react(m.id, r)} aria-label="Remove {rx?.label ?? r} reaction" title={rx?.label}>{#if rx}<Icon name={rx.icon} size={13} />{:else}{r}{/if}</button>{/each}</div>
        {/if}
        {#if !live}
          <div class="tools" class:stamp={rice.r.timestamps}>
            {#if rice.r.timestamps}<time>{timeLabel(m.at)}</time>{/if}
            <button class="ibtn t" type="button" aria-label="Copy" title="Copy" onclick={() => act('copy')}><Icon name="copy" size={15} /></button>
            {#if me}
              <button class="ibtn t" type="button" aria-label="Edit" title="Edit" onclick={() => { ui.editing = m.id; chat.setDraft(m.text); bus.emit('edit'); }}><Icon name="edit" size={15} /></button>
            {:else}
              <button class="ibtn t" type="button" aria-label="Regenerate" title="Regenerate" onclick={() => act('regenerate')}><Icon name="redo" size={15} /></button>
              <button class="ibtn t" type="button" aria-label="Reply" title="Reply" onclick={() => act('reply')}><Icon name="reply" size={15} /></button>
            {/if}
            <button class="ibtn t" type="button" aria-label="More actions" title="More" onclick={(e) => act('menu', { x: e.clientX, y: e.clientY })}><Icon name="more" size={15} stroke={2.6} /></button>
          </div>
        {/if}
      </div>
    </div>
  </article>
{/if}

{/if}

<style>
  .nook-notice{font-size:12px;color:var(--fg-3);margin:16px auto;max-width:680px;padding:0 18px;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.5}

  .msg { position: relative; touch-action: pan-y; -webkit-user-select: text; user-select: text; -webkit-touch-callout: none; }
  .msg { margin-top: 8px; }
  .msg.first { margin-top: calc(var(--gap) * 2); }
  .lane { display: flex; gap: 10px; transition: transform calc(380ms * var(--m, 1)) var(--spring-bouncy); }
  .swiping .lane { transition: none; }
  .me .lane { flex-direction: row-reverse; }
  :global([data-side='left']) .me .lane { flex-direction: row; }
  .col { min-width: 0; max-width: 100%; display: flex; flex-direction: column; align-items: flex-start; }
  .me .col { align-items: flex-end; max-width: min(82%, 560px); }
  :global([data-side='left']) .me .col { align-items: flex-start; }
  .avcol { width: 30px; flex: none; }
  .avbtn { display: block; border-radius: 10px; transition: transform var(--t2) var(--ease-out); }
  .avbtn:hover { transform: scale(1.08) rotate(-3deg); }
  .botmark { display: grid; place-items: center; width: 30px; height: 30px; border-radius: 10px; color: var(--accent); background: color-mix(in srgb, var(--accent) 14%, transparent); }
  .name { display: flex; align-items: baseline; gap: 8px; font-size: 0.8em; font-weight: 650; color: hsl(var(--hue) 70% 72%); margin: 0 0 3px 2px; }
  :global(.app[data-mode='light']) .name { color: hsl(var(--hue) 55% 40%); }
  .role { font-weight: 450; color: var(--fg-3); }
  .bubble { position: relative; max-width: 100%; }
  .plain { white-space: pre-wrap; overflow-wrap: anywhere; }
  .tag { display: inline-flex; align-items: center; gap: 4px; font-size: 0.72em; font-weight: 600; color: var(--accent); margin: 0 4px 4px; letter-spacing: 0.01em; }
  .stopped { display: inline-block; margin-top: 4px; font-size: 0.75em; color: var(--fg-3); font-style: italic; }
  .stopped.err { font-style: normal; color: color-mix(in srgb, var(--danger) 80%, var(--fg-2)); }
  .dots { display: inline-flex; gap: 4px; padding: 6px 0; }
  .dots i { width: 6px; height: 6px; border-radius: 50%; background: var(--fg-3); animation: dot 1.2s ease-in-out infinite; }
  .dots i:nth-child(2) { animation-delay: 0.15s; } .dots i:nth-child(3) { animation-delay: 0.3s; }
  @keyframes dot { 0%, 60%, 100% { transform: translateY(0); opacity: 0.5; } 30% { transform: translateY(-4px); opacity: 1; } }

  .atts { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-bottom: 6px; }
  .atts a { display: flex; color: inherit; text-decoration: none; }
  .me .atts { justify-content: flex-end; }
  .img { width: 132px; height: 96px; border-radius: var(--r-md); background-size: cover; background-position: center; image-rendering: pixelated; box-shadow: 0 0 0 1px var(--line); }
  .file { display: inline-flex; align-items: center; gap: 6px; padding: 6px 10px; border-radius: var(--r-sm); background: var(--hl); font-size: 0.84em; }

  .reacts { display: flex; gap: 4px; margin-top: 4px; }
  .reacts button { display: inline-grid; place-items: center; color: var(--fg-2); min-height: 24px; padding: 2px 8px; border-radius: 99px; background: var(--surf); border: 1px solid var(--surf-line); font-size: 0.85em; backdrop-filter: var(--fx); transition: transform var(--t2) var(--ease-out); }
  .reacts button:hover { transform: scale(1.12); }
  .burst { position: absolute; left: 50%; top: 50%; color: var(--accent); display: grid; pointer-events: none; animation: burst calc(700ms * var(--m, 1)) var(--ease-out) forwards; }
  @keyframes burst { 0% { transform: translate(-50%, -50%) scale(0.2); opacity: 0; } 30% { transform: translate(-50%, -50%) scale(1.25); opacity: 1; } 60% { transform: translate(-50%, -50%) scale(0.95); } 100% { transform: translate(-50%, -90%) scale(1); opacity: 0; } }

  .tools { position: absolute; top: 100%; z-index: 3; display: flex; align-items: center; gap: 0; height: 28px; margin: 0 -6px; opacity: 0; transition: opacity var(--t2); }
  .me .tools { right: 6px; }
  .col { position: relative; }
  .msg:not(.last) .tools { top: calc(100% - 6px); padding: 0 4px; border-radius: 10px; background: var(--surf-2); border: 1px solid var(--surf-line); box-shadow: var(--shadow); }
  @media not (pointer: coarse) { .msg.last:not(.me) { margin-bottom: 10px; } }
  .tools time { font-size: 0.72em; color: var(--fg-3); padding: 0 6px; font-variant-numeric: tabular-nums; }
  .msg:hover .tools, .tools:focus-within { opacity: 1; }
  .msg.last:not(.me) .tools { opacity: 0.75; }
  .tools.stamp { opacity: 0.8; }
  .ibtn.t { width: 28px; height: 28px; border-radius: 8px; }
  @media (pointer: coarse) { .tools { display: none; } .tools.stamp { display: flex; opacity: 0.8; } .tools.stamp .ibtn { display: none; } }

  .reveal { position: absolute; top: 50%; right: 6px; z-index: 0; display: grid; place-items: center; width: 34px; height: 34px; border-radius: 50%; overflow: visible; color: var(--fg-2); background: var(--hl-2); transform: translateY(-50%) scale(calc(0.4 + var(--p) * 0.6)); opacity: var(--p); transition: background var(--t1), color var(--t1); }
  .reveal em { position: absolute; top: calc(100% + 4px); font-style: normal; font-size: 11px; font-weight: 600; color: var(--fg-2); white-space: nowrap; }
  .reveal.armed em { color: var(--accent); }
  .reveal.left { right: auto; left: 6px; }
  .msg.lifted .lane { opacity: 0; transition: opacity 120ms; }
  .reveal.armed { background: var(--accent); color: var(--accent-fg); }

  .gut { display: none; }
  .sys { display: flex; align-items: center; gap: 12px; margin: calc(var(--gap) * 2) 0; font-size: 0.74em; color: var(--fg-3); letter-spacing: 0.02em; }
  .sys::before, .sys::after { content: ''; flex: 1; height: 1px; background: var(--line); }
</style>
