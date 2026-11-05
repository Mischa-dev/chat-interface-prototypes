<script lang="ts">
  import { onMount, tick } from 'svelte';
  import Icon from './Icon.svelte';
  import SendButton from './SendButton.svelte';
  import ModelChip from './ModelChip.svelte';
  import Voice from './Voice.svelte';
  import { chat } from '../core/chat.svelte';
  import { rice } from '../core/rice.svelte';
  import { matchKey, fmtKey } from '../core/keys';
  import { pop, popOut, rise } from '../core/motion';
  import { agentById } from '../core/agents.svelte';
  import { haptic, isCoarse, uid } from '../core/util';
  import { commands, runSlash } from '../shell/commands';
  import { ui, bus } from './ui.svelte';
  import type { Effort, SendMode, Speed } from '../core/types';

  let { variant = 'pill', hints = false, prompt = '›', model = variant === 'pill' }: { variant?: 'line' | 'box' | 'pill'; hints?: boolean; prompt?: string; model?: boolean } = $props();
  let ta = $state<HTMLTextAreaElement>();
  let plusEl = $state<HTMLButtonElement>()!;
  let micEl = $state<HTMLButtonElement>();
  let transcript = $state('');
  let value = $state(chat.draft);
  let lastThread = chat.activeId;

  $effect(() => { if (chat.activeId !== lastThread) { lastThread = chat.activeId; value = chat.draft; ui.editing = null; } });
  $effect(() => { chat.setDraft(value); });
  $effect(() => { void value; fit(); });

  function fit() {
    if (!ta) return;
    ta.style.height = 'auto';
    const max = ui.mobile ? 140 : 220;
    ta.style.height = Math.min(ta.scrollHeight, max) + 'px';
    ta.style.overflowY = ta.scrollHeight > max ? 'auto' : 'hidden';
  }

  const th = $derived(chat.active);
  const placeholder = $derived(
    chat.compacting ? 'Compacting… messages will queue'
    : chat.busy ? (chat.canSteer ? 'Steer the reply…' : 'Queue a follow-up…')
    : th.kind === 'persona' ? `Message ${agentById(th.members[0])?.name ?? ''}`
    : th.kind === 'group' ? `Message ${th.title}`
    : 'Ask anything'
  );
  const empty = $derived(!value.trim() && !chat.pending.length && !(ui.voice && transcript));

  function send(mode: SendMode, o?: { effort?: Effort; speed?: Speed }) {
    let text = value;
    if (ui.voice) { text = (value ? value + ' ' : '') + transcript; ui.voice = null; transcript = ''; }
    if (ui.editing) { const id = ui.editing; if (chat.editMessage(id, text)) { ui.editing = null; value = ''; } return; }
    if (text.trim().startsWith('/')) {
      // clear the draft before running: a command like /layout remounts this composer, which reloads the draft
      const tid = chat.activeId;
      chat.drafts[tid] = '';
      if (runSlash(text)) { value = ''; sIdx = 0; return; }
      chat.drafts[tid] = text;
    }
    if (chat.send(text, mode, o)) { value = ''; haptic(10); tick().then(fit); }
    if (!isCoarse()) ta?.focus();
  }

  // ---- /slash autocomplete -------------------------------------------------
  let sIdx = $state(0);
  const sugg = $derived.by(() => {
    const v = value;
    if (!v.startsWith('/') || v.includes('\n')) return [] as { label: string; hint: string; fill: string }[];
    const m = v.match(/^\/(\w*)(?:\s+(.*))?$/);
    if (!m) return [];
    if (m[2] === undefined) return commands.filter((c) => c.slash && c.slash.startsWith(m[1].toLowerCase())).map((c) => ({ label: `/${c.slash}`, hint: c.title, fill: `/${c.slash}${c.arg ? ' ' : ''}` })).slice(0, 8);
    const c = commands.find((x) => x.slash === m[1]);
    if (!c?.arg) return [];
    return c.arg().filter((o) => !m[2] || o.l.toLowerCase().includes(m[2].toLowerCase()) || o.v.startsWith(m[2].toLowerCase())).map((o) => ({ label: o.l, hint: `/${c.slash} ${o.v}`, fill: `/${c.slash} ${o.v}` })).slice(0, 8);
  });
  $effect(() => { void sugg.length; sIdx = Math.min(sIdx, Math.max(0, sugg.length - 1)); });
  function complete(i = sIdx) { const s = sugg[i]; if (!s) return; value = s.fill; tick().then(() => { ta?.focus(); if (ta) ta.selectionStart = ta.selectionEnd = value.length; }); }

  function onkey(e: KeyboardEvent) {
    if (e.isComposing || e.defaultPrevented || ui.scenes) return;
    if (sugg.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); sIdx = (sIdx + 1) % sugg.length; return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); sIdx = (sIdx - 1 + sugg.length) % sugg.length; return; }
      if (e.key === 'Tab') { e.preventDefault(); complete(); return; }
      if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !isCoarse() && sugg[sIdx] && value.trim() !== sugg[sIdx].fill.trim()) { e.preventDefault(); const s = sugg[sIdx]; if (s.fill.endsWith(' ')) complete(); else { value = s.fill; send('steer'); } return; }
    }
    const k = rice.r.keys;
    if (matchKey(e, k.newline)) {
      e.preventDefault();
      const el = e.currentTarget as HTMLTextAreaElement;
      const s = el.selectionStart, en = el.selectionEnd;
      value = value.slice(0, s) + '\n' + value.slice(en);
      tick().then(() => { el.selectionStart = el.selectionEnd = s + 1; });
      return;
    }
    if (isCoarse() && e.key === 'Enter' && !e.metaKey && !e.ctrlKey) return; // phones: Enter = newline
    if (rice.r.shiftEnter === 'queue' && matchKey(e, k.queue)) { e.preventDefault(); send('queue'); return; }
    if (matchKey(e, k.send)) { e.preventDefault(); send(rice.r.sendDefault === 'queue' && chat.busy ? 'queue' : 'steer'); return; }
    if (e.key === 'Escape' && chat.replyTo) { chat.replyTo = null; return; }
    if (e.key === 'Backspace' && !value && chat.pending.length) { const a = chat.pending.at(-1); if (a) dropAttachment(a.id); }
  }
  function dropAttachment(id: string) {
    chat.remote?.removeUpload(id);
    const a = chat.pending.find((x) => x.id === id);
    if (a?.thumb?.startsWith('url(blob:')) URL.revokeObjectURL(a.thumb.slice(4, -1));
    chat.pending = chat.pending.filter((x) => x.id !== id);
  }
  function onpaste(e: ClipboardEvent) {
    const files = Array.from(e.clipboardData?.files ?? []);
    if (!files.length) return;
    e.preventDefault();
    if (chat.remote) { chat.remote.upload(files); return; }
    for (const f of files) chat.addPending({ id: uid('a'), kind: f.type.startsWith('image/') ? 'image' : 'file', name: f.name || 'Pasted image', meta: 'Pasted', thumb: f.type.startsWith('image/') ? `url(${URL.createObjectURL(f)})` : undefined });
  }

  // mic: tap toggles listening; hold = push-to-talk
  let micTimer = 0, micHeld = false, swallowClick = false;
  function micDown(e: PointerEvent) {
    if (e.button !== 0) return;
    micHeld = false; swallowClick = false;
    if (ui.voice) return;
    micTimer = window.setTimeout(() => { micHeld = true; ui.voice = 'ptt'; haptic(14); }, 280);
  }
  function micUp(e?: PointerEvent) {
    clearTimeout(micTimer);
    // only a release *on* the mic is followed by a click we need to swallow
    if (micHeld) { micHeld = false; swallowClick = e?.type === 'pointerup'; finishVoice(); return; }
  }
  function micClick() {
    if (swallowClick) { swallowClick = false; return; }
    if (micHeld) return;
    if (ui.voice) finishVoice(); else { ui.voice = 'listening'; transcript = ''; haptic(10); }
  }
  function finishVoice() {
    if (transcript) value = (value ? value.trimEnd() + ' ' : '') + transcript;
    ui.voice = null; transcript = '';
    tick().then(() => ta?.focus());
  }
  function cancelVoice() { ui.voice = null; transcript = ''; }

  onMount(() => {
    const offs = [
      bus.on('focus-composer', () => ta?.focus()),
      bus.on('open-attach', () => ui.open('attach', plusEl)),
      bus.on('open-model', () => ui.open('model', document.querySelector<HTMLElement>('[data-model-anchor]'))),
      bus.on('voice', () => micClick()),
      (() => { // re-fit when the composer width changes (panels, rotation) so text is never clipped
        let w = 0, raf = 0;
        const ro = new ResizeObserver(([e]) => { const nw = Math.round(e.contentRect.width); if (nw !== w) { w = nw; cancelAnimationFrame(raf); raf = requestAnimationFrame(fit); } });
        const host = ta?.closest('.bar'); if (host) ro.observe(host);
        return () => { ro.disconnect(); cancelAnimationFrame(raf); };
      })(),
      bus.on('edit', () => { value = chat.draft; tick().then(() => { ta?.focus(); fit(); }); })
    ];
    if (!isCoarse()) ta?.focus();
    return () => offs.forEach((f) => f());
  });

  const qLabel = { queued: 'Queued', compacting: 'Waiting for compaction', 'no-steer': 'Queued · model can’t steer', steering: 'Steering at the next pause' } as const;
