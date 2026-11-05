<script lang="ts">
  import '../ui/msgstyles.css';
  import '../widgets/widgets.css';
  import { onMount } from 'svelte';
  import Backdrop from './Backdrop.svelte';
  import ShellView from '../shell/ShellView.svelte';
  import Palette from '../shell/Palette.svelte';
  import { shell } from '../shell/shell.svelte';
  import { rgbTriplet, rgba } from '../shell/themes';
  import Sidebar from './Sidebar.svelte';
  import Overlay from './Overlay.svelte';
  import ModelMenu from './ModelMenu.svelte';
  import AttachMenu from './AttachMenu.svelte';
  import MessageMenu from './MessageMenu.svelte';
  import Customize from './Customize.svelte';
  import ScenePicker from './ScenePicker.svelte';
  import Profile from './Profile.svelte';
  import ArtifactView from './ArtifactView.svelte';
  import Call from './Call.svelte';
  import Toasts from './Toasts.svelte';
  import Icon from './Icon.svelte';
  import { rice, fonts } from '../core/rice.svelte';
  import { chat } from '../core/chat.svelte';
  import { scenes } from '../scenes/scenes';
  import { matchKey } from '../core/keys';
  import { springs, motionScale, slide, fade } from '../core/motion';
  import { initViewport } from '../core/viewport';
  import { clamp, haptic, uid } from '../core/util';
  import { ui, bus } from './ui.svelte';
  import { entry } from './trap';

  const dockH = 72;

  onMount(() => {
    rice.init();
    const mq = matchMedia('(max-width: 720px)');
    ui.mobile = mq.matches;
    mq.addEventListener('change', (e) => (ui.mobile = e.matches));
    const off = initViewport();
    return () => off();
  });

  // ---- theme ------------------------------------------------------------------
  function readable(hex: string) {
    const n = parseInt(hex.slice(1), 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.42 ? '#141118' : '#ffffff';
  }
  const m = $derived(rice.motion === 'full' ? 1 : rice.motion === 'calm' ? 0.65 : 0.01);
  $effect(() => { motionScale.v = rice.motion === 'off' ? 0 : m; document.documentElement.dataset.motion = rice.motion; document.documentElement.style.colorScheme = rice.dark ? 'dark' : 'light'; });
  const themeVars = $derived.by(() => {
    const t = rice.palette;
    const lt = t.tone === 'light';
    return `--fg:${t.fg};--fg-2:${rgba(t.fg, lt ? 0.84 : 0.74)};--fg-3:${rgba(t.fg, lt ? 0.68 : 0.5)};--line:${rgba(t.fg, 0.1)};--line-2:${rgba(t.fg, 0.18)};--hl:${rgba(t.fg, 0.06)};--hl-2:${rgba(t.fg, 0.11)};` +
      `--ink:${t.bg};--veil:${rgbTriplet(t.bg)};--acc2:${t.accent2};--ok:${t.ok};--warn:${t.warn};--danger:${t.danger};--content:${rgba(t.bg, 0.92)};--code:${rgba(t.bg, 0.9)};` +
      `--surf:${rgba(t.bg, 0.55)};--surf-2:${rgba(t.bg, 0.97)};`;
  });
  const vars = $derived(
    `--accent:${rice.accent};--accent-fg:${readable(rice.accent)};--r:${rice.r.radius}px;--font:${fonts[rice.r.font].stack};` +
    `--font-ui:${rice.r.uiFont === 'match' ? fonts[rice.r.font].stack : fonts.geist.stack};` +
    (rice.r.sendStyle === 'accent' ? `--send-bg:${rice.accent};--send-fg:${readable(rice.accent)};` : `--send-bg:var(--fg);--send-fg:var(--ink);`) +
    `--mono:${fonts.mono.stack};--fs:${rice.r.textSize}px;--bw:${rice.r.barWidth}px;--m:${m};` +
    themeVars +
    `--spring-bouncy:${springs.bouncy.css};--spring-snappy:${springs.snappy.css};--top-h:${ui.mobile ? 56 : 58}px;--dock-h:${dockH}px;`
  );

  // scene veil: never let a bright scene fight dark mode (or vice versa)
  const dim = $derived.by(() => {
    if (ui.scenes) return rice.r.dim * 0.25;
    let d = rice.r.dim;
    const tone = rice.scene.tone;
    if (rice.scene.kind !== 'none') {
      if (rice.dark && tone === 'light') d = Math.max(d, 0.5);
      if (!rice.dark && tone === 'dark') d = Math.max(d, 0.5);
    }
    if (rice.r.focusDim && ui.composerFocused) d += 0.04;
    return clamp(d, 0, 0.94);
  });

  // ---- layout --------------------------------------------------------------------
  const docked = $derived(!ui.mobile && rice.r.sidebar === 'dock' && ui.sidebar);
  const railed = $derived(!ui.mobile && rice.r.sidebar === 'rail');
  const artPanel = $derived(!!ui.artifact && !shell.has('artifact', ui.mobile));
  // an artifact belongs to its thread: switching threads closes it instead of leaving an empty panel
  let artThread = chat.activeId;
  $effect(() => { const id = chat.activeId; if (id !== artThread) { artThread = id; ui.artifact = null; } });
  const rightPanel = $derived(!ui.mobile && (artPanel || ui.profile || ui.customize));

  // ---- shortcuts -------------------------------------------------------------------
  function onkey(e: KeyboardEvent) {
    const k = rice.r.keys;
    const typing = (e.target as HTMLElement)?.matches?.('input,textarea,select');
    if (ui.scenes || ui.call || ui.menu || ui.sendMenu || shell.palette) return;
    if (matchKey(e, k.stop) && chat.busy && !ui.panel) { e.preventDefault(); chat.stop(); return; }
    const map: [string, () => void][] = [
      [k.newChat, () => { chat.newChat(); bus.emit('focus-composer'); }],
      [k.sidebar, () => (ui.sidebar = !ui.sidebar)],
      [k.model, () => bus.emit('open-model')],
      [k.attach, () => bus.emit('open-attach')],
      [k.voice, () => bus.emit('voice')],
      [k.scenes, () => (ui.scenes = true)],
      [k.sceneNext, () => cycle(1)],
      [k.scenePrev, () => cycle(-1)],
      [k.customize, () => (ui.customize = !ui.customize)],
      [k.palette, () => (shell.palette = !shell.palette)],
      [k.edit, () => { shell.edit = !shell.edit; shell.selected = null; }],
      [k.focus, () => bus.emit('focus-composer')],
      [k.effortUp, () => chat.cycleEffort()],
      [k.fast, () => chat.toggleFast()]
    ];
    for (const [combo, fn] of map) {
      if (!combo || !matchKey(e, combo)) continue;
      if (typing && !/Mod|Alt/.test(combo)) continue;
      e.preventDefault(); fn(); return;
    }
    if (shell.edit && matchKey(e, 'Mod+Z')) { e.preventDefault(); shell.undo(); return; }
    if (shell.edit && (matchKey(e, 'Mod+Shift+Z') || matchKey(e, 'Mod+Y'))) { e.preventDefault(); shell.redo(); return; }
    if (e.key === 'Escape' && shell.edit) { if (shell.selected) shell.selected = null; else shell.edit = false; return; }
    if (e.key === 'Escape') {
      if (ui.panel) ui.close();
      else if (ui.artifact) ui.artifact = null;
      else if (ui.profile) ui.profile = null;
      else if (ui.customize) ui.customize = false;
      else if (ui.sidebar && !docked) ui.sidebar = false;
    }
  }
  function cycle(d: number) {
    const i = scenes.findIndex((s) => s.id === rice.r.scene);
    rice.set('scene', scenes[(i + d + scenes.length) % scenes.length].id);
  }

  // ---- mobile drawer: edge-swipe to open, drag to close ---------------------------
  let vw = $state(typeof innerWidth !== 'undefined' ? innerWidth : 400);
  let drawerW = $derived(rice.r.sidebar === 'rail' ? vw : Math.min(340, vw * 0.86));
  let dragX = 0, dragPid = -1, dragStart = 0, dragStartY = 0, dragging = false, dragFrom = 0, vX = 0, lastX = 0, lastT = 0;
  function dDown(e: PointerEvent) {
    if (!ui.mobile || e.pointerType === 'mouse' || ui.menu || ui.sheets) return;
    const open = ui.sidebar;
    if (!open && (e.clientX > 26 || rice.r.gestures.edgeSwipe !== 'sidebar')) return;
    if (open && e.clientX < drawerW - 40 && !(e.target as HTMLElement).closest('.scrimside')) {
      // allow closing by dragging the drawer itself
      if (!(e.target as HTMLElement).closest('.drawer')) return;
    }
    dragPid = e.pointerId; dragStart = e.clientX; dragStartY = e.clientY; dragFrom = open ? 1 : 0; dragging = false; lastX = e.clientX; lastT = e.timeStamp; vX = 0;
  }
  function dMove(e: PointerEvent) {
    if (e.pointerId !== dragPid) return;
    dragX = e.clientX - dragStart;
    if (!dragging) {
      const dy = e.clientY - dragStartY;
      if (Math.hypot(dragX, dy) < 10) return;
      // vertical intent wins: abandon, let the content scroll
      if (Math.abs(dragX) < Math.abs(dy) * 1.2) { dragPid = -1; return; }
      dragging = true;
    }
    vX = (e.clientX - lastX) / Math.max(1, e.timeStamp - lastT); lastX = e.clientX; lastT = e.timeStamp;
    ui.drawerDrag = clamp(dragFrom + dragX / drawerW, 0, 1);
  }
  function dUp(e: PointerEvent) {
    if (e.pointerId !== dragPid) return;
    dragPid = -1;
    if (!dragging) return;
    dragging = false;
    const p = ui.drawerDrag ?? dragFrom;
    const open = vX > 0.4 ? true : vX < -0.4 ? false : p > 0.5;
    if (open !== ui.sidebar) haptic(10);
    ui.sidebar = open;
    ui.drawerDrag = null;
  }
  function dCancel(e: PointerEvent) {
    if (e.pointerId !== dragPid) return;
    dragPid = -1; dragging = false; ui.drawerDrag = null; // snap back, commit nothing
  }
  const drawerP = $derived(ui.drawerDrag ?? (ui.sidebar ? 1 : 0));

  // ---- drag & drop files --------------------------------------------------------------
  let dropping = $state(false);
  function onDrop(e: DragEvent) {
    e.preventDefault(); dropping = false;
    for (const f of Array.from(e.dataTransfer?.files ?? [])) {
      const img = f.type.startsWith('image/');
      chat.addPending({ id: uid('a'), kind: img ? 'image' : 'file', name: f.name, meta: `${Math.max(1, Math.round(f.size / 1024))} KB`, thumb: img ? `url(${URL.createObjectURL(f)})` : undefined });
    }
  }
</script>

<svelte:window bind:innerWidth={vw} onkeydown={onkey} ondragover={(e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); dropping = true; } }} ondragleave={(e) => { if (!e.relatedTarget) dropping = false; }} ondrop={onDrop} />

