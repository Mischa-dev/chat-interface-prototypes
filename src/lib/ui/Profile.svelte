<!-- Agent profile (mock "Agent OS" management) and group info. -->
<script lang="ts">
  import Icon from './Icon.svelte';
  import Avatar from './Avatar.svelte';
  import { chat } from '../core/chat.svelte';
  import { rice } from '../core/rice.svelte';
  import { agentById } from '../core/agents.svelte';
  import { modelById } from '../core/models';
  import { rise } from '../core/motion';
  import { toast } from '../core/toast.svelte';
  import { ui } from './ui.svelte';

  const agent = $derived(ui.profile && ui.profile !== 'group' ? agentById(ui.profile) : null);
  const th = $derived(chat.active);
  const members = $derived(th.members.map(agentById).filter((a) => !!a));
  let fileIn = $state<HTMLInputElement>()!;
  const defPrefs = { proactive: true, memory: true, notify: false };
  const prefs = $derived(agent?.prefs ?? defPrefs);
  const replyMode = $derived(th.replyMode ?? 'mentioned');
  let editing = $state(false);

  function reroll() { if (agent && agent.avatar.kind === 'pixel') agent.avatar = { ...agent.avatar, seed: Math.floor(Math.random() * 9999) }; else if (agent) agent.avatar = { kind: 'pixel', seed: Math.floor(Math.random() * 9999), hue: agent.hue }; }
  function initial() { if (agent) agent.avatar = { kind: 'glyph', ch: agent.name.slice(0, 1).toUpperCase() || '?', hue: agent.hue }; }
  /** uploads are downscaled to a 256px data URL so they survive reloads */
  function upload(e: Event) {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!f || !agent) return;
    const a = agent;
    const img = new Image();
    const url = URL.createObjectURL(f);
    img.onload = () => {
      const c = document.createElement('canvas'); const s = 256; c.width = c.height = s;
      const g = c.getContext('2d')!; const k = Math.max(s / img.width, s / img.height);
      g.drawImage(img, (s - img.width * k) / 2, (s - img.height * k) / 2, img.width * k, img.height * k);
      a.avatar = { kind: 'image', src: c.toDataURL('image/jpeg', 0.86) };
      URL.revokeObjectURL(url);
    };
    img.src = url;
  }
  function message(id: string) {
    const t = chat.threads.find((x) => x.kind === 'persona' && x.members[0] === id);
    if (t) chat.select(t.id);
    ui.profile = null;
  }
  function call(e: MouseEvent) {
    if (!agent) return;
    ui.call = { agentId: agent.id, from: { x: e.clientX, y: e.clientY } };
    ui.profile = null;
  }
</script>