</script>

<div class="dock" data-shape={rice.r.barShape} data-variant={variant}>
  {#if sugg.length}
    <div class="slash" role="listbox" aria-label="Commands">
      {#each sugg as s, i (s.fill)}<button type="button" role="option" aria-selected={i === sIdx} onpointerdown={(e) => { e.preventDefault(); complete(i); }}><b>{s.label}</b><span>{s.hint}</span></button>{/each}
    </div>
  {/if}
  {#if chat.queue.length}
    <div class="queue" aria-label="Queued messages">
      {#each chat.queue as q, i (q.id)}
        <div class="qcard surface" in:pop={{ y: 14, from: 0.92, origin: '50% 100%' }} out:popOut={{ y: 8 }} style:--i={chat.queue.length - 1 - i}>
          <span class="qi"><Icon name="queue" size={14} /></span>
          <span class="qt"><small>{qLabel[q.reason]}</small>{q.text || `${q.attachments.length} attachment(s)`}</span>
          <button class="ibtn sm" type="button" title="Send now" aria-label="Send now" onclick={() => chat.sendQueuedNow(q.id)}><Icon name="steer" size={15} /></button>
          <button class="ibtn sm" type="button" title="Edit" aria-label="Edit queued message" onclick={async () => { if (await chat.editQueued(q.id)) { value = chat.draft; ta?.focus(); } }}><Icon name="edit" size={15} /></button>
          <button class="ibtn sm" type="button" title="Remove" aria-label="Remove queued message" onclick={() => chat.unqueue(q.id)}><Icon name="x" size={15} /></button>
        </div>
      {/each}
    </div>
  {/if}

  {#if rice.r.modelSpot === 'above' && chat.active.kind === 'chat'}
    <div class="above" in:rise><ModelChip variant="caption" />{#if chat.compacting}<span class="status"><i class="spin"></i>Compacting context</span>{/if}</div>
  {:else if chat.compacting}
    <div class="above" in:rise><span class="status"><i class="spin"></i>Compacting context · new messages will queue</span></div>
  {/if}

  <div class="bar surface" class:busy={chat.busy || chat.compacting} class:voice={!!ui.voice} class:mobile={ui.mobile}>
    <span class="busyline" aria-hidden="true"></span>

    {#if chat.replyTo || chat.pending.length || ui.editing}
      <div class="tray">
        {#if ui.editing}
          <div class="reply" in:pop={{ from: 0.9, origin: '0% 100%' }} out:popOut>
            <Icon name="edit" size={14} />
            <span>Editing message · replies after it will be regenerated</span>
            <button class="ibtn sm" type="button" aria-label="Cancel edit" onclick={() => { ui.editing = null; value = ''; }}><Icon name="x" size={14} /></button>
          </div>
        {/if}
        {#if chat.replyTo}
          <div class="reply" in:pop={{ from: 0.9, origin: '0% 100%' }} out:popOut>
            <Icon name="reply" size={14} />
            <span>{chat.replyTo.text.replace(/[#*>`]/g, '').slice(0, 120)}</span>
            <button class="ibtn sm" type="button" aria-label="Cancel reply" onclick={() => (chat.replyTo = null)}><Icon name="x" size={14} /></button>
          </div>
        {/if}
        {#each chat.pending as a (a.id)}
          <div class="att" in:pop={{ from: 0.6, origin: '50% 50%' }} out:popOut={{ to: 0.6 }}>
            {#if a.thumb}<span class="th" style:background-image={a.thumb}></span>{:else}<span class="th ic"><Icon name={a.kind === 'link' ? 'link' : 'file'} size={16} /></span>{/if}
            <span class="an"><b>{a.name}</b><small>{a.meta}</small></span>
            <button class="rm" type="button" aria-label="Remove {a.name}" onclick={() => dropAttachment(a.id)}><Icon name="x" size={11} stroke={2.6} /></button>
          </div>
        {/each}
      </div>
    {/if}

    <div class="row">
      {#if ui.voice}
        <button class="ibtn" type="button" aria-label="Cancel voice" onclick={cancelVoice}><Icon name="x" /></button>
      {:else}
        <button bind:this={plusEl} class="ibtn plus" type="button" aria-label="Add content" title="Add content ({fmtKey(rice.r.keys.attach)})" aria-expanded={ui.panel === 'attach'} onclick={() => ui.open('attach', plusEl)}><Icon name="plus" /></button>
      {/if}
      {#if ui.voice}
        <Voice ptt={ui.voice === 'ptt'} bind:transcript />
      {:else}
        {#if variant !== 'pill'}<span class="pr" aria-hidden="true">{prompt}</span>{/if}
        <textarea
          bind:this={ta}
          bind:value
          rows="1"
          {placeholder}
          aria-label="Message"
          enterkeyhint={isCoarse() ? 'enter' : 'send'}
          onkeydown={onkey}
          onpaste={onpaste}
          onfocus={() => (ui.composerFocused = true)}
          onblur={() => (ui.composerFocused = false)}
        ></textarea>
      {/if}
      {#if model && (ui.mobile ? rice.r.modelSpot === 'bar' : rice.r.modelSpot === 'bar' || rice.r.modelSpot === 'auto') && !ui.voice && chat.active.kind === 'chat'}<ModelChip />{/if}
      {#if rice.r.showVoice}
        <button bind:this={micEl} class="ibtn mic" class:live={!!ui.voice} type="button" aria-label={ui.voice ? 'Finish voice' : 'Voice (hold to talk)'} title={ui.voice ? 'Done' : `Voice · hold to talk (${fmtKey(rice.r.keys.voice)})`} onpointerdown={micDown} onpointerup={micUp} onpointercancel={micUp} onpointerleave={micUp} onclick={micClick} oncontextmenu={(e) => e.preventDefault()}>
          <Icon name={ui.voice ? 'check' : 'mic'} />
        </button>
      {/if}
      {#if chat.busy}
        <button class="ibtn stop" type="button" aria-label="Stop reply" title="Stop ({fmtKey(rice.r.keys.stop)})" onclick={() => chat.stop()} in:pop={{ from: 0.6 }} out:popOut={{ to: 0.6 }}><Icon name="stop" size={13} fill stroke={1} /></button>
      {/if}
      <SendButton onsend={send} {empty} />
    </div>
  </div>
  {#if model && ui.mobile && variant !== 'pill' && chat.active.kind === 'chat' && !ui.voice}
    <div class="tokrow"><ModelChip variant="caption" /></div>
  {/if}
  {#if hints}
    <div class="hints"><span><kbd>↵</kbd>{chat.busy ? 'steer' : 'send'}</span><span><kbd>⇧↵</kbd>queue</span><span><kbd>/</kbd>commands</span><span><kbd>{fmtKey(rice.r.keys.palette)}</kbd>palette</span><span><kbd>{fmtKey(rice.r.keys.model)}</kbd>model</span></div>
  {/if}
</div>

<style>
  /* ---- v2 variants: line (bare) and box (panel) ---- */
  .dock[data-variant='line'] .bar { background: none; border: 0; border-top: 1px solid var(--line-2); border-radius: 0; box-shadow: none; backdrop-filter: none; -webkit-backdrop-filter: none; padding: 6px 0 2px; }
  .dock[data-variant='line'] .bar:focus-within { box-shadow: none; border-top-color: color-mix(in srgb, var(--accent) 55%, var(--line-2)); }
  .dock[data-variant='box'] .bar { border-radius: 0; background: rgb(var(--veil) / 0.88); border: 1px solid var(--line-2); box-shadow: none; }
  .dock:not([data-variant='pill']) textarea { font-family: var(--mono); font-size: 14px; caret-color: var(--accent); letter-spacing: -0.01em; }
  :global(.app[data-mobile='true']) .dock:not([data-variant='pill']) textarea { font-size: 16px; }
  .dock:not([data-variant='pill']) { --r-send: 6px; }
  .dock:not([data-variant='pill']) .row :global(.ibtn) { color: var(--fg-3); }
  .dock:not([data-variant='pill']) .row :global(.chip) { font-family: var(--mono); font-size: 11.5px; }
  /* line: just `› input` until you reach for it; attach/voice fade in on focus or hover */
  :global(.app:not([data-mobile='true'])) .dock[data-variant='line'] .row :global(:is(.plus, .mic)) { transition: opacity var(--t2), max-width var(--t2) var(--ease-out); max-width: 40px; overflow: hidden; }
  :global(.app:not([data-mobile='true'])) .dock[data-variant='line']:not(:focus-within):not(:hover) .row :global(:is(.plus, .mic)) { opacity: 0; max-width: 0; padding: 0; }
  .dock[data-variant='line'][data-shape] :global(.send), .dock[data-variant='box'][data-shape] :global(.send) { background: transparent; color: var(--accent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 45%, transparent); border-radius: 6px; }
  .dock[data-variant='line'][data-shape] :global(.send:hover), .dock[data-variant='box'][data-shape] :global(.send:hover) { background: color-mix(in srgb, var(--accent) 14%, transparent); transform: none; }
  .pr { align-self: flex-end; display: grid; place-items: center; height: var(--ctl); padding: 0 2px 0 2px; font: 700 15px var(--mono); color: var(--accent); flex: none; }
  .tokrow { display: flex; padding: 0 2px; margin-top: -4px; }
  .tokrow :global(.chip) { font-family: var(--mono); height: 32px; padding: 0 6px; }
  .hints { display: flex; flex-wrap: wrap; gap: 4px 16px; padding: 2px 4px 0; font: 10.5px var(--mono); color: var(--fg-3); }
  .hints span { display: inline-flex; align-items: center; gap: 6px; }
  .hints kbd { font: 500 10px var(--mono); padding: 0 5px; border-radius: 3px; border: 1px solid var(--line-2); color: var(--fg-2); }
  .slash { position: absolute; left: 0; bottom: calc(100% + 6px); z-index: 30; min-width: 280px; max-width: 100%; padding: 4px; border-radius: 9px; background: rgb(var(--veil) / 0.97); border: 1px solid var(--line-2); box-shadow: 0 16px 40px -14px rgb(0 0 0 / 0.6); font-family: var(--mono); animation: sl calc(120ms * var(--m, 1)) var(--ease-out); }
  @keyframes sl { from { opacity: 0; transform: translateY(4px); } }
  .slash button { display: flex; align-items: baseline; gap: 12px; width: 100%; padding: 6px 10px; border-radius: 6px; text-align: left; font-size: 12.5px; color: var(--fg-2); }
  .slash button[aria-selected='true'] { background: var(--hl-2); color: var(--fg); }
  .slash b { font-weight: 600; color: var(--accent); } .slash span { color: var(--fg-3); font-size: 11.5px; }
  .dock { position: relative; width: min(var(--bw), 100%); margin: 0 auto; display: flex; flex-direction: column; gap: 8px; }
  .bar {
    --br: calc(var(--r) + 6px);
    position: relative; border-radius: var(--br); padding: 6px;
    transition: border-radius var(--t3) var(--ease-out), box-shadow var(--t2), background var(--t2);
  }
  .dock[data-shape='pill'] .bar { --br: 26px; }
  .dock[data-shape='soft'] .bar { --br: 16px; }
  .dock[data-shape='square'] .bar { --br: 3px; }
  .dock[data-shape='pill'] { --r-send: 50%; }
  .dock[data-shape='square'] { --r-send: 2px; }
  .dock[data-shape='soft'] { --r-send: 10px; }
  .dock[data-shape='match'] { --r-send: max(2px, calc(var(--r) * 0.75)); }
  .bar:focus-within { box-shadow: var(--shadow), 0 0 0 1px color-mix(in srgb, var(--accent) 40%, transparent); }
  /* every control sits in the same --ctl box so one-line input is optically centred */
  .row { --ctl: 38px; display: flex; align-items: flex-end; gap: 2px; }
  .row > :global(.ibtn), .row > :global(.wrap) { width: var(--ctl); height: var(--ctl); }
  .row > :global(.chip) { height: var(--ctl); }
  .bar.mobile .row { --ctl: 44px; }
  textarea {
    flex: 1; min-width: 0; resize: none; border: 0; outline: none; background: none; color: var(--fg);
    padding: calc((var(--ctl) - 1.45em) / 2) 6px; line-height: 1.45; max-height: 220px; font-size: var(--fs); min-height: var(--ctl);
  }
  textarea::placeholder { color: var(--fg-3); transition: opacity var(--t2); }
  .bar.mobile { padding: 4px; min-height: 52px; }
  .bar.mobile textarea { padding: calc((var(--ctl) - 1.45em) / 2) 4px; font-size: 16px; }
  .bar.mobile .row { gap: 0; }
  .ibtn.sm { width: 28px; height: 28px; }
  .plus :global(svg) { transition: transform var(--t3) var(--spring-bouncy); }
  .plus[aria-expanded='true'] :global(svg) { transform: rotate(45deg); }
  .mic.live { background: color-mix(in srgb, var(--accent) 22%, transparent); color: var(--accent); }
  .stop { color: var(--fg); background: var(--hl-2); }

  .busyline { position: absolute; left: 18%; right: 18%; top: -1px; height: 1px; opacity: 0; pointer-events: none; background: linear-gradient(90deg, transparent, var(--accent), transparent); background-size: 50% 100%; background-repeat: no-repeat; transition: opacity var(--t3); }
  .busy .busyline { opacity: 1; animation: sweep 1.6s var(--ease-io) infinite; }
  @keyframes sweep { from { background-position: -100% 0; } to { background-position: 200% 0; } }

  .tray { display: flex; flex-wrap: wrap; gap: 6px; padding: 4px 4px 6px; }
  .reply { display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px 4px 6px 10px; border-radius: var(--r-sm); background: var(--hl); border-left: 2px solid var(--accent); font-size: 0.82em; color: var(--fg-2); }
  .reply span { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .att { position: relative; display: flex; align-items: center; gap: 8px; padding: 4px 16px 4px 4px; border-radius: var(--r-sm); background: var(--hl); max-width: 220px; }
  .th { width: 34px; height: 34px; border-radius: calc(var(--r-sm) * 0.8); background-size: cover; background-position: center; image-rendering: pixelated; flex: none; }
  .th.ic { display: grid; place-items: center; background: var(--hl-2); color: var(--fg-2); }
  .an { display: flex; flex-direction: column; min-width: 0; line-height: 1.2; }
  .an b { font-size: 0.78em; font-weight: 550; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .an small { font-size: 0.7em; color: var(--fg-3); }
  .rm { position: absolute; top: -5px; right: -5px; width: 18px; height: 18px; border-radius: 50%; display: grid; place-items: center; background: var(--fg); color: var(--ink); box-shadow: 0 1px 4px rgb(0 0 0 / 0.3); transition: transform var(--t2) var(--ease-out); }
  .rm:hover { transform: scale(1.15); }
  @media (pointer: coarse) { .rm { width: 22px; height: 22px; } }

  .above { display: flex; align-items: center; gap: 10px; padding: 0 10px; min-height: 22px; }
  .status { display: inline-flex; align-items: center; gap: 8px; font-size: 0.78em; color: var(--fg-2); }
  .spin { width: 11px; height: 11px; border-radius: 50%; border: 1.5px solid var(--line-2); border-top-color: var(--accent); animation: spin 0.8s linear infinite; }
  @keyframes spin { to { transform: rotate(1turn); } }

  .queue { display: flex; flex-direction: column; gap: 6px; }
  .qcard { display: flex; align-items: center; gap: 8px; padding: 6px 6px 6px 12px; border-radius: calc(var(--r) * 0.8 + 4px); font-size: 0.86em; }
  .qi { color: var(--accent); display: grid; }
  .qt { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .qt small { font-size: 0.78em; color: var(--fg-3); }
</style>
