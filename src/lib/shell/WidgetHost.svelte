<!-- Frames one widget, measures it, and (in edit mode) lets you select it. -->
<script lang="ts">
  import { onMount, type Component } from 'svelte';
  import { registry } from './registry';
  import { shell } from './shell.svelte';
  import EditBar from './EditBar.svelte';
  import { dnd } from './dnd.svelte';
  import type { Frame, WidgetType } from './layout';
  import LogW from '../widgets/LogW.svelte';
  import ComposerW from '../widgets/ComposerW.svelte';
  import StatusW from '../widgets/StatusW.svelte';
  import ThreadsW from '../widgets/ThreadsW.svelte';
  import InspectorW from '../widgets/InspectorW.svelte';
  import AgentsW from '../widgets/AgentsW.svelte';
  import ClockW from '../widgets/ClockW.svelte';
  import FetchW from '../widgets/FetchW.svelte';
  import NotesW from '../widgets/NotesW.svelte';
  import KeysW from '../widgets/KeysW.svelte';
  import SceneW from '../widgets/SceneW.svelte';
  import ArtifactW from '../widgets/ArtifactW.svelte';
  import QueueW from '../widgets/QueueW.svelte';
  import WeatherW from '../widgets/WeatherW.svelte';
  import AgendaW from '../widgets/AgendaW.svelte';
  import TasksW from '../widgets/TasksW.svelte';
  import PomodoroW from '../widgets/PomodoroW.svelte';
  import UsageW from '../widgets/UsageW.svelte';
  import MusicW from '../widgets/MusicW.svelte';
  import QuoteW from '../widgets/QuoteW.svelte';
  import ImageW from '../widgets/ImageW.svelte';
  import LauncherW from '../widgets/LauncherW.svelte';
  import CalendarW from '../widgets/CalendarW.svelte';
  import SpacerW from '../widgets/SpacerW.svelte';

  // the component map is the extension point: register a type in registry.ts and add it here
  const map: Record<WidgetType, Component<any>> = {
    log: LogW, composer: ComposerW, status: StatusW, threads: ThreadsW, inspector: InspectorW, agents: AgentsW, clock: ClockW, fetch: FetchW,
    notes: NotesW, keys: KeysW, scene: SceneW, artifact: ArtifactW, queue: QueueW, weather: WeatherW, agenda: AgendaW, tasks: TasksW,
    pomodoro: PomodoroW, usage: UsageW, music: MusicW, quote: QuoteW, image: ImageW, launcher: LauncherW, calendar: CalendarW, spacer: SpacerW
  };

  let { node, phone = false, floating = false }: { node: { id: string; type: WidgetType; props: Record<string, unknown>; frame: Frame }; phone?: boolean; floating?: boolean } = $props();
  let el = $state<HTMLDivElement>();
  let w = $state(0), h = $state(0);
  onMount(() => {
    const ro = new ResizeObserver(([e]) => { w = e.contentRect.width; h = e.contentRect.height; });
    ro.observe(el!);
    return () => ro.disconnect();
  });
  const C = $derived(map[node.type] ?? SpacerW);
  const meta = $derived(registry[node.type] ?? registry.spacer);
  const sel = $derived(shell.edit && shell.selected === node.id);
</script>

<div
  bind:this={el}
  class="frame"
  data-style={node.frame.style}
  data-type={node.type}
  data-wid={node.id}
  data-name={meta.name}
  data-tiled={floating ? undefined : ''}
  class:sel
  class:editing={shell.edit}
  class:floating
  class:src={dnd.active && dnd.src === node.id}
  class:landed={shell.landed === node.id}
  style:--fo={node.frame.opacity ?? 1}
  style:--fpad={node.frame.pad != null ? `${node.frame.pad}px` : null}