<div class="pf">
  <header>
    <button class="ibtn" type="button" aria-label="Close profile" onclick={() => (ui.profile = null)}><Icon name={ui.mobile ? 'down' : 'x'} /></button>
  </header>
  <div class="body scroll-thin" data-scroll>
    {#if agent}
      <div class="hero" in:rise>
        <div class="avwrap">
          <Avatar spec={agent.avatar} size={96} />
          <div class="avtools">
            <button class="ibtn s" type="button" title="Pixel avatar (tap again to reroll)" aria-label="Pixel avatar" onclick={reroll}><Icon name="dice" size={16} /></button>
            <button class="ibtn s" type="button" title="Initial" aria-label="Use initial" onclick={initial}><span class="ini">Aa</span></button>
            <button class="ibtn s" type="button" title="Upload picture" aria-label="Upload picture" onclick={() => fileIn.click()}><Icon name="upload" size={16} /></button>
          </div>
          <input bind:this={fileIn} type="file" accept="image/*" hidden onchange={upload} />
        </div>
        {#if editing}<input class="name" bind:value={agent.name} aria-label="Agent name" />{:else}<h2 class="nm">{agent.name}</h2>{/if}
        <span class="handle">{agent.handle} · <i class="st" data-s={agent.status}></i>{agent.status}</span>
        <div class="acts">
          <button type="button" onclick={() => message(agent.id)}><Icon name="compose" size={18} />Message</button>
          <button type="button" disabled={!agent.canCall} onclick={call}><Icon name="phone" size={18} />Call</button>
          <button type="button" onclick={() => toast('Muted for 1 hour')}><Icon name="moon" size={18} />Mute</button>
        </div>
      </div>

      <section in:rise={{ delay: 60 }}>
        <div class="hrow"><h3>About</h3><button type="button" class="edit" onclick={() => (editing = !editing)}>{editing ? 'Done' : 'Edit'}</button></div>
        {#if editing}
          <label class="ta"><span>Role</span><input bind:value={agent.role} /></label>
          <label class="ta"><span>Bio</span><textarea rows="3" bind:value={agent.bio}></textarea></label>
        {:else}
          <p class="about"><b>{agent.role}</b><br />{agent.bio}</p>
        {/if}
      </section>
      <section in:rise={{ delay: 100 }}>
        <h3>Brain</h3>
        <label class="ta"><span>Model</span>
          <select bind:value={agent.modelId}>{#each chat.models as m (m.id)}<option value={m.id}>{m.name}</option>{/each}</select>
        </label>
        <p class="sub">Runs on {modelById(agent.modelId).name}. Effort and speed follow the agent's own defaults.</p>
      </section>
      <section in:rise={{ delay: 140 }}>
        <h3>Tools</h3>
        <div class="chips">{#each agent.tools as t (t)}<span class="chip">{t}</span>{/each}<button type="button" class="chip add" onclick={() => toast('Tool picker comes from Agent OS (mock)')}><Icon name="plus" size={13} />Add</button></div>
      </section>
      <section in:rise={{ delay: 180 }}>
        <h3>Behaviour</h3>
        {#each [{ k: 'proactive', l: 'Can message first', s: 'Lets the agent start conversations' }, { k: 'memory', l: 'Long-term memory', s: 'Remembers across threads' }, { k: 'notify', l: 'Notify on every reply', s: 'Otherwise only when it needs you' }] as const as o (o.k)}
          <button type="button" class="tog" role="switch" aria-checked={prefs[o.k]} onclick={() => { if (agent) agent.prefs = { ...prefs, [o.k]: !prefs[o.k] }; }}>
            <span class="tl"><b>{o.l}</b><small>{o.s}</small></span><span class="sw"><i></i></span>
          </button>
        {/each}
        <button type="button" class="tog" role="switch" aria-checked={agent.canCall} onclick={() => (agent.canCall = !agent.canCall)}>
          <span class="tl"><b>Voice calls</b><small>Shows the call button in chat</small></span><span class="sw"><i></i></span>
        </button>
      </section>
      <p class="os"><Icon name="agent" size={14} />Managed by Agent OS · mock data</p>
    {:else}
      <div class="hero" in:rise>
        <span class="gstack">{#each members as a, i (a.id)}<span style:--i={i}><Avatar spec={a.avatar} size={64} /></span>{/each}</span>
        <input class="name" bind:value={th.title} aria-label="Group name" />
        <span class="handle">{members.length} agents and you</span>
      </div>
      <section in:rise={{ delay: 60 }}>
        <h3>Members</h3>
        {#each members as a (a.id)}
          <button type="button" class="member" onclick={() => (ui.profile = a.id)}>
            <Avatar spec={a.avatar} size={38} status={a.status} />
            <span class="mt"><b>{a.name}</b><small>{a.role} · {modelById(a.modelId).short}</small></span>
            <Icon name="right" size={16} />
          </button>
        {/each}
        <button type="button" class="member add" onclick={() => toast('Add from your agents (mock)')}><span class="plus"><Icon name="plus" size={18} /></span><span class="mt"><b>Add agent</b></span></button>
      </section>
      <section in:rise={{ delay: 100 }}>
        <h3>Who replies</h3>
        <div class="seg" role="radiogroup" aria-label="Who replies">
          {#each [{ v: 'all', l: 'Everyone' }, { v: 'mentioned', l: 'Relevant' }, { v: 'round', l: 'Round robin' }] as const as o (o.v)}
            <button type="button" role="radio" aria-checked={replyMode === o.v} onclick={() => (th.replyMode = o.v)}>{o.l}</button>
          {/each}
        </div>
        <h3>Display</h3>
        <div class="seg" role="radiogroup" aria-label="Group display">
          {#each [{ v: 'bubbles', l: 'Bubbles' }, { v: 'transcript', l: 'Transcript' }, { v: 'stage', l: 'Stage' }] as const as o (o.v)}
            <button type="button" role="radio" aria-checked={rice.r.groupStyle === o.v} onclick={() => rice.set('groupStyle', o.v)}>{o.l}</button>
          {/each}
        </div>
      </section>
    {/if}
  </div>
</div>

<style>
  .pf { display: flex; flex-direction: column; height: 100%; min-height: 0; }
  header { display: flex; justify-content: flex-end; padding: 8px 8px 0; }
  .body { flex: 1; overflow-y: auto; padding: 0 18px 24px; overscroll-behavior: contain; }
  .hero { display: flex; flex-direction: column; align-items: center; text-align: center; padding: 4px 0 8px; }
  .avwrap { position: relative; }
  .avtools { position: absolute; right: -14px; bottom: -6px; display: flex; flex-direction: column; gap: 4px; }
  .ini { font-size: 11px; font-weight: 650; }
  .avtools .ibtn { background: var(--surf-2); border: 1px solid var(--line); width: 32px; height: 32px; color: var(--fg); }
  .name { margin-top: 14px; border: 0; background: none; text-align: center; font-size: 1.4em; font-weight: 700; color: var(--fg); outline: none; width: 100%; border-radius: 8px; }
  .name:hover, .name:focus { background: var(--hl); }
  .name:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .handle { display: inline-flex; align-items: center; gap: 6px; color: var(--fg-3); font-size: 0.82em; }
  .st { width: 7px; height: 7px; border-radius: 50%; background: #9aa0a6; } .st[data-s='online'] { background: #4ade80; } .st[data-s='busy'] { background: #f59e0b; }
  .acts { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; width: 100%; margin-top: 16px; }
  .acts button { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 10px 0; border-radius: var(--r-md); background: var(--hl); font-size: 0.78em; color: var(--fg-2); transition: transform var(--t2) var(--spring-bouncy), background var(--t1); }
  .acts button:hover { background: var(--hl-2); color: var(--fg); }
  .acts button:active { transform: scale(0.94); }
  .acts button:disabled { opacity: 0.35; }
  section { margin-top: 14px; }
  .nm { margin: 14px 0 0; font-size: 22px; line-height: 28px; font-weight: 650; letter-spacing: -0.02em; }
  .hrow { display: flex; align-items: center; justify-content: space-between; }
  .edit { height: 32px; padding: 0 10px; border-radius: 8px; font-size: 13px; color: var(--accent); }
  @media (pointer: coarse) { .edit { height: 44px; padding: 0 14px; } }
  .about { margin: 0; font-size: var(--t-label); line-height: 1.5; color: var(--fg-2); }
  .about b { color: var(--fg); font-weight: 550; }
  h3 { margin: 16px 0 8px; font-size: var(--t-section); font-weight: 600; color: var(--fg-3); }
  .ta { display: flex; flex-direction: column; gap: 4px; margin-bottom: 10px; font-size: 0.8em; color: var(--fg-3); }
  .ta input, .ta textarea, .ta select { border: 1px solid var(--line); border-radius: var(--r-md); background: var(--hl); color: var(--fg); padding: 9px 11px; font-size: 1.12em; outline: none; resize: vertical; }
  .ta input:focus, .ta textarea:focus { border-color: var(--accent); }
  .ta select option { background: var(--surf-2); }
  .sub { margin: 0; font-size: 0.78em; color: var(--fg-3); }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip { display: inline-flex; align-items: center; gap: 4px; padding: 5px 11px; border-radius: 99px; background: var(--hl); font-size: 0.8em; }
  .chip.add { color: var(--accent); }
  .tog { display: flex; align-items: center; gap: 12px; width: 100%; padding: 8px 0; text-align: left; }
  .tl { flex: 1; display: flex; flex-direction: column; }
  .tl b { font-size: 0.88em; font-weight: 550; }
  .tl small { font-size: 0.75em; color: var(--fg-3); }
  .sw { position: relative; width: 42px; height: 26px; border-radius: 99px; background: var(--hl-2); transition: background var(--t2); flex: none; }
  .sw i { position: absolute; top: 3px; left: 3px; width: 20px; height: 20px; border-radius: 50%; background: white; box-shadow: 0 1px 3px rgb(0 0 0 / 0.3); transition: transform calc(380ms * var(--m, 1)) var(--spring-bouncy); }
  [aria-checked='true'] .sw { background: var(--accent); }
  [aria-checked='true'] .sw i { transform: translateX(16px); }
  .os { display: flex; align-items: center; justify-content: center; gap: 6px; margin-top: 26px; font-size: 0.74em; color: var(--fg-3); }
  .gstack { display: flex; }
  .gstack span { margin-left: -18px; border-radius: 22px; box-shadow: 0 0 0 3px var(--ink); animation: gs calc(500ms * var(--m, 1)) var(--spring-bouncy) both; animation-delay: calc(var(--i) * 70ms); }
  .gstack span:first-child { margin-left: 0; }
  @keyframes gs { from { transform: scale(0.4) translateY(20px); opacity: 0; } }
  .member { display: flex; align-items: center; gap: 12px; width: 100%; padding: 8px; border-radius: var(--r-md); text-align: left; color: var(--fg-3); transition: background var(--t1); }
  .member:hover { background: var(--hl); }
  .mt { flex: 1; display: flex; flex-direction: column; color: var(--fg); }
  .mt b { font-size: 0.9em; font-weight: 600; }
  .mt small { font-size: 0.76em; color: var(--fg-3); }
  .plus { width: 38px; height: 38px; border-radius: 12px; display: grid; place-items: center; border: 1.5px dashed var(--line-2); color: var(--accent); }
  .seg { display: grid; grid-template-columns: repeat(3, 1fr); padding: 3px; border-radius: calc(var(--r-md) + 2px); background: var(--hl); }
  .seg button { height: 32px; border-radius: var(--r-md); font-size: 0.8em; font-weight: 550; color: var(--fg-2); transition: background var(--t2), color var(--t2); }
  .seg button[aria-checked='true'] { background: var(--surf-2); color: var(--fg); box-shadow: 0 1px 3px rgb(0 0 0 / 0.18); }
</style>
