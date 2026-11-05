<script lang="ts">
  import Icon from '../ui/Icon.svelte';
  import Avatar from '../ui/Avatar.svelte';
  import { chat } from '../core/chat.svelte';
  import { rice } from '../core/rice.svelte';
  import { agentById } from '../core/agents.svelte';
  import { modelById } from '../core/models';
  import { ui } from '../ui/ui.svelte';
  import { shell } from '../shell/shell.svelte';
  import { metrics } from './metrics.svelte';
  import { tick } from './store.svelte';
  import { fmtKey } from '../core/keys';

  let { props, phone = false }: { props: Record<string, unknown>; phone?: boolean } = $props();
  const items = $derived((props.items as string[] | undefined) ?? ['menu', 'crumb', 'spacer', 'ctx', 'model']);
  const th = $derived(chat.active);
  const members = $derived(th.members.map(agentById).filter((a) => !!a));
  const persona = $derived(th.kind === 'persona' ? members[0] : null);
  const canCall = $derived(th.kind !== 'chat' && members.some((a) => a.canCall));
  const time = $derived(new Date(tick.now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }));
  let callBtn = $state<HTMLButtonElement>();
  let modelBtn = $state<HTMLButtonElement>();
  const lv = $derived(({ low: 1, medium: 2, high: 3, max: 4 } as const)[chat.effort]);

  function call() {
    const r = callBtn!.getBoundingClientRect();
    ui.call = { agentId: (members.find((a) => a.canCall) ?? members[0]).id, from: { x: r.left + r.width / 2, y: r.top + r.height / 2 } };
  }
</script>

