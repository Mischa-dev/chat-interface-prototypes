<script lang="ts">
  import { tick } from 'svelte';
  import Icon from './Icon.svelte';
  import Avatar from './Avatar.svelte';
  import SceneCanvas from '../scenes/SceneCanvas.svelte';
  import { chat } from '../core/chat.svelte';
  import { rice } from '../core/rice.svelte';
  import { agentById } from '../core/agents.svelte';
  import { fmtKey } from '../core/keys';
  import { relTime } from '../core/util';
  import { rise } from '../core/motion';
  import { ui } from './ui.svelte';
  import { shell } from '../shell/shell.svelte';
  import type { Thread } from '../core/types';

  let { variant }: { variant: 'panel' | 'rail' } = $props();
  let q = $state('');
  let searching = $state(false);
  let searchEl = $state<HTMLInputElement>();
  async function toggleSearch() { searching = !searching; if (!searching) q = ''; else { await tick(); searchEl?.focus(); } }

  const match = (t: Thread) => !q || t.title.toLowerCase().includes(q.toLowerCase()) || t.messages.some((m) => m.text.toLowerCase().includes(q.toLowerCase()));
  const sorted = $derived([...chat.threads].filter(match).sort((a, b) => b.updatedAt - a.updatedAt));
  const sections = $derived([
    { id: 'pinned', label: 'Pinned', items: sorted.filter((t) => t.pinned) },
    { id: 'agents', label: 'Agents', items: sorted.filter((t) => !t.pinned && t.kind === 'persona') },
    { id: 'groups', label: 'Groups', items: sorted.filter((t) => !t.pinned && t.kind === 'group') },
    { id: 'chats', label: 'Chats', items: sorted.filter((t) => !t.pinned && t.kind === 'chat' && (t.messages.length || t.id === chat.activeId)) }
  ].filter((s) => s.items.length));

  const preview = (t: Thread) => {
    const m = [...t.messages].reverse().find((x) => x.author !== 'system');
    if (!m) return 'No messages yet';
    const who = m.author === 'me' ? 'You: ' : t.kind === 'group' ? `${agentById(m.author)?.name ?? ''}: ` : '';
    return who + m.text.replace(/[#*>`_]/g, '').replace(/\s+/g, ' ').slice(0, 80);
  };
  function open(id: string) { chat.select(id); if (ui.mobile || rice.r.sidebar !== 'dock') ui.sidebar = false; }
  function newChat() { chat.newChat(); if (ui.mobile || rice.r.sidebar !== 'dock') ui.sidebar = false; }
</script>

{#if variant === 'rail'}
  <nav class="rail" aria-label="Quick switcher">
    <button class="ibtn" type="button" aria-label="New chat" title="New chat ({fmtKey(rice.r.keys.newChat)})" onclick={newChat}><Icon name="compose" /></button>
    <span class="sep"></span>
    {#each sorted.filter((t) => t.kind !== 'chat' || t.pinned).slice(0, 8) as t (t.id)}
      <button class="rb" class:on={t.id === chat.activeId} type="button" aria-label={t.title} title={t.title} onclick={() => chat.select(t.id)}>
        {#if t.kind === 'persona' && agentById(t.members[0])}<Avatar spec={agentById(t.members[0])!.avatar} size={30} />
        {:else if t.kind === 'group'}<span class="mini">{#each t.members.slice(0, 2) as id (id)}<Avatar spec={agentById(id)!.avatar} size={18} />{/each}</span>
        {:else}<span class="glyph">{t.title.slice(0, 1)}</span>{/if}
        {#if t.unread}<i class="ub"></i>{/if}
      </button>
    {/each}
    <span class="grow"></span>
    <button class="ibtn" type="button" aria-label="Scenes" title="Scenes ({fmtKey(rice.r.keys.scenes)})" onclick={() => (ui.scenes = true)}><Icon name="mountain" /></button>
    <button class="ibtn" type="button" aria-label="Edit layout" title="Edit layout ({fmtKey(rice.r.keys.edit)})" onclick={() => { shell.edit = !shell.edit; shell.selected = null; }}><Icon name="layers" /></button>
    <button class="ibtn" type="button" aria-label="Customize" title="Customize ({fmtKey(rice.r.keys.customize)})" onclick={() => (ui.customize = !ui.customize)}><Icon name="brush" /></button>
  </nav>
{:else}
  <nav class="side" aria-label="Threads">
    <div class="head">
      <span class="brand"><i></i>nook</span>
      <button class="ibtn" type="button" aria-label="Search" aria-pressed={searching} onclick={toggleSearch}><Icon name="search" size={18} /></button>
      <button class="ibtn" type="button" aria-label="New chat" title="New chat ({fmtKey(rice.r.keys.newChat)})" onclick={newChat}><Icon name="compose" size={18} /></button>
      {#if ui.mobile && rice.r.sidebar === 'rail'}<button class="ibtn" type="button" aria-label="Close sidebar" onclick={() => (ui.sidebar = false)}><Icon name="x" size={18} /></button>{/if}
    </div>
    {#if searching}
      <label class="search" in:rise={{ y: -6 }}><Icon name="search" size={15} /><input bind:this={searchEl} placeholder="Search threads" bind:value={q} onkeydown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); toggleSearch(); } }} /></label>
    {/if}

    <div class="list scroll-thin">
      {#each sections as s, si (s.id)}
        <section in:rise={{ delay: si * 40 }}>
          <h4>{s.label}</h4>
          {#each s.items as t (t.id)}
            <div class="row" class:on={t.id === chat.activeId}>
              <button class="item" type="button" onclick={() => open(t.id)} aria-current={t.id === chat.activeId ? 'page' : undefined}>
                <span class="lead" class:empty={t.kind === 'chat'}>
                  {#if t.kind === 'persona' && agentById(t.members[0])}<Avatar spec={agentById(t.members[0])!.avatar} size={36} />
                  {:else if t.kind === 'group'}<span class="grpav">{#each t.members.slice(0, 3) as id, i (id)}<span style:--i={i}><Avatar spec={agentById(id)!.avatar} size={20} /></span>{/each}</span>
                  {/if}
                </span>
                <span class="txt">
                  <span class="l1"><b>{t.title}</b><time>{relTime(t.updatedAt)}</time></span>
                  {#if t.kind !== 'chat' || rice.r.density !== 'compact'}<span class="l2">{preview(t)}</span>{/if}
                </span>
                {#if t.unread}<span class="badge">{t.unread}</span>{/if}
              </button>
              <span class="acts">
                <button class="ibtn s" type="button" aria-label={t.pinned ? 'Unpin' : 'Pin'} title={t.pinned ? 'Unpin' : 'Pin'} onclick={() => chat.togglePin(t.id)}><Icon name="pin" size={14} /></button>
                <button class="ibtn s" type="button" aria-label="Delete" title="Delete" onclick={() => chat.removeThread(t.id)}><Icon name="trash" size={14} /></button>
              </span>
            </div>
          {/each}
        </section>
      {/each}
    </div>

    <div class="foot">
      <button class="scenebtn" type="button" onclick={() => { ui.scenes = true; if (ui.mobile) ui.sidebar = false; }} aria-label="Change scene">
        <span class="sthumb"><SceneCanvas id={rice.r.scene} thumb animate={false} /></span>
        <span class="st"><b>{rice.scene.name}</b><small>{ui.mobile ? 'Tap to change scene' : `Scene · ${fmtKey(rice.r.keys.scenes)}`}</small></span>
      </button>
      <button class="ibtn" type="button" aria-label="Edit layout" title="Edit layout ({fmtKey(rice.r.keys.edit)})" onclick={() => { shell.edit = true; shell.selected = null; ui.sidebar = false; }}><Icon name="layers" size={18} /></button>
      <button class="ibtn" type="button" aria-label="Toggle dark mode" title="Light / dark" onclick={() => rice.set('mode', rice.dark ? 'light' : 'dark')}><Icon name={rice.dark ? 'sun' : 'moon'} size={18} /></button>
      <button class="ibtn" type="button" aria-label="Customize" title="Customize ({fmtKey(rice.r.keys.customize)})" onclick={() => { ui.customize = true; if (ui.mobile) ui.sidebar = false; }}><Icon name="brush" size={18} /></button>
    </div>
  </nav>
{/if}

<style>
  .side { display: flex; flex-direction: column; height: 100%; min-height: 0; padding-top: env(safe-area-inset-top, 0px); }
  .head { display: flex; align-items: center; gap: 2px; padding: 12px 10px 8px 16px; }
  .brand { flex: 1; display: inline-flex; align-items: center; gap: 8px; font: 600 14px var(--mono); }
  .brand i { width: 8px; height: 8px; border-radius: 50%; background: var(--fg); opacity: 0.85; }
  .search:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; }
  .search { display: flex; align-items: center; gap: 8px; margin: 0 12px 6px; padding: 0 10px; height: 36px; border-radius: var(--r-md); background: var(--hl); color: var(--fg-3); }
  .search input { flex: 1; border: 0; background: none; outline: none; color: var(--fg); }
  .list { flex: 1; overflow-y: auto; padding: 0 6px 12px; overscroll-behavior: contain; }
  section + section { margin-top: 14px; }
  h4 { margin: 10px 10px 6px; font: 500 11.5px var(--mono); color: var(--fg-3); text-transform: lowercase; }
  .row { position: relative; border-radius: var(--r-md); transition: background var(--t1); }
  .row:hover { background: var(--hl); }
  .row.on { background: var(--hl-2); }
  .row.on::before { content: ''; position: absolute; left: -8px; top: 30%; bottom: 30%; width: 3px; border-radius: 0 3px 3px 0; background: var(--accent); animation: ind calc(400ms * var(--m, 1)) var(--spring-bouncy); }
  @keyframes ind { from { transform: scaleY(0); } }
  .item { display: flex; align-items: center; gap: 12px; width: 100%; padding: 8px 10px; text-align: left; min-height: 56px; }
  :global(.app[data-mobile='true']) .item { min-height: 64px; }
  .lead { flex: none; width: 36px; display: grid; place-items: center; }
  .lead.empty { display: none; }
  .grpav { position: relative; width: 34px; height: 34px; }
  .grpav span { position: absolute; border-radius: 7px; box-shadow: 0 0 0 1.5px var(--ink); }
  .grpav span:nth-child(1) { left: 0; top: 0; } .grpav span:nth-child(2) { right: 0; top: 4px; } .grpav span:nth-child(3) { left: 7px; bottom: 0; }
  .txt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
  .l1 { display: flex; align-items: baseline; gap: 8px; }
  .l1 b { flex: 1; font-weight: 550; font-size: var(--t-label); line-height: 20px; letter-spacing: -0.01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .l1 time { font-size: 11px; color: var(--fg-3); font-variant-numeric: tabular-nums; }
  .l2 { font-size: var(--t-sec); line-height: 18px; color: color-mix(in srgb, var(--fg-2) 80%, var(--fg-3)); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .badge { min-width: 18px; height: 18px; padding: 0 5px; border-radius: 99px; background: var(--accent); color: var(--accent-fg); font-size: 0.68em; font-weight: 700; display: grid; place-items: center; }
  .acts { position: absolute; right: 6px; top: 50%; translate: 0 -50%; display: flex; gap: 2px; opacity: 0; transition: opacity var(--t1); padding-left: 16px; background: linear-gradient(to right, transparent, var(--surf-2) 14px); border-radius: var(--r-md); }
  .row:hover .acts, .acts:focus-within { opacity: 1; }
  @media (pointer: coarse) { .acts { display: none; } }
  .ibtn.s { width: 28px; height: 28px; }
  .foot { display: flex; align-items: center; gap: 4px; padding: 10px; border-top: 1px solid var(--line); padding-bottom: calc(10px + env(safe-area-inset-bottom, 0px)); }
  .scenebtn { flex: 1; display: flex; align-items: center; gap: 10px; padding: 5px; border-radius: var(--r-md); text-align: left; min-width: 0; transition: background var(--t1); }
  .scenebtn:hover { background: var(--hl); }
  .sthumb { position: relative; width: 46px; height: 32px; border-radius: var(--r-sm); overflow: hidden; flex: none; box-shadow: 0 0 0 1px var(--line); }
  .st { display: flex; flex-direction: column; min-width: 0; line-height: 1.2; }
  .st b { font-size: var(--t-sec); font-weight: 600; white-space: nowrap; }
  .st small { font-size: 11.5px; color: var(--fg-3); }

  .rail { display: flex; flex-direction: column; align-items: center; gap: 6px; height: 100%; padding: 64px 0 14px; }
  .sep { width: 22px; height: 1px; background: var(--line); margin: 4px 0; }
  .grow { flex: 1; }
  .rb { position: relative; width: 42px; height: 42px; display: grid; place-items: center; border-radius: 14px; transition: background var(--t1), transform var(--t2) var(--spring-bouncy); }
  .rb:hover { background: var(--hl); transform: scale(1.06); }
  .rb.on { background: var(--hl-2); }
  .rb.on::before { content: ''; position: absolute; left: -11px; top: 25%; bottom: 25%; width: 3px; border-radius: 0 3px 3px 0; background: var(--accent); }
  .glyph { width: 30px; height: 30px; display: grid; place-items: center; border-radius: 10px; background: var(--hl-2); font-weight: 650; font-size: 0.9em; color: var(--fg-2); }
  .mini { display: flex; flex-wrap: wrap; width: 30px; gap: 2px; justify-content: center; }
  .ub { position: absolute; top: 6px; right: 6px; width: 8px; height: 8px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 0 2px var(--ink); }
</style>
