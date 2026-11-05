<script lang="ts">
  import Icon from './Icon.svelte';
  import Avatar from './Avatar.svelte';
  import ModelChip from './ModelChip.svelte';
  import { chat } from '../core/chat.svelte';
  import { rice } from '../core/rice.svelte';
  import { agentById } from '../core/agents.svelte';
  import { fmtKey } from '../core/keys';
  import { modelById } from '../core/models';
  import { ui } from './ui.svelte';

  const th = $derived(chat.active);
  const members = $derived(th.members.map(agentById).filter((a) => !!a));
  const persona = $derived(th.kind === 'persona' ? members[0] : null);
  const canCall = $derived(th.kind !== 'chat' && members.some((a) => a.canCall));
  let callBtn = $state<HTMLButtonElement>();

  function call() {
    const r = callBtn!.getBoundingClientRect();
    ui.call = { agentId: (members.find((a) => a.canCall) ?? members[0]).id, from: { x: r.left + r.width / 2, y: r.top + r.height / 2 } };
  }
  const docked = $derived(!ui.mobile && rice.r.sidebar === 'dock' && ui.sidebar);
</script>

<header class="top">
  <button class="burger" class:x={ui.sidebar && !docked} type="button" aria-label={ui.sidebar ? 'Close sidebar' : 'Open sidebar'} aria-expanded={ui.sidebar} title="Sidebar ({fmtKey(rice.r.keys.sidebar)})" onclick={() => (ui.sidebar = !ui.sidebar)}>
    <i></i><i></i>
  </button>

  <div class="mid">
    {#if persona}
      <button type="button" class="who" onclick={() => (ui.profile = persona.id)} aria-label="Open {persona.name}'s profile">
        <Avatar spec={persona.avatar} size={30} status={persona.status} />
        <span class="wt"><b>{persona.name}</b><small>{chat.typing === persona.id ? 'typing…' : `${persona.status === 'online' ? 'Online' : persona.role} · ${modelById(persona.modelId).short}`}</small></span>
      </button>
    {:else if th.kind === 'group'}
      <button type="button" class="who" onclick={() => (ui.profile = 'group')} aria-label="Group info for {th.title}">
        <span class="stack">{#each members.slice(0, 3) as a, i (a.id)}<span style:--i={i}><Avatar spec={a.avatar} size={24} /></span>{/each}</span>
        <span class="wt"><b>{th.title}</b><small>{chat.typing && agentById(chat.typing) ? `${agentById(chat.typing)?.name} is typing…` : `${members.length} agents`}</small></span>
      </button>
    {:else if rice.r.modelSpot === 'top' || (ui.mobile && rice.r.modelSpot === 'auto')}
      <ModelChip variant="top" />
    {:else if th.messages.length}
      <span class="title">{th.title}</span>
    {/if}
  </div>

  <div class="right">
    {#if canCall}
      <button bind:this={callBtn} class="ibtn" type="button" aria-label="Call" title="Call" onclick={call}><Icon name="phone" size={19} /></button>
    {:else if th.kind === 'chat' && th.messages.length}
      <button class="ibtn" type="button" aria-label="New chat" title="New chat ({fmtKey(rice.r.keys.newChat)})" onclick={() => chat.newChat()}><Icon name="compose" size={19} /></button>
    {/if}
  </div>
</header>

<style>
  .top { position: absolute; top: 0; left: 0; right: 0; z-index: 20; height: calc(var(--top-h) + env(safe-area-inset-top, 0px)); padding: env(safe-area-inset-top, 0px) 12px 0; background: linear-gradient(to bottom, rgb(var(--veil) / 0.5), rgb(var(--veil) / 0.18) 70%, transparent); display: grid; grid-template-columns: 44px 1fr 44px; gap: 8px; align-items: center; pointer-events: none; }
  .top > * { pointer-events: auto; }
  .burger { position: relative; width: 44px; height: 44px; margin-left: -8px; border-radius: 12px; transition: background var(--t1); }
  .burger:hover { background: var(--hl); }
  .burger i { position: absolute; left: 13px; height: 1.75px; border-radius: 2px; background: var(--fg); transition: transform calc(380ms * var(--m, 1)) var(--spring-bouncy), width calc(300ms * var(--m, 1)) var(--ease-out), top calc(300ms * var(--m, 1)) var(--ease-out); }
  .burger i:nth-child(1) { top: 17.5px; width: 18px; }
  .burger i:nth-child(2) { top: 24.5px; width: 11px; }
  .burger:hover i:nth-child(2) { width: 18px; }
  .burger.x i { top: 21px; width: 18px; }
  .burger.x i:nth-child(1) { transform: rotate(45deg); }
  .burger.x i:nth-child(2) { transform: rotate(-45deg); }
  .mid { display: flex; justify-content: center; align-items: center; gap: 8px; min-width: 0; }
  .who { display: inline-flex; align-items: center; gap: 10px; padding: 4px 12px 4px 5px; border-radius: 999px; min-width: 0; transition: background var(--t1), transform var(--t2) var(--ease-out); }
  .who:hover { background: var(--hl); }
  .who:active { transform: scale(0.97); }
  .wt { display: flex; flex-direction: column; align-items: flex-start; line-height: 1.15; min-width: 0; }
  .wt b { font-size: 15px; line-height: 20px; font-weight: 600; letter-spacing: -0.01em; }
  .wt small { font-size: 12px; line-height: 16px; color: var(--fg-3); white-space: nowrap; }
  .stack { display: flex; }
  .stack span { margin-left: -9px; border-radius: 9px; box-shadow: 0 0 0 2px var(--ink); z-index: calc(3 - var(--i)); }
  .stack span:first-child { margin-left: 0; }
  .title { font-size: 0.82em; color: var(--fg-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 46ch; }
  .right { display: flex; justify-content: flex-end; margin-right: -8px; }
  .right :global(.ibtn) { width: 44px; height: 44px; }
</style>
