<!-- The rice panel: every knob, live. Presets on top, dotfile export at the bottom. -->
<script lang="ts">
  import Icon from './Icon.svelte';
  import SceneCanvas from '../scenes/SceneCanvas.svelte';
  import { scenes } from '../scenes/scenes';
  import { rice, presets, fonts, keyLabels, defaultKeys, type Rice, type KeyAction, type MsgAction } from '../core/rice.svelte';
  import { voiceProviders } from '../core/models';
  import { keyParts, comboFrom } from '../core/keys';
  import { copyText } from '../core/util';
  import { toast } from '../core/toast.svelte';
  import { chat } from '../core/chat.svelte';
  import { rise, fade } from '../core/motion';
  import { ui } from './ui.svelte';
  import { shell } from '../shell/shell.svelte';
  import { themes } from '../shell/themes';
  import { api } from '../core/remote';
  import type { Thread } from '../core/types';
  import Connections from './Connections.svelte';
  import MemoryPanel from './memory/MemoryPanel.svelte';
  import RichAssistance from './visuals/RichAssistance.svelte';

  let importingChats = $state(false);
  async function importBrowserChats() {
    if (importingChats) return;
    try {
      const data = JSON.parse(localStorage.getItem('nook.data.v1') ?? '{"threads":[]}');
      if (!Array.isArray(data.threads)) throw new Error('No valid browser chats found');
      const threads = (data.threads as Thread[]).filter((t) => Array.isArray(t.messages) && t.messages.length);
      const count = threads.reduce((n, t) => n + t.messages.length, 0);
      if (!threads.length) { toast('No browser chats found on this device'); return; }
      if (!confirm(`Import ${threads.length} chats, ${count} messages from this browser?\n\nText only: demo attachments, artifacts, tool data and drafts are not imported. Existing imports are skipped. Browser data is kept.`)) return;
      importingChats = true;
      const result = await api<{ conversations: number; messages: number }>('/api/import', { method: 'POST', body: { threads: threads.map((t) => ({ id: t.id, title: t.title, pinned: t.pinned, updatedAt: t.updatedAt, messages: t.messages.map((m) => ({ id: m.id, text: m.text, author: m.author, at: m.at })) })) }, retries: 0 });
      await chat.remote?.loadList();
      toast(`Imported ${result.conversations} chats, ${result.messages} messages`);
    } catch (e) { toast((e as Error).message); } finally { importingChats = false; }
  }

  const tabs = [
    { id: 'look', label: 'Look', icon: 'brush' },
    { id: 'scene', label: 'Scene', icon: 'mountain' },
    { id: 'chat', label: 'Chat', icon: 'layers' },
    { id: 'controls', label: 'Controls', icon: 'keys' }
  ] as const;
  const r = $derived(rice.r);
  const set = <K extends keyof Rice>(k: K, v: Rice[K]) => rice.set(k, v);
  const accents = ['#f4a259', '#ff7a90', '#e0628c', '#a78bfa', '#8b9cff', '#5ac8fa', '#6ff0b8', '#7ee787', '#facc15', '#f5f5f5'];
  const actions: { id: MsgAction; label: string }[] = [
    { id: 'reply', label: 'Reply' }, { id: 'regenerate', label: 'Regenerate' }, { id: 'menu', label: 'Open menu' },
    { id: 'copy', label: 'Copy' }, { id: 'react', label: 'React ❤️' }, { id: 'none', label: 'Nothing' }
  ];
  let recording = $state<KeyAction | null>(null);
  let conflict = $state<{ action: KeyAction; combo: string; other: KeyAction } | null>(null);
  function resolve(replace: boolean) {
    if (conflict && replace) { rice.r.keys[conflict.other] = ''; rice.r.keys[conflict.action] = conflict.combo; rice.save(); }
    conflict = null;
  }
  function rec(e: KeyboardEvent) {
    if (!recording) return;
    e.preventDefault(); e.stopPropagation();
    if (e.key === 'Escape') { recording = null; return; }
    const c = comboFrom(e);
    if (!c) return;
    const other = (Object.keys(rice.r.keys) as KeyAction[]).find((k) => k !== recording && rice.r.keys[k] === c);
    if (other) { conflict = { action: recording, combo: c, other }; recording = null; return; }
    rice.r.keys[recording] = c; rice.save(); recording = null;
  }
  /** a rice bundle = appearance + the active layout (widgets, floats, phone pages). Chats are never included. */
  const bundle = () => JSON.stringify({ nook: 2, name: shell.layout.name, rice: JSON.parse(rice.export()), layout: $state.snapshot(shell.layout) }, null, 2);
  async function exportRice() { const ok = await copyText(bundle()); toast(ok ? 'Rice copied (look + layout)' : 'Copy failed'); }
  let importing = $state(false);
  let importText = $state('');
  let importErr = $state('');
  let backup = '';
  function applyImport() {
    try {
      backup = rice.export();
      const v = JSON.parse(importText);
      if (v && v.rice && typeof v.rice === 'object') {
        rice.import(JSON.stringify(v.rice));
        if (v.layout && !shell.importLayout(v.layout)) toast('Look applied; the layout in this rice was invalid');
      } else rice.import(importText);
      importing = false; importText = ''; importErr = '';
      toast('Rice applied', { label: 'Undo', run: () => rice.import(backup) });
    } catch { importErr = 'That doesn’t look like a rice. Paste the JSON from “Export”.'; }
  }
  function download() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bundle()], { type: 'application/json' }));
    a.download = `${shell.layout.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.rice.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  async function fromFile(e: Event) {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    if (f) { importText = await f.text(); importErr = ''; }
  }
</script>

<svelte:window onkeydowncapture={rec} />

{#snippet seg<T extends string>(label: string, value: T, opts: { v: T; l: string; i?: string }[], on: (v: T) => void)}
  <div class="field">
    <span class="fl">{label}</span>
    <div class="seg" role="radiogroup" aria-label={label} style:--n={opts.length}>
      {#each opts as o (o.v)}
        <button type="button" role="radio" aria-checked={value === o.v} onclick={() => on(o.v)}>{#if o.i}<Icon name={o.i} size={14} />{/if}{o.l}</button>
      {/each}
      <span class="thumb" style:--x={Math.max(0, opts.findIndex((o) => o.v === value))}></span>
    </div>
  </div>
{/snippet}

{#snippet slider(label: string, value: number, min: number, max: number, step: number, on: (v: number) => void, fmt: (v: number) => string)}
  <label class="field slider">
    <span class="fl">{label}<output>{fmt(value)}</output></span>
    <input type="range" {min} {max} {step} {value} oninput={(e) => on(+e.currentTarget.value)} style:--p="{((value - min) / (max - min)) * 100}%" />
  </label>
{/snippet}

{#snippet toggle(label: string, sub: string, value: boolean, on: (v: boolean) => void)}
  <button type="button" class="tog" role="switch" aria-checked={value} onclick={() => on(!value)}>
    <span class="tl"><b>{label}</b><small>{sub}</small></span>
    <span class="sw"><i></i></span>
  </button>
{/snippet}

<div class="cz">
  <header>
    <h2>Customize</h2>
    <button class="ibtn" type="button" aria-label="Close customize" onclick={() => (ui.customize = false)}><Icon name="x" /></button>
  </header>
  <div class="tabs" role="tablist">
    {#each tabs as t (t.id)}
      <button type="button" role="tab" aria-selected={ui.customizeTab === t.id} onclick={() => (ui.customizeTab = t.id)}><Icon name={t.icon} size={15} />{t.label}</button>
    {/each}
    <span class="tthumb" style:--x={tabs.findIndex((t) => t.id === ui.customizeTab)}></span>
  </div>

  <div class="body scroll-thin" data-scroll>
    {#key ui.customizeTab}
      <div class="pane" in:fade={{ ms: 100 }}>
        {#if ui.customizeTab === 'look'}
          <h3>Layout</h3>
          <div class="lays">
            {#each shell.layouts as l (l.id)}
              <button type="button" class="lay" aria-pressed={shell.activeId === l.id} onclick={() => shell.use(l.id)}><b>{l.name}</b><small>{l.note}</small></button>
            {/each}
          </div>
          <button type="button" class="try" style="margin-top:8px" onclick={() => { shell.edit = true; ui.customize = false; }}><Icon name="layers" size={14} />Edit layout — add, move, split, float widgets</button>
          <h3>Theme</h3>
          <div class="themes">
            {#each themes as t (t.id)}
              <button type="button" class="thm" aria-pressed={r.theme === t.id} onclick={() => rice.setTheme(t.id)} style:--tb={t.bg} style:--tf={t.fg}>
                <span class="tsw">{#each [t.accent, t.accent2, t.ok, t.warn, t.danger] as c, i (i)}<i style:background={c}></i>{/each}</span><b>{t.name}</b>
              </button>
            {/each}
          </div>
          <label class="field slider"><span class="fl">Scene visibility<output>{Math.round((1 - r.dim / 0.94) * 100)}%</output></span><input type="range" min="0" max="0.94" step="0.01" value={0.94 - r.dim} oninput={(e) => set('dim', +(0.94 - +e.currentTarget.value).toFixed(2))} style:--p="{((0.94 - r.dim) / 0.94) * 100}%" /></label>
          <label class="field slider"><span class="fl">Reading backdrop<output>{Math.round(r.readAid * 100)}%</output></span><input type="range" min="0" max="1" step="0.01" value={r.readAid} oninput={(e) => set('readAid', +e.currentTarget.value)} style:--p="{r.readAid * 100}%" /></label>
          <h3>Looks</h3>
          <div class="presets" data-nodrag>
            {#each presets as p, i (p.id)}
              {@const acc = p.rice.accentMode === 'custom' ? p.rice.accent : scenes.find((s) => s.id === p.rice.scene)?.accent}
              {@const light = scenes.find((s) => s.id === p.rice.scene)?.tone === 'light'}
              {@const rad = (p.rice.radius ?? 18) / 4}
              <button type="button" class="preset" class:on={rice.preset === p.id} onclick={() => rice.apply(p)} title={p.note}>
                                <span class="pv" class:light style:--pa={acc} style:--pr="{rad}px" data-msg={p.rice.msgStyle} data-bar={p.rice.barShape} style:font-family={fonts[p.rice.font ?? 'geist'].stack}>
                  <SceneCanvas id={p.rice.scene ?? 'dusk'} thumb animate={false} seed={i + 3} />
                  <span class="mini-chat" aria-hidden="true">
                    <span class="mu">Aa</span>
                    <span class="ma"><i></i><i></i><i class="s"></i></span>
                    <span class="mc"><b></b></span>
                  </span>
                </span>
                <b>{p.name}</b>
              </button>
            {/each}
          </div>

          <h3>Colour</h3>
          {@render seg('Mode', r.mode, [{ v: 'scene', l: 'Scene', i: 'mountain' }, { v: 'auto', l: 'System' }, { v: 'dark', l: 'Dark', i: 'moon' }, { v: 'light', l: 'Light', i: 'sun' }], (v) => set('mode', v))}
          <div class="field">
            <span class="fl">Accent</span>
            <div class="swatches">
              <button type="button" class="swatch scene" aria-pressed={r.accentMode === 'scene'} title="Match scene" onclick={() => set('accentMode', 'scene')} style:--c={rice.scene.accent}><Icon name="mountain" size={13} /></button>
              {#each accents as c (c)}
                <button type="button" class="swatch" aria-label="Accent {c}" aria-pressed={r.accentMode === 'custom' && r.accent === c} style:--c={c} onclick={() => { rice.r.accent = c; set('accentMode', 'custom'); }}></button>
              {/each}
              <label class="swatch pick" title="Custom colour" style:--c={r.accent}><input type="color" value={r.accent} oninput={(e) => { rice.r.accent = e.currentTarget.value; set('accentMode', 'custom'); }} /><Icon name="plus" size={13} /></label>
            </div>
          </div>
          {@render seg('Material', r.surface, [{ v: 'glass', l: 'Glass' }, { v: 'solid', l: 'Solid' }, { v: 'outline', l: 'Outline' }, { v: 'ghost', l: 'Ghost' }], (v) => set('surface', v))}

          <h3>Shape</h3>
          {@render slider('Corner radius', r.radius, 0, 28, 1, (v) => set('radius', v), (v) => `${v}px`)}
          <div class="field">
            <span class="fl">Composer</span>
            <div class="shapes">
              {#each [{ v: 'match', l: 'Match' }, { v: 'pill', l: 'Pill' }, { v: 'soft', l: 'Soft' }, { v: 'square', l: 'Square' }] as const as s (s.v)}
                <button type="button" class="shape" aria-pressed={r.barShape === s.v} onclick={() => set('barShape', s.v)}><span data-s={s.v}><i></i></span>{s.l}</button>
              {/each}
            </div>
          </div>

          <h3>Type</h3>
          <div class="fonts">
            {#each Object.entries(fonts) as [id, f] (id)}
              <button type="button" class="font" aria-pressed={r.font === id} style:font-family={f.stack} onclick={() => set('font', id as Rice['font'])}><span>Aa</span><small>{f.label}</small></button>
            {/each}
          </div>
          {@render slider('Text size', r.textSize, 13, 19, 1, (v) => set('textSize', v), (v) => `${v}px`)}
          {@render seg('Density', r.density, [{ v: 'compact', l: 'Compact' }, { v: 'cozy', l: 'Cozy' }, { v: 'airy', l: 'Airy' }], (v) => set('density', v))}
          {@render seg('Motion', r.motion, [{ v: 'full', l: 'Full' }, { v: 'calm', l: 'Calm' }, { v: 'off', l: 'Off' }], (v) => set('motion', v))}
        {:else if ui.customizeTab === 'scene'}
          <div class="scenes">
            {#each scenes as s, i (s.id)}
              <button type="button" class="sc" aria-pressed={r.scene === s.id} onclick={() => set('scene', s.id)}>
                <span class="scv"><SceneCanvas id={s.id} thumb animate={r.scene === s.id} seed={7} /></span>
                <span class="scl"><b>{s.name}</b><small>{s.blurb}</small></span>
              </button>
            {/each}
          </div>
          <h3>Make it calm</h3>
          {@render slider('Dim', r.dim, 0, 0.9, 0.01, (v) => set('dim', v), (v) => `${Math.round(v * 100)}%`)}
          {@render slider('Blur', r.blur, 0, 24, 1, (v) => set('blur', v), (v) => (v ? `${v}px` : 'Off'))}
          {@render slider('Speed', r.sceneSpeed, 0, 2, 0.05, (v) => set('sceneSpeed', v), (v) => (v === 0 ? 'Paused' : `${v.toFixed(2)}×`))}
          {@render seg('Pixel size', r.detail, [{ v: 'chunky', l: 'Chunky' }, { v: 'fine', l: 'Fine' }, { v: 'crisp', l: 'Crisp' }], (v) => set('detail', v))}
          {@render toggle('Focus dim', 'Dim the scene a little more while chatting', r.focusDim, (v) => set('focusDim', v))}
          {@render toggle('Film grain', 'A whisper of noise over everything', r.grain, (v) => set('grain', v))}
        {:else if ui.customizeTab === 'chat'}
          {#if chat.remote}<MemoryPanel /><Connections /><button type="button" class="try" disabled={importingChats} onclick={importBrowserChats}><Icon name="download" size={14} />{importingChats ? 'Importing…' : 'Import old browser chats…'}</button>{/if}
          {#if chat.remote}<RichAssistance />{/if}
          <h3>Messages</h3>
          <div class="styles">
            {#each [{ v: 'minimal', l: 'Minimal' }, { v: 'bubbles', l: 'Bubbles' }, { v: 'terminal', l: 'Terminal' }, { v: 'cards', l: 'Cards' }] as const as s (s.v)}
              <button type="button" class="style" aria-pressed={r.msgStyle === s.v} onclick={() => set('msgStyle', s.v)}>
                <span class="mini" data-s={s.v}><i class="a"></i><i class="b"></i><i class="a2"></i></span>{s.l}
              </button>
            {/each}
          </div>
          {@render seg('Groups', r.groupStyle, [{ v: 'bubbles', l: 'Bubbles' }, { v: 'transcript', l: 'Transcript' }, { v: 'stage', l: 'Stage' }], (v) => set('groupStyle', v))}
          {@render seg('Avatars', r.avatars, [{ v: 'auto', l: 'Auto' }, { v: 'always', l: 'Always' }, { v: 'never', l: 'Never' }], (v) => set('avatars', v))}
          {@render seg('Your side', r.userSide, [{ v: 'right', l: 'Right' }, { v: 'left', l: 'Left' }], (v) => set('userSide', v))}
          {@render toggle('Timestamps', 'Show times under messages', r.timestamps, (v) => set('timestamps', v))}
          <h3>Layout</h3>
          {@render seg('Sidebar', r.sidebar, ui.mobile ? [{ v: 'float', l: 'Card' }, { v: 'dock', l: 'Edge' }, { v: 'rail', l: 'Full' }] : [{ v: 'float', l: 'Float' }, { v: 'dock', l: 'Dock' }, { v: 'rail', l: 'Rail' }], (v) => set('sidebar', v))}
          {@render seg('Model control', r.modelSpot, [{ v: 'auto', l: 'Auto' }, { v: 'bar', l: 'Bar' }, { v: 'above', l: 'Above' }, { v: 'top', l: 'Top' }, { v: 'hidden', l: 'Off' }], (v) => set('modelSpot', v))}
          {@render slider('Column width', r.barWidth, 520, 980, 10, (v) => set('barWidth', v), (v) => `${v}px`)}
          {@render toggle('Voice button', 'Show the mic next to send', r.showVoice, (v) => set('showVoice', v))}
          <h3>Try it</h3>
          <div class="tries">
            <button type="button" class="try" onclick={() => { ui.customize = false; void chat.compact(); }}><Icon name="layers" size={15} />Simulate compaction</button>
            <button type="button" class="try" onclick={() => { ui.customize = false; chat.send('make me a focus timer'); }}><Icon name="timer" size={15} />Build an artifact</button>
          </div>
        {:else}
          <h3>Sending</h3>
          {@render seg('Send while busy', r.sendDefault, [{ v: 'steer', l: 'Steer', i: 'steer' }, { v: 'queue', l: 'Queue', i: 'queue' }], (v) => set('sendDefault', v))}
          {@render seg('Shift + Enter', r.shiftEnter, [{ v: 'queue', l: 'Queue' }, { v: 'newline', l: 'New line' }], (v) => set('shiftEnter', v))}
          {@render seg('Hold send', r.gestures.holdSend, [{ v: 'menu', l: 'Menu' }, { v: 'queue', l: 'Queue' }], (v) => { rice.r.gestures.holdSend = v; rice.save(); })}
          <div class="field">
            <span class="fl">Voice provider</span>
            <select class="sel" value={r.voice} onchange={(e) => set('voice', e.currentTarget.value)}>
              {#each voiceProviders as v (v.id)}<option value={v.id}>{v.name} · {v.note}</option>{/each}
            </select>
          </div>

          <h3>Gestures</h3>
          {#each [{ k: 'swipeLeft', l: 'Swipe message left' }, { k: 'swipeRight', l: 'Swipe message right' }, { k: 'longPress', l: 'Long-press message' }, { k: 'doubleTap', l: 'Double-tap message' }] as const as gx (gx.k)}
            <div class="field inline">
              <span class="fl">{gx.l}</span>
              <select class="sel" value={r.gestures[gx.k]} onchange={(e) => { rice.r.gestures[gx.k] = e.currentTarget.value as MsgAction; rice.save(); }}>
                {#each actions as a (a.id)}<option value={a.id}>{a.label}</option>{/each}
              </select>
            </div>
          {/each}
          {@render seg('Message menu', r.msgMenu, [{ v: 'list', l: 'List' }, { v: 'pills', l: 'Pills' }], (v) => set('msgMenu', v))}
          {@render seg('Send button', r.sendStyle, [{ v: 'mono', l: 'Mono' }, { v: 'accent', l: 'Accent' }], (v) => set('sendStyle', v))}
          {@render seg('Interface font', r.uiFont, [{ v: 'clean', l: 'Clean (Geist)' }, { v: 'match', l: 'Match chat font' }], (v) => set('uiFont', v))}
          <button type="button" class="try" style="margin: 4px 0 10px" onclick={() => { if (confirm('Reset all chats and agents to the demo data?')) chat.resetData(); }}><Icon name="trash" size={14} />Reset demo chats</button>
          {@render toggle('Edge swipe opens sidebar', 'Swipe in from the left edge', r.gestures.edgeSwipe === 'sidebar', (v) => { rice.r.gestures.edgeSwipe = v ? 'sidebar' : 'none'; rice.save(); })}

          <h3>Shortcuts</h3>
          {#if conflict}
            <div class="conflict" role="alert">
              <p><span class="kbd">{#each keyParts(conflict.combo) as p (p)}<span>{p}</span>{/each}</span> is already used by <b>{keyLabels[conflict.other]}</b>.</p>
              <div><button type="button" onclick={() => resolve(false)}>Cancel</button><button type="button" class="rep" onclick={() => resolve(true)}>Use for {keyLabels[conflict.action]}</button></div>
            </div>
          {/if}
          <div class="keys">
            {#each Object.keys(keyLabels) as k (k)}
              {@const a = k as KeyAction}
              <div class="krow">
                <span>{keyLabels[a]}</span>
                <button type="button" class="kbtn" class:rec={recording === a} onclick={() => (recording = recording === a ? null : a)} aria-label="Change shortcut for {keyLabels[a]}">
                  {#if recording === a}<em>Press keys…</em>{:else if !r.keys[a]}<em class="none">Not set</em>{:else}<span class="kbd">{#each keyParts(r.keys[a]) as p (p)}<span>{p}</span>{/each}</span>{/if}
                </button>
                {#if r.keys[a] !== defaultKeys[a]}<button class="ibtn s" type="button" aria-label="Reset shortcut" title="Reset" onclick={() => { rice.r.keys[a] = defaultKeys[a]; rice.save(); }}><Icon name="redo" size={13} /></button>{/if}
              </div>
            {/each}
          </div>
        {/if}

        <div class="dot">
          <button type="button" onclick={exportRice}><Icon name="copy" size={14} />Copy</button>
          <button type="button" onclick={download}><Icon name="file" size={14} />Save .json</button>
          <button type="button" aria-expanded={importing} onclick={() => (importing = !importing)}><Icon name="upload" size={14} />Import</button>
          <button type="button" onclick={() => { const b = rice.export(); rice.reset(); toast('Back to defaults', { label: 'Undo', run: () => rice.import(b) }); }}><Icon name="redo" size={14} />Reset</button>
        </div>
        {#if importing}
          <div class="imp" in:rise={{ y: 6 }}>
            <textarea rows="5" placeholder="Paste a rice JSON…" bind:value={importText} spellcheck="false"></textarea>
            {#if importErr}<p class="err">{importErr}</p>{/if}
            <div class="impa">
              <label class="filebtn"><input type="file" accept="application/json,.json" onchange={fromFile} />Choose file</label>
              <button type="button" class="apply" disabled={!importText.trim()} onclick={applyImport}>Apply</button>
            </div>
          </div>
        {/if}
      </div>
    {/key}
  </div>
</div>

<style>
  .cz { display: flex; flex-direction: column; height: 100%; min-height: 0; --r-md: 6px; --r-sm: 4px; }
  header { display: flex; align-items: center; padding: 10px 8px 4px 18px; }
  h2 { flex: 1; margin: 0; font: 600 14px/24px var(--mono); }
  .tabs { position: relative; display: grid; grid-template-columns: repeat(4, 1fr); margin: 6px 12px 4px; padding: 3px; border-radius: calc(var(--r-md) + 3px); background: var(--hl); }
  .tabs button { position: relative; z-index: 1; display: flex; align-items: center; justify-content: center; gap: 6px; height: 32px; font: 500 12px var(--mono); font-weight: 550; color: var(--fg-2); border-radius: var(--r-md); transition: color var(--t2); }
  @media (pointer: coarse) { .tabs button { height: 44px; } }
  .tabs button[aria-selected='true'] { color: var(--fg); }
  .tthumb { position: absolute; top: 3px; bottom: 3px; left: 3px; width: calc((100% - 6px) / 4); border-radius: var(--r-md); background: var(--surf-2); box-shadow: 0 1px 3px rgb(0 0 0 / 0.18), inset 0 0 0 1px var(--line); transform: translateX(calc(var(--x) * 100%)); transition: transform calc(180ms * var(--m, 1)) var(--ease-out); }
  .body { flex: 1; overflow-y: auto; overscroll-behavior: contain; }
  .pane { padding: 4px 16px 20px; }
  h3 { margin: 24px 0 10px; font: 500 11.5px var(--mono); color: var(--fg-3); text-transform: lowercase; }
  .field { margin: 0 0 12px; display: flex; flex-direction: column; gap: 7px; }
  .field.inline { flex-direction: row; align-items: center; justify-content: space-between; }
  .fl { display: flex; justify-content: space-between; font: 500 12px var(--mono); color: var(--fg-2); text-transform: lowercase; }
  .fl output { color: var(--fg-3); font-variant-numeric: tabular-nums; font-family: var(--mono); font-size: 0.92em; }
  .seg { position: relative; display: grid; grid-template-columns: repeat(var(--n), 1fr); padding: 3px; border-radius: calc(var(--r-md) + 2px); background: var(--hl); }
  .seg button { position: relative; z-index: 1; display: flex; align-items: center; justify-content: center; gap: 5px; height: 30px; border-radius: var(--r-md); font-size: 13px; font-weight: 550; color: var(--fg-2); transition: color var(--t2); white-space: nowrap; }
  @media (pointer: coarse) { .seg button { height: 44px; } }
  .seg button[aria-checked='true'] { color: var(--fg); }
  .seg .thumb { position: absolute; top: 3px; bottom: 3px; left: 3px; width: calc((100% - 6px) / var(--n)); border-radius: var(--r-md); background: var(--surf-2); box-shadow: 0 1px 3px rgb(0 0 0 / 0.18), inset 0 0 0 1px var(--line); transform: translateX(calc(var(--x) * 100%)); transition: transform calc(160ms * var(--m, 1)) var(--ease-out); }

  input[type='range'] { -webkit-appearance: none; appearance: none; width: 100%; height: 22px; background: transparent; }
  input[type='range']::-webkit-slider-runnable-track { height: 6px; border-radius: 99px; background: linear-gradient(to right, var(--accent) var(--p), var(--hl-2) var(--p)); }
  input[type='range']::-moz-range-track { height: 6px; border-radius: 99px; background: linear-gradient(to right, var(--accent) var(--p), var(--hl-2) var(--p)); }
  input[type='range']::-webkit-slider-thumb { -webkit-appearance: none; width: 20px; height: 20px; margin-top: -7px; border-radius: 50%; background: white; box-shadow: 0 1px 4px rgb(0 0 0 / 0.35), 0 0 0 0 color-mix(in srgb, var(--accent) 40%, transparent); transition: box-shadow var(--t2), transform var(--t2) var(--spring-bouncy); }
  input[type='range']:active::-webkit-slider-thumb { transform: scale(1.2); box-shadow: 0 1px 4px rgb(0 0 0 / 0.35), 0 0 0 6px color-mix(in srgb, var(--accent) 25%, transparent); }
  input[type='range']::-moz-range-thumb { width: 20px; height: 20px; border: 0; border-radius: 50%; background: white; box-shadow: 0 1px 4px rgb(0 0 0 / 0.35); }

  .tog { display: flex; align-items: center; gap: 12px; width: 100%; padding: 8px 0; text-align: left; }
  .tl { flex: 1; display: flex; flex-direction: column; }
  .tl b { font-size: var(--t-label); font-weight: 550; }
  .tl small { font-size: var(--t-sec); color: var(--fg-3); }
  .sw { position: relative; width: 42px; height: 26px; border-radius: 99px; background: var(--hl-2); transition: background var(--t2); flex: none; }
  .sw i { position: absolute; top: 3px; left: 3px; width: 20px; height: 20px; border-radius: 50%; background: white; box-shadow: 0 1px 3px rgb(0 0 0 / 0.3); transition: transform calc(140ms * var(--m, 1)) var(--ease-out); }
  [aria-checked='true'] .sw { background: var(--accent); }
  [aria-checked='true'] .sw i { transform: translateX(16px); }

  .lays { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
  .lay { display: flex; flex-direction: column; gap: 2px; padding: 10px 12px; border-radius: var(--r-md); background: var(--hl); text-align: left; transition: box-shadow var(--t2), background var(--t1); }
  .lay:hover { background: var(--hl-2); }
  .lay[aria-pressed='true'] { box-shadow: inset 0 0 0 1.5px var(--accent); }
  .lay b { font: 600 13px var(--mono); } .lay small { font-size: 11.5px; color: var(--fg-3); line-height: 1.35; }
  .themes { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-bottom: 14px; }
  .thm { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border-radius: var(--r-md); background: var(--tb); color: var(--tf); text-align: left; box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.08); transition: box-shadow var(--t2), transform var(--t2) var(--ease-out); }
  .thm:hover { transform: translateY(-1px); }
  .thm[aria-pressed='true'] { box-shadow: inset 0 0 0 2px var(--accent); }
  .thm b { font: 500 12px var(--mono); } .tsw { display: flex; gap: 4px; } .tsw i { position: static; flex: none; width: 12px; height: 12px; margin: 0; border-radius: 3px; box-shadow: none; }
  .presets { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
  .preset { display: flex; flex-direction: column; gap: 6px; font-size: 13px; color: var(--fg-2); transition: transform var(--t2) var(--spring-bouncy); }
  .preset:hover { transform: translateY(-2px); }
  .preset:active { transform: scale(0.95); }
  .preset b { font-weight: 550; text-align: left; padding-left: 2px; }
  .pv { position: relative; aspect-ratio: 16 / 10; border-radius: 12px; overflow: hidden; box-shadow: 0 0 0 1px var(--line); transition: box-shadow var(--t2); }
  .mini-chat { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: flex-end; gap: 4px; padding: 6px; background: linear-gradient(to bottom, transparent 20%, rgb(8 7 14 / 0.45)); }
  .pv.light .mini-chat { background: linear-gradient(to bottom, transparent 20%, rgb(250 248 245 / 0.55)); }
  .mu { align-self: flex-end; padding: 1px 5px; font-size: 8px; font-weight: 600; color: white; border-radius: var(--pr); background: rgb(255 255 255 / 0.22); }
  .pv[data-msg='bubbles'] .mu { background: var(--pa); }
  .pv.light .mu { color: #222; background: rgb(255 255 255 / 0.8); }
  .ma { display: flex; flex-direction: column; gap: 2px; }
  .ma i { height: 2px; width: 80%; border-radius: 2px; background: rgb(255 255 255 / 0.75); }
  .ma i.s { width: 50%; }
  .pv.light .ma i { background: rgb(30 30 40 / 0.6); }
  .pv[data-msg='cards'] .ma, .pv[data-msg='bubbles'] .ma { padding: 3px; border-radius: var(--pr); background: rgb(255 255 255 / 0.14); }
  .pv[data-msg='terminal'] .ma i { border-radius: 0; background: var(--pa); opacity: 0.8; }
  .mc { display: flex; justify-content: flex-end; height: 12px; padding: 2px; border-radius: calc(var(--pr) + 2px); background: rgb(255 255 255 / 0.18); border: 1px solid rgb(255 255 255 / 0.2); }
  .pv[data-bar='pill'] .mc { border-radius: 99px; } .pv[data-bar='square'] .mc { border-radius: 1px; }
  .mc b { width: 8px; height: 6px; border-radius: inherit; background: var(--pa); }
  .preset.on .pv { box-shadow: 0 0 0 2px var(--accent); }
  .preset.on b { color: var(--fg); }

  .swatches { display: flex; flex-wrap: wrap; gap: 0; margin: 0 -10px; }
  .swatch { position: relative; width: 44px; height: 44px; border-radius: 50%; background: transparent; display: grid; place-items: center; color: rgb(0 0 0 / 0.6); box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.15); transition: transform var(--t2) var(--spring-bouncy), box-shadow var(--t2); cursor: pointer; }
  .swatch::before { content: ''; position: absolute; inset: 10px; border-radius: 50%; background: var(--c); box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.15); transition: transform var(--t2) var(--spring-bouncy), box-shadow var(--t2); }
  .swatch :global(svg) { position: relative; }
  .swatch:hover::before { transform: scale(1.1); }
  .swatch[aria-pressed='true']::before { box-shadow: 0 0 0 2px var(--ink), 0 0 0 4px var(--c); }
  .swatch.scene { color: white; }
  .swatch.pick::before { background: conic-gradient(from 0deg, #f87171, #facc15, #4ade80, #22d3ee, #818cf8, #e879f9, #f87171); }
  .swatch.pick { color: white; }
  .swatch.pick input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }

  .shapes, .styles { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
  .shape, .style { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 10px 4px 8px; border-radius: var(--r-md); background: var(--hl); font-size: 0.74em; color: var(--fg-2); transition: background var(--t1), transform var(--t2) var(--spring-bouncy), box-shadow var(--t2); }
  .shape:active, .style:active { transform: scale(0.95); }
  .shape[aria-pressed='true'], .style[aria-pressed='true'] { box-shadow: inset 0 0 0 1.5px var(--accent); color: var(--fg); }
  .shape span { width: 46px; height: 16px; border: 1.5px solid currentColor; display: flex; justify-content: flex-end; align-items: center; padding: 2px; }
  .shape span i { width: 9px; height: 9px; background: var(--accent); }
  .shape span[data-s='match'] { border-radius: calc(var(--r) * 0.4); } .shape span[data-s='match'] i { border-radius: calc(var(--r) * 0.25); }
  .shape span[data-s='pill'] { border-radius: 99px; } .shape span[data-s='pill'] i { border-radius: 50%; }
  .shape span[data-s='soft'] { border-radius: 5px; } .shape span[data-s='soft'] i { border-radius: 3px; }
  .shape span[data-s='square'] { border-radius: 1px; } .shape span[data-s='square'] i { border-radius: 0; }
  .mini { width: 46px; height: 32px; display: flex; flex-direction: column; gap: 3px; justify-content: center; }
  .mini i { height: 6px; border-radius: 3px; background: var(--fg-3); }
  .mini .b { align-self: flex-end; width: 60%; background: var(--accent); }
  .mini .a { width: 80%; } .mini .a2 { width: 55%; }
  .mini[data-s='terminal'] i { border-radius: 0; height: 3px; } .mini[data-s='terminal'] .b { align-self: flex-start; width: 40%; }
  .mini[data-s='bubbles'] i { height: 8px; border-radius: 6px; }
  .mini[data-s='cards'] i { height: 8px; width: 100%; border-radius: 2px; background: var(--hl-2); box-shadow: inset 0 0 0 1px var(--fg-3); } .mini[data-s='cards'] .b { width: 70%; background: color-mix(in srgb, var(--accent) 50%, transparent); }

  .fonts { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin-bottom: 14px; }
  .font { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 10px 2px 8px; border-radius: var(--r-md); background: var(--hl); transition: transform var(--t2) var(--spring-bouncy), box-shadow var(--t2); }
  .font span { font-size: 1.5em; line-height: 1.1; }
  .font small { font-size: 0.66em; color: var(--fg-3); font-family: var(--font); white-space: nowrap; }
  .font[aria-pressed='true'] { box-shadow: inset 0 0 0 1.5px var(--accent); }
  .font:active { transform: scale(0.94); }

  .scenes { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 8px; }
  .sc { display: flex; flex-direction: column; border-radius: var(--r-md); overflow: hidden; background: var(--hl); text-align: left; transition: transform var(--t2) var(--spring-bouncy), box-shadow var(--t2); }
  .sc:hover { transform: translateY(-2px); }
  .sc[aria-pressed='true'] { box-shadow: 0 0 0 2px var(--accent); }
  .scv { position: relative; aspect-ratio: 16 / 10; }
  .scl { display: flex; flex-direction: column; padding: 7px 9px 8px; line-height: 1.2; }
  .scl b { font-size: 0.8em; font-weight: 600; }
  .scl small { font-size: 0.68em; color: var(--fg-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  .sel { height: 36px; padding: 0 10px; border-radius: var(--r-md); border: 1px solid var(--line); background: var(--hl); color: var(--fg); font-size: 13px; }
  .sel option { background: var(--surf-2); color: var(--fg); }
  .keys { display: flex; flex-direction: column; }
  .krow { display: flex; align-items: center; gap: 6px; padding: 5px 0; font-size: var(--t-sec); border-bottom: 1px solid var(--line); }
  .krow > span { flex: 1; color: var(--fg-2); }
  .kbtn { min-width: 74px; height: 30px; padding: 0 6px; border-radius: 8px; display: grid; place-items: center; transition: background var(--t1); }
  .kbtn:hover { background: var(--hl); }
  .kbtn.rec { background: color-mix(in srgb, var(--accent) 20%, transparent); }
  .kbtn em { font-size: 0.85em; color: var(--accent); font-style: normal; }
  .kbtn em.none { color: var(--fg-3); }
  .conflict { margin-bottom: 10px; padding: 10px 12px; border-radius: var(--r-md); background: color-mix(in srgb, var(--danger) 12%, transparent); font-size: var(--t-sec); }
  .conflict p { margin: 0 0 8px; }
  .conflict div { display: flex; gap: 6px; justify-content: flex-end; }
  .conflict button { height: 30px; padding: 0 12px; border-radius: 99px; background: var(--hl); font-size: 12.5px; }
  .conflict .rep { background: var(--fg); color: var(--ink); font-weight: 600; }
  .ibtn.s { width: 26px; height: 26px; }
  .tries { display: flex; flex-wrap: wrap; gap: 6px; }
  .try { display: inline-flex; align-items: center; gap: 7px; height: 34px; padding: 0 12px; border-radius: 99px; background: var(--hl); font-size: 0.8em; transition: background var(--t1); }
  .try:hover { background: var(--hl-2); }
  .imp { margin-top: 10px; display: flex; flex-direction: column; gap: 8px; }
  .imp textarea { width: 100%; resize: vertical; padding: 10px; border-radius: var(--r-md); border: 1px solid var(--line); background: var(--hl); color: var(--fg); font: 12px/1.5 var(--mono); outline: none; }
  .imp textarea:focus { border-color: var(--accent); }
  .err { margin: 0; font-size: 12px; color: var(--danger); }
  .impa { display: flex; gap: 8px; justify-content: flex-end; }
  .filebtn { position: relative; display: inline-flex; align-items: center; height: 34px; padding: 0 14px; border-radius: 99px; background: var(--hl); font-size: 13px; cursor: pointer; }
  .filebtn input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
  .apply { height: 34px; padding: 0 18px; border-radius: 99px; background: var(--fg); color: var(--ink); font-weight: 600; font-size: 13px; }
  .apply:disabled { opacity: 0.4; }
  .dot { display: flex; gap: 6px; margin-top: 26px; padding-top: 14px; border-top: 1px solid var(--line); }
  .dot button { flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 34px; border-radius: var(--r-md); background: var(--hl); font-size: 0.78em; color: var(--fg-2); }
  .dot button:hover { color: var(--fg); background: var(--hl-2); }
</style>
