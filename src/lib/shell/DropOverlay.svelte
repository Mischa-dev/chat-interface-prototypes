<!-- Visual feedback while dragging a widget: drop preview, ghost chip, float target. -->
<script lang="ts">
  import { dnd } from './dnd.svelte';
  const verb = $derived(
    !dnd.target ? '' : dnd.target.zone === 'center' ? `swap with ${dnd.target.name}` : `${dnd.target.zone === 'left' || dnd.target.zone === 'right' ? 'beside' : dnd.target.zone === 'top' ? 'above' : 'below'} ${dnd.target.name}`
  );
</script>

{#if dnd.active}
  <div class="dz" aria-hidden="true">
    {#if !dnd.phone}<div class="flt" class:on={dnd.floatHover} data-drop-float>⧉ drop here to float</div>{/if}
    {#if dnd.target}
      {@const r = dnd.target.rect}
      <div class="pv" class:swap={dnd.target.zone === 'center'} style:left="{r.x}px" style:top="{r.y}px" style:width="{r.w}px" style:height="{r.h}px"><span>{verb}</span></div>
    {/if}
    <div class="ghost" style:left="{dnd.x}px" style:top="{dnd.y}px">⠿ {dnd.name.toLowerCase()}</div>
  </div>
{/if}

<style>
  .dz { position: fixed; inset: 0; z-index: 90; pointer-events: none; font: 500 11.5px var(--mono); }
  .pv { position: fixed; display: grid; place-items: center; border: 2px solid var(--accent); border-radius: var(--tile-r, 6px); background: color-mix(in srgb, var(--accent) 16%, transparent); transition: left 120ms var(--ease-out), top 120ms var(--ease-out), width 120ms var(--ease-out), height 120ms var(--ease-out); }
  .pv.swap { border-style: dashed; background: color-mix(in srgb, var(--accent) 9%, transparent); }
  .pv span { padding: 4px 9px; border-radius: 6px; background: rgb(var(--veil) / 0.92); color: var(--fg); border: 1px solid var(--line-2); }
  .ghost { position: fixed; translate: 12px 12px; padding: 5px 10px; border-radius: 6px; background: var(--accent); color: var(--accent-fg); box-shadow: 0 10px 30px -10px rgb(0 0 0 / 0.6); white-space: nowrap; }
  .flt { position: fixed; top: 14px; left: 50%; translate: -50% 0; pointer-events: auto; padding: 10px 18px; border-radius: 10px; border: 1.5px dashed color-mix(in srgb, var(--fg) 35%, transparent); background: rgb(var(--veil) / 0.9); color: var(--fg-2); transition: border-color var(--t1), color var(--t1), background var(--t1); animation: fin 160ms var(--ease-out); }
  .flt.on { border-color: var(--accent); border-style: solid; color: var(--fg); background: color-mix(in srgb, var(--accent) 20%, rgb(var(--veil) / 0.92)); }
  @keyframes fin { from { opacity: 0; translate: -50% -6px; } }
  :global(html.dragging), :global(html.dragging *) { cursor: grabbing !important; user-select: none; }
</style>