<div class="st" class:phone>
  {#each items as it, i (it + i)}
    {#if it === 'menu'}
      <button class="ic" type="button" aria-label="Threads" aria-expanded={ui.sidebar} onclick={() => (ui.sidebar = !ui.sidebar)}><i></i><i></i></button>
    {:else if it === 'workspaces'}
      <span class="ws" role="tablist" aria-label="Layouts">{#each shell.layouts as l (l.id)}<button type="button" role="tab" aria-selected={l.id === shell.activeId} title={l.name} aria-label={l.name} onclick={() => shell.use(l.id)}></button>{/each}</span>
    {:else if it === 'crumb'}
      {#if persona}
        <button type="button" class="who" onclick={() => (ui.profile = persona.id)}><Avatar spec={persona.avatar} size={20} status={persona.status} /><b>{persona.name}</b><span class="d">{chat.typing === persona.id ? 'typing…' : modelById(persona.modelId).short.toLowerCase()}</span></button>
      {:else if th.kind === 'group'}
        <button type="button" class="who" onclick={() => (ui.profile = 'group')}><span class="stack">{#each members.slice(0, 3) as a (a.id)}<Avatar spec={a.avatar} size={18} />{/each}</span><b>{th.title}</b><span class="d">{chat.typing && agentById(chat.typing) ? `${agentById(chat.typing)?.name.toLowerCase()} typing…` : `${members.length} agents`}</span></button>
      {:else}
        <span class="crumb">{#if !phone}<span class="d">nook /</span> {/if}<b>{th.messages.length ? th.title : 'new chat'}</b></span>
      {/if}
    {:else if it === 'spacer'}
      <span class="grow"></span>
    {:else if it === 'model'}
      <button bind:this={modelBtn} type="button" class="tok" data-model-anchor aria-label="Model {chat.model.name}, {chat.effort}" aria-expanded={ui.panel === 'model'} onclick={() => ui.open('model', modelBtn ?? null)}>
        <b>{chat.model.short.toLowerCase()}</b><span class="d">· {chat.model.caps.effort.length ? chat.effort : '—'}</span>{#if chat.speed === 'fast'}<span class="w-acc">· fast</span>{/if}
      </button>
    {:else if it === 'ctx'}
      <span class="tok d" title="Context used">ctx {metrics.ctxPct}%</span>
    {:else if it === 'rate'}
      <span class="tok d" title="Output rate">{chat.busy ? metrics.rate : '–'} t/s</span>
    {:else if it === 'agents'}
      <span class="tok d">{metrics.live} live</span>
    {:else if it === 'queue'}
      {#if chat.queue.length}<span class="tok w-acc">{chat.queue.length} queued</span>{/if}
    {:else if it === 'scene'}
      <button type="button" class="tok d" onclick={() => (ui.scenes = true)}>{rice.scene.name.toLowerCase()}</button>
    {:else if it === 'clock'}
      <span class="tok">{time}</span>
    {:else if it === 'new'}
      <button type="button" class="ic" aria-label="New chat" onclick={() => chat.newChat()}><Icon name="compose" size={16} /></button>
    {:else if it === 'readouts'}
      <div class="ro">
        <button type="button" data-model-anchor onclick={(e) => ui.open('model', e.currentTarget)}><small>model</small><b class="w-acc">{chat.model.short.toLowerCase()}</b></button>
        <div><small>effort</small><span class="bars">{#each [1, 2, 3, 4] as k (k)}<i class:on={k <= lv}></i>{/each}</span></div>
        {#if !phone}<div><small>context</small><b>{metrics.ctxPct}%</b></div><div><small>rate</small><b>{metrics.rate} t/s</b></div><div><small>agents</small><b>{metrics.live} live</b></div>{/if}
        <span class="grow"></span>
      </div>
    {/if}
  {/each}
  {#if phone && shell.layout.phone.pages.length > 1}<button type="button" class="wsb" onclick={() => (shell.page = 1)} aria-label="Open workspace page">workspace<span>›</span></button>{/if}
  {#if !props.hideEdit}<button type="button" class="lay" class:on={shell.edit} aria-pressed={shell.edit} aria-label="Edit layout" title="Edit layout: move, add, remove widgets ({fmtKey(rice.r.keys.edit)})" onclick={() => { shell.edit = !shell.edit; shell.selected = null; }}><Icon name="layers" size={phone ? 17 : 13} />{#if !phone}<span>layout</span>{/if}</button>{/if}
  {#if canCall}<button bind:this={callBtn} class="ic" type="button" aria-label="Call" onclick={call}><Icon name="phone" size={16} /></button>{/if}
</div>

<style>
  .st { display: flex; align-items: center; gap: 14px; height: 100%; min-height: 36px; padding: 0 14px; font: 500 11.5px var(--mono); color: var(--fg-2); white-space: nowrap; overflow: hidden; }
  .st.phone { min-height: 52px; padding: env(safe-area-inset-top, 0px) 6px 0; gap: 10px; font-size: 12.5px; }
  .grow { flex: 1; }
  .d { color: var(--fg-3); }
  b { color: var(--fg); font-weight: 600; }
  .ic { position: relative; display: grid; place-items: center; width: 30px; height: 30px; border-radius: 6px; color: var(--fg-2); flex: none; }
  .phone .ic { width: 44px; height: 44px; }
  .ic:hover { background: var(--hl); color: var(--fg); }
  .ic > i { position: absolute; left: 50%; width: 14px; height: 1.5px; margin-left: -7px; background: currentColor; border-radius: 2px; transition: transform var(--t2) var(--ease-out), width var(--t2); }
  .ic > i:first-child { top: calc(50% - 3.5px); }
  .ic > i:last-child { top: calc(50% + 2.5px); width: 9px; }
  .ic[aria-expanded='true'] > i:first-child { transform: translateY(3px) rotate(45deg); }
  .ic[aria-expanded='true'] > i:last-child { width: 14px; transform: translateY(-3px) rotate(-45deg); }
  .crumb { overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  .phone .crumb { flex: 1; }
  .who { display: inline-flex; align-items: center; gap: 8px; min-width: 0; padding: 4px 8px 4px 4px; border-radius: 6px; }
  .who:hover { background: var(--hl); }
  .who .d { overflow: hidden; text-overflow: ellipsis; }
  .phone .who { flex: 1; }
  .phone .who .d { display: none; }
  .who b { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .who :global(.av), .who .stack { flex-shrink: 0; }
  .stack { display: inline-flex; } .stack :global(.av) { margin-left: -6px; } .stack :global(.av:first-child) { margin-left: 0; }
  .tok { display: inline-flex; align-items: center; gap: 5px; padding: 3px 6px; border-radius: 5px; }
  button.tok:hover { background: var(--hl); color: var(--fg); }
  .phone .tok[data-model-anchor] { min-height: 40px; }
  .ws { display: inline-flex; gap: 5px; }
  .ws button { width: 8px; height: 8px; border-radius: 2px; background: var(--hl-2); transition: width var(--t2) var(--ease-out), background var(--t2); }
  .ws button[aria-selected='true'] { width: 20px; background: var(--accent); }
  .wsb { display: inline-flex; align-items: center; gap: 2px; height: 44px; padding: 0 8px; border-radius: 8px; font: 500 12px var(--mono); color: var(--fg-3); flex: none; }
  .wsb span { color: var(--accent); font-size: 15px; }
  .wsb:active { background: var(--hl); }
  .lay { display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 8px; border-radius: 6px; color: var(--fg-3); flex: none; }
  .lay:hover { background: var(--hl); color: var(--fg); }
  .lay.on { color: var(--accent); background: color-mix(in srgb, var(--accent) 14%, transparent); }
  .phone .lay { width: 44px; height: 44px; padding: 0; justify-content: center; }
  .ro { display: flex; align-items: stretch; height: 100%; flex: 1; margin: 0 -14px; }
  .ro > * { display: flex; flex-direction: column; justify-content: center; gap: 3px; padding: 7px 14px; border-right: 1px solid var(--line); text-align: left; }
  .ro > .grow { border: 0; }
  .ro small { font-size: 9.5px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--fg-3); }
  .ro b { font-size: 13px; }
  .bars { display: flex; gap: 2px; } .bars i { width: 10px; height: 7px; background: var(--hl-2); } .bars i.on { background: var(--accent); }
</style>