<div
  class="app"
  style={vars}
  data-mode={rice.dark ? 'dark' : 'light'}
  data-surface={rice.r.surface}
  data-density={rice.r.density}
  data-mobile={ui.mobile}
  data-preview={ui.scenes}
  onpointerdown={dDown}
  onpointermove={dMove}
  onpointerup={dUp}
  onpointercancel={dCancel}
  role="application"
>
  <Backdrop {dim} blur={rice.r.blur} reading={chat.active.messages.length > 0 && !ui.scenes} />

  {#if railed}
    <div class="railbox surface" in:slide={{ axis: 'x', dist: -80 }}><Sidebar variant="rail" /></div>
  {/if}

  <!-- desktop sidebar: floating panel or docked column -->
  {#if !ui.mobile && ui.sidebar}
    {#if docked}
      <aside class="dock surface" in:slide={{ axis: 'x', dist: -320 }} out:slide={{ axis: 'x', dist: -320 }}><Sidebar variant="panel" /></aside>
    {:else}
      <div class="sidescrim" onclick={() => (ui.sidebar = false)} role="presentation" transition:fade={{ ms: 200 }}></div>
      <aside class="float surface-2" in:slide={{ axis: 'x', dist: -340 }} out:slide={{ axis: 'x', dist: -340 }}><Sidebar variant="panel" /></aside>
    {/if}
  {/if}

  <!-- mobile drawer: follows the finger -->
  {#if ui.mobile}
    <aside class="drawer surface-2" data-v={rice.r.sidebar} class:live={ui.drawerDrag !== null} style:width="{drawerW}px" style:transform="translateX({(drawerP - 1) * (drawerW + 24)}px)" aria-hidden={!ui.sidebar} inert={!ui.sidebar}>
      <Sidebar variant="panel" />
    </aside>
  {/if}

  <main
    class="stage"
    class:recede={ui.mobile && (!!ui.profile || ui.customize || !!ui.artifact)}
    class:live={ui.drawerDrag !== null}
    style:--sb={docked ? '300px' : railed ? '64px' : '0px'}
    style:--rp={rightPanel ? '400px' : '0px'}
    style:--dp={ui.mobile ? drawerP : 0}
    style:--dw="{drawerW}px"
  >
    <div class="readzone" class:on={chat.active.messages.length > 0 && shell.layout.id !== 'tiled'} style:--rz={rice.r.readAid * (rice.dark ? 0.6 : 0.86)} aria-hidden="true"></div>
    <ShellView />
    {#if ui.mobile && drawerP > 0}
      <div class="scrimside" style:opacity={drawerP} onclick={() => (ui.sidebar = false)} role="presentation"></div>
    {/if}
  </main>

  <!-- right column on desktop: artifact > profile > customize -->
  {#if rightPanel}
    <aside class="right surface-2" aria-label={ui.artifact ? 'Artifact' : ui.profile ? 'Profile' : 'Customize'} in:slide={{ axis: 'x', dist: 420 }} out:slide={{ axis: 'x', dist: 420 }}>
      {#key artPanel ? 'a' + ui.artifact : ui.profile ? 'p' + ui.profile : 'c'}
        <div class="rp" use:entry in:fade={{ ms: 140 }}>
          {#if artPanel}<ArtifactView />{:else if ui.profile}<Profile />{:else}<Customize />{/if}
        </div>
      {/key}
    </aside>
  {/if}

  <!-- mobile: those become tall sheets -->
  {#if ui.mobile}
    {#if artPanel}<Overlay label="Artifact" onClose={() => (ui.artifact = null)} sheet="always" tall>{#key ui.artifact}<ArtifactView />{/key}</Overlay>
    {:else if ui.profile}<Overlay label="Profile" onClose={() => (ui.profile = null)} sheet="always" tall><Profile /></Overlay>
    {:else if ui.customize}<Overlay label="Customize" onClose={() => (ui.customize = false)} sheet="always" tall><Customize /></Overlay>{/if}
  {/if}

  {#if ui.panel === 'model'}
    <Overlay anchor={ui.anchor} label="Model, effort and speed" onClose={() => ui.close()} place="top-end" width={380}><ModelMenu /></Overlay>
  {:else if ui.panel === 'attach'}
    <Overlay anchor={ui.anchor} label="Add content" onClose={() => ui.close()} place="top-start" width={380}><AttachMenu /></Overlay>
  {/if}

  {#if ui.menu}<MessageMenu />{/if}
  {#if shell.palette}<Palette />{/if}
  {#if ui.scenes}<ScenePicker />{/if}
  {#if ui.call}<Call />{/if}
  <Toasts />

  {#if dropping}
    <div class="drop" transition:fade={{ ms: 160 }}><div class="dropin surface-2"><Icon name="upload" size={28} />Drop to attach</div></div>
  {/if}
</div>

<style>
  .app { position: fixed; left: 0; right: 0; top: var(--vv-top, 0px); height: var(--vv-h, 100dvh); overflow: hidden; }
  .stage {
    position: absolute; top: 0; bottom: 0; left: var(--sb); right: var(--rp); z-index: 2;
    transition: left calc(240ms * var(--m)) var(--ease-out), right calc(240ms * var(--m)) var(--ease-out), transform calc(280ms * var(--m)) var(--ease-out), border-radius calc(400ms * var(--m)), filter calc(400ms * var(--m));
    transform: translateX(calc(var(--dp) * var(--dw) * 0.32)) scale(calc(1 - var(--dp) * 0.04));
    transform-origin: 0% 50%;
  }
  .stage.live { transition: none; }
  .readzone { position: absolute; inset: 0; pointer-events: none; opacity: 0; transition: opacity calc(700ms * var(--m)) var(--ease-out);
    opacity: 0; background: linear-gradient(90deg, transparent calc(50% - var(--bw) / 2 - 150px), rgb(var(--veil) / var(--rz)) calc(50% - var(--bw) / 2 - 10px), rgb(var(--veil) / var(--rz)) calc(50% + var(--bw) / 2 + 10px), transparent calc(50% + var(--bw) / 2 + 150px)); }
  .readzone.on { opacity: 1; }
  .app[data-mobile='true'] .readzone { background: linear-gradient(to bottom, rgb(var(--veil) / calc(var(--rz) * 0.7)), rgb(var(--veil) / var(--rz)) 24px); }
  .stage.recede { transform: scale(0.94) translateY(10px); border-radius: 28px; overflow: hidden; filter: brightness(0.75); }
  .app[data-preview='true'] .stage, .app[data-preview='true'] .railbox { opacity: 0; pointer-events: none; transform: scale(0.98); transition: opacity calc(380ms * var(--m)) var(--ease-out), transform calc(500ms * var(--m)) var(--spring-snappy); }
  .app[data-preview='false'] .stage { opacity: 1; }

  .float { position: absolute; z-index: 30; left: 10px; top: 10px; bottom: 10px; width: 312px; border-radius: var(--ov-r); overflow: hidden; }
  .sidescrim { position: absolute; inset: 0; z-index: 29; }
  .dock { position: absolute; z-index: 30; left: 0; top: 0; bottom: 0; width: 300px; border-radius: 0; border-width: 0 1px 0 0; box-shadow: none; }
  .railbox { position: absolute; z-index: 15; left: 0; top: 0; bottom: 0; width: 64px; border-width: 0 1px 0 0; border-radius: 0; box-shadow: none; }
  .right { position: absolute; z-index: 30; right: 10px; top: 10px; bottom: 10px; width: 390px; border-radius: var(--ov-r); overflow: hidden; border-color: var(--line-2) !important; }
  .rp { height: 100%; }

  .drawer { position: absolute; z-index: 40; left: 0; top: 0; bottom: 0; border-radius: 0 calc(var(--r) + 10px) calc(var(--r) + 10px) 0; border-left: 0; transition: transform calc(280ms * var(--m)) var(--ease-out); will-change: transform; }
  .drawer.live { transition: none; }
  .drawer[data-v='float'] { top: calc(8px + env(safe-area-inset-top, 0px)); bottom: 8px; left: 8px; border-radius: calc(var(--r) + 10px); border-left: 1px solid var(--surf-line); }
  .drawer[data-v='rail'] { border-radius: 0; border: 0; }
  .scrimside { position: absolute; inset: 0; z-index: 30; background: rgb(0 0 0 / 0.35); }

  .drop { position: fixed; inset: 0; z-index: 120; display: grid; place-items: center; background: rgb(var(--veil) / 0.5); backdrop-filter: blur(6px); }
  .dropin { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 28px 40px; border-radius: calc(var(--r) + 10px); border: 2px dashed var(--accent) !important; font-weight: 600; animation: dropin calc(420ms * var(--m)) var(--spring-bouncy); }
  @keyframes dropin { from { transform: scale(0.85); } }
</style>
