<!-- Floating bar while editing a layout: name, add widget, chrome knobs, save/reset, done. -->
<script lang="ts">
  import Icon from '../ui/Icon.svelte';
  import { shell } from './shell.svelte';
  import { registry, widgetTypes } from './registry';
  import { ui } from '../ui/ui.svelte';
  let adding = $state(false);
  let knobs = $state(false);
  let more = $state(false);
  const c = $derived(shell.layout.chrome);
  $effect(() => { if (shell.widgetSheet) { adding = true; shell.widgetSheet = false; } });
</script>

<div class="dock" role="toolbar" aria-label="Layout editor">
  {#if adding}
    <div class="sheet">
      <div class="hd">add a widget <button type="button" aria-label="Close" onclick={() => (adding = false)}><Icon name="x" size={14} /></button></div>
      <div class="grid">
        {#each widgetTypes as t (t)}
          <button type="button" onclick={() => { shell.add(t, ui.mobile); adding = false; }}><Icon name={registry[t].icon} size={16} /><b>{registry[t].name}</b><small>{registry[t].desc}</small></button>
        {/each}
      </div>
    </div>
  {/if}
  {#if knobs}
    <div class="sheet knobs">
      {#each [['gap', 0, 24], ['inset', 0, 40], ['radius', 0, 24], ['border', 0, 3], ['blur', 0, 30], ['column', 520, 1100]] as [k, lo, hi] (k)}
        <label><span>{k}</span><input type="range" min={lo} max={hi} step="1" value={c[k as keyof typeof c]} oninput={(e) => shell.chrome({ [k as string]: +e.currentTarget.value })} /><output>{c[k as keyof typeof c]}</output></label>
      {/each}
    </div>
  {/if}
  {#if more && ui.mobile}
    <div class="sheet menu" role="menu">
      <button type="button" role="menuitem" onclick={() => { shell.duplicate(); more = false; }}><Icon name="copy" size={16} />save as a copy</button>
      <button type="button" role="menuitem" disabled={!shell.canReset} onclick={() => { shell.resetLayout(); more = false; }}><Icon name="redo" size={16} />reset to original</button>
    </div>
  {/if}
  {#if !adding && !knobs && !more && !shell.selected}<p class="tip">{#if ui.mobile}drag <b>⠿</b> to move · <b>×</b> removes · tap for more{:else}drag onto a widget: <b>edge</b> = beside · <b>centre</b> = swap · floats dock at screen edges · <b>×</b> removes · click for options{/if}</p>{/if}
  <div class="bar">
    <span class="nm"><i></i>{#if !ui.mobile}editing{/if} <input class="ren" value={shell.layout.name} aria-label="Layout name" onchange={(e) => shell.rename(e.currentTarget.value)} size={Math.max(6, shell.layout.name.length)} /></span>
    <button type="button" disabled={!shell.canUndo} onclick={() => shell.undo()} aria-label="Undo" title="Undo (⌘Z)"><Icon name="left" size={14} />{#if !ui.mobile}undo{/if}</button>
    <button type="button" disabled={!shell.canRedo} onclick={() => shell.redo()} aria-label="Redo" title="Redo (⇧⌘Z)"><Icon name="right" size={14} /></button>
    <button type="button" onclick={() => { adding = !adding; knobs = false; }} aria-expanded={adding}><Icon name="plus" size={14} />widget</button>
    {#if !ui.mobile}
      <button type="button" onclick={() => { knobs = !knobs; adding = false; }} aria-expanded={knobs}><Icon name="sliders" size={14} />spacing</button>
      <button type="button" onclick={() => shell.duplicate()}><Icon name="copy" size={14} />save copy</button>
      <button type="button" disabled={!shell.canReset} title={shell.canReset ? 'Back to the original' : 'Saved copies have nothing to reset to'} onclick={() => shell.resetLayout()}><Icon name="redo" size={14} />reset</button>
    {:else}
      <button type="button" aria-label="More" aria-expanded={more} onclick={() => { more = !more; adding = false; }}><Icon name="more" size={16} stroke={2.4} /></button>
    {/if}
    <button type="button" class="done" onclick={() => { shell.edit = false; shell.selected = null; }}>done</button>
  </div>
</div>

<style>
  .dock { position: absolute; left: 50%; bottom: 14px; translate: -50% 0; z-index: 60; display: flex; flex-direction: column; align-items: center; gap: 8px; font: 500 12px var(--mono); max-width: calc(100% - 16px); }
  :global(.app[data-mobile='true']) .dock { bottom: auto; top: 0; left: 0; right: 0; translate: none; max-width: none; flex-direction: column-reverse; gap: 6px; }
  :global(.app[data-mobile='true']) .bar { width: 100%; min-height: calc(52px + env(safe-area-inset-top, 0px)); padding: env(safe-area-inset-top, 0px) 6px 0; border-radius: 0; border-width: 0 0 1px; flex-wrap: nowrap; justify-content: flex-start; overflow-x: auto; }
  :global(.app[data-mobile='true']) .nm { flex: 1; min-width: 0; padding: 0 6px; }
  :global(.app[data-mobile='true']) .ren { width: 100%; min-width: 0; font-size: 16px; }
  :global(.app[data-mobile='true']) .sheet { width: calc(100% - 16px); }
  .bar { display: flex; flex-wrap: nowrap; white-space: nowrap; justify-content: center; align-items: center; gap: 2px; padding: 4px; border-radius: 10px; background: rgb(var(--veil) / 0.96); border: 1px solid var(--line-2); box-shadow: 0 16px 40px -14px rgb(0 0 0 / 0.6); animation: din calc(200ms * var(--m, 1)) var(--ease-out); }
  @keyframes din { from { opacity: 0; transform: translateY(8px); } }
  .nm { display: inline-flex; align-items: center; gap: 8px; padding: 0 10px; color: var(--fg-3); }
  .nm i { width: 7px; height: 7px; border-radius: 50%; background: var(--accent); animation: pulse 1.6s ease-in-out infinite; }
  @keyframes pulse { 50% { opacity: 0.35; } }
  .bar button { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 10px; border-radius: 7px; color: var(--fg-2); flex-shrink: 0; }
  .menu { display: flex; flex-direction: column; width: min(260px, calc(100vw - 16px)); padding: 6px; align-self: flex-end; margin-right: 8px; }
  .menu button { display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 0 12px; border-radius: 8px; color: var(--fg); text-align: left; }
  .menu button:active { background: var(--hl-2); }
  .menu button:disabled { opacity: 0.4; }
  .menu :global(svg) { color: var(--fg-3); }
  .bar button:hover, .bar button[aria-expanded='true'] { background: var(--hl-2); color: var(--fg); }
  .bar button:disabled { opacity: 0.35; }
  .ren { border: 0; background: none; outline: none; color: var(--fg); font: 600 12px var(--mono); padding: 2px 4px; border-radius: 4px; max-width: 180px; text-overflow: ellipsis; }
  .ren:hover, .ren:focus { background: var(--hl); }
  .bar .done { background: var(--accent); color: var(--accent-fg); font-weight: 600; margin-left: 4px; }
  @media (pointer: coarse) { .bar button { height: 44px; min-width: 44px; } }
  .sheet { width: min(640px, calc(100vw - 16px)); max-height: 46vh; overflow: auto; padding: 10px; border-radius: 12px; background: rgb(var(--veil) / 0.97); border: 1px solid var(--line-2); box-shadow: 0 20px 50px -16px rgb(0 0 0 / 0.65); animation: din calc(200ms * var(--m, 1)) var(--ease-out); }
  .hd { display: flex; justify-content: space-between; align-items: center; color: var(--fg-3); padding: 0 4px 8px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 4px; }
  .grid button { display: grid; grid-template-columns: auto 1fr; grid-template-rows: auto auto; gap: 0 10px; align-items: center; padding: 8px 10px; border-radius: 8px; text-align: left; border: 1px solid var(--line); }
  .grid button:hover { border-color: var(--accent); background: var(--hl); }
  .grid :global(svg) { grid-row: 1 / 3; color: var(--accent); }
  .grid b { font: 550 12.5px var(--font-ui); color: var(--fg); } .grid small { font: 11px var(--font-ui); color: var(--fg-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tip { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: calc(100vw - 32px); margin: 0; padding: 5px 10px; border-radius: 7px; background: rgb(var(--veil) / 0.85); color: var(--fg-3); font: 500 11px var(--mono); text-align: center; animation: din calc(200ms * var(--m, 1)) var(--ease-out); }
  .tip b { color: var(--fg); font-weight: 600; }
  :global(.app[data-mobile='true']) .tip { position: fixed; left: 50%; translate: -50% 0; bottom: calc(16px + env(safe-area-inset-bottom, 0px)); max-width: calc(100vw - 24px); border: 1px solid var(--line-2); }
  .knobs { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 16px; }
  .knobs label { display: flex; align-items: center; gap: 8px; color: var(--fg-3); } .knobs span { width: 48px; } .knobs input { flex: 1; accent-color: var(--accent); } .knobs output { width: 34px; text-align: right; color: var(--fg); }
</style>