>
  {#if node.frame.title && node.frame.style !== 'none' && node.type !== 'spacer'}
    <div class="ft" data-drag-handle>{meta.name.toLowerCase()}<span class="sp"></span>{#if floating && shell.edit}<span class="grip">⠿</span>{/if}</div>
  {/if}
  <div class="fb"><C props={node.props} id={node.id} {w} {h} {phone} /></div>
  {#if shell.edit}
    <button type="button" class="hit" class:sel aria-label="Select {meta.name}" title={floating ? 'Drag to move · click for options' : 'Drag to rearrange · click for options'} onpointerdown={(e) => { if (!floating && !phone) dnd.start(e, node.id, meta.name, phone); }} onclick={() => { if (!dnd.consumed()) shell.selected = node.id; }} data-drag-handle></button>
    <div class="ectl" class:sel>
      <span class="grip" role="button" tabindex="-1" aria-label="Drag {meta.name}" title={floating ? 'Drag to move · drop at the screen edge to dock' : 'Drag onto another widget: edge = beside, centre = swap'} data-drag-handle={floating ? '' : undefined} onpointerdown={(e) => { if (!floating) { e.stopPropagation(); dnd.start(e, node.id, meta.name, phone, phone ? 4 : 2); } }}>⠿<b>{meta.name.toLowerCase()}</b></span>
      <button type="button" class="x" aria-label="Remove {meta.name}" title="Remove" onpointerdown={(e) => e.stopPropagation()} onclick={() => shell.remove(node.id, phone)}>×</button>
    </div>
    {#if sel}<EditBar {node} {phone} {floating} anchor={el} />{/if}
  {/if}
</div>

<style>
  .frame { position: relative; height: 100%; min-height: 0; min-width: 0; display: flex; flex-direction: column; border-radius: var(--tile-r); transition: background var(--t2), border-color var(--t2), box-shadow var(--t2); }
  .fb { flex: 1; min-height: 0; padding: var(--fpad, 0); display: flex; flex-direction: column; }
  .fb > :global(*) { flex: 1; min-height: 0; }
  .frame[data-type='composer'] .fb > :global(*), .frame[data-type='status'] .fb > :global(*), .frame[data-type='keys'] .fb > :global(*) { flex: none; }
  .frame[data-style='scrim'] { background: radial-gradient(120% 100% at 50% 50%, rgb(var(--veil) / calc(0.55 * var(--fo))), rgb(var(--veil) / calc(0.2 * var(--fo))) 70%, transparent); }
  .frame[data-style='tile'] { background: rgb(var(--veil) / calc(0.74 * var(--fo))); border: var(--tile-b) solid var(--line); backdrop-filter: blur(var(--tile-blur)); -webkit-backdrop-filter: blur(var(--tile-blur)); overflow: hidden; }
  .frame[data-style='panel'] { background: rgb(var(--veil) / calc(0.9 * var(--fo))); border: var(--tile-b) solid var(--line-2); border-radius: 0; overflow: hidden; }
  .frame[data-style='glass'] { background: rgb(var(--veil) / calc(0.42 * var(--fo))); border: 1px solid rgb(255 255 255 / 0.08); backdrop-filter: blur(calc(var(--tile-blur) + 10px)) saturate(1.4); -webkit-backdrop-filter: blur(calc(var(--tile-blur) + 10px)) saturate(1.4); border-radius: calc(var(--tile-r) + 4px); box-shadow: 0 18px 50px -24px rgb(0 0 0 / 0.6); overflow: hidden; }
  .ft { display: flex; align-items: center; height: 28px; padding: 0 12px; flex: none; font: 500 10.5px var(--mono); color: var(--fg-3); border-bottom: 1px solid var(--line); letter-spacing: 0.02em; }
  .sp { flex: 1; }
  .grip { cursor: grab; }
  .frame.editing { overflow: visible; }
  .frame.editing > .fb { overflow: hidden; border-radius: inherit; }
  .frame.sel { z-index: 50; }
  .hit { position: absolute; inset: 0; z-index: 5; border-radius: inherit; border: 1px dashed color-mix(in srgb, var(--fg) 22%, transparent); background: rgb(var(--veil) / 0.08); cursor: pointer; transition: background var(--t1), border-color var(--t1); }
  .hit:hover { background: color-mix(in srgb, var(--accent) 8%, transparent); border-color: color-mix(in srgb, var(--accent) 60%, transparent); }
  .hit.sel { border: 1.5px solid var(--accent); background: color-mix(in srgb, var(--accent) 6%, transparent); }
  .floating .hit { cursor: move; }
  .frame.editing:not(.floating):not(.sel) .hit { cursor: grab; }
  /* always-visible edit controls: grip + name (drag) and remove */
  .ectl { position: absolute; inset: 0; z-index: 6; pointer-events: none; display: flex; justify-content: space-between; align-items: flex-start; padding: 5px; border-radius: inherit; overflow: hidden; }
  .ectl > * { pointer-events: auto; }
  .grip { display: inline-flex; align-items: center; gap: 6px; height: 24px; max-width: calc(100% - 40px); padding: 0 9px 0 7px; border-radius: 6px; background: rgb(var(--veil) / 0.88); border: 1px solid var(--line-2); color: var(--fg-3); font: 500 11px var(--mono); cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none; transition: color var(--t1), border-color var(--t1); }
  .grip b { font-weight: 500; color: var(--fg-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .grip:hover, .ectl.sel .grip { color: var(--accent); border-color: color-mix(in srgb, var(--accent) 55%, transparent); }
  .x { display: grid; place-items: center; width: 24px; height: 24px; border-radius: 6px; background: rgb(var(--veil) / 0.88); border: 1px solid var(--line-2); color: var(--fg-2); font: 400 16px/1 var(--font-ui); transition: color var(--t1), background var(--t1), border-color var(--t1); }
  .x:hover { color: var(--danger); border-color: color-mix(in srgb, var(--danger) 60%, transparent); }
  @media (pointer: coarse) { .ectl { padding: 4px; } .grip { height: 44px; padding: 0 14px 0 12px; font-size: 12px; } .x { width: 44px; height: 44px; font-size: 20px; } }
  .frame.src { opacity: 0.45; }
  .frame.landed > .hit { animation: land calc(900ms * var(--m, 1)) var(--ease-out); }
  @keyframes land { 0%, 35% { border: 1.5px solid var(--accent); background: color-mix(in srgb, var(--accent) 18%, transparent); } }
</style>
