<script lang="ts">
  import { tick } from 'svelte';
  import Message from './Message.svelte';
  import Avatar from './Avatar.svelte';
  import Icon from './Icon.svelte';
  import { chat } from '../core/chat.svelte';
  import { rice } from '../core/rice.svelte';
  import { agentById } from '../core/agents.svelte';
  import { fmtKey } from '../core/keys';
  import { rise, pop, popOut, fade } from '../core/motion';
  import { ui } from './ui.svelte';

  let { styleOverride = '' }: { styleOverride?: string } = $props();
  let box = $state<HTMLDivElement>();
  let atBottom = $state(true);
  const th = $derived(chat.active);
  const style = $derived(styleOverride ? styleOverride : th.kind === 'group' ? (rice.r.groupStyle === 'bubbles' ? 'bubbles' : rice.r.groupStyle) : rice.r.msgStyle);
  const avatars = $derived(rice.r.avatars === 'always' || (rice.r.avatars === 'auto' && (th.kind === 'group' || style === 'bubbles')));
  const names = $derived(th.kind === 'group' || style === 'terminal' || style === 'cards');

  const rows = $derived(th.messages.map((m, i) => {
    const prev = th.messages[i - 1], next = th.messages[i + 1];
    const near = (a?: typeof m) => a && a.author === m.author && a.author !== 'system' && Math.abs(a.at - m.at) < 5 * 60_000;
    return { m, first: !near(prev), last: !near(next) };
  }));

  const typingAgent = $derived(chat.gen && !chat.gen.msgId && chat.gen.who !== 'assistant' ? agentById(chat.gen.who) : null);

  function onscroll() {
    if (!box) return;
    atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  }
  function toBottom(smooth = true) { box?.scrollTo({ top: box.scrollHeight, behavior: smooth && rice.motion !== 'off' ? 'smooth' : 'auto' }); }

  // follow streaming output while pinned to the bottom
  $effect(() => {
    void th.messages.length; void th.messages.at(-1)?.text; void th.messages.at(-1)?.thoughts?.length; void typingAgent; void chat.queue.length;
    if (atBottom) tick().then(() => toBottom(false));
  });
  // keep the bottom pinned when layout reflows (panels opening, composer growing)
  $effect(() => {
    if (!box) return;
    const ro = new ResizeObserver(() => { if (atBottom) box!.scrollTop = box!.scrollHeight; });
    ro.observe(box);
    const col = box.querySelector('.col'); if (col) ro.observe(col);
    return () => ro.disconnect();
  });
  // jump to bottom on thread switch
  $effect(() => { void chat.activeId; atBottom = true; tick().then(() => toBottom(false)); });

  // the scene name only appears when the scene actually changes (not on launch)
  let hint = $state(false);
  let sceneChanged = $state(false);
  let lastScene = rice.r.scene;
  $effect(() => { const s = rice.r.scene; if (s === lastScene) return; lastScene = s; sceneChanged = true; hint = true; const id = setTimeout(() => (hint = false), 2400); return () => clearTimeout(id); });
</script>

<div class="thread scroll-thin" bind:this={box} {onscroll} data-style={style} data-side={rice.r.userSide} role="log" aria-label="Conversation" aria-live="polite">
  {#key chat.activeId}
    <div class="col" in:fade={{ ms: 220 }}>
      {#if th.kind === 'persona' && th.members[0] && th.messages.length === 0}
        {@const a = agentById(th.members[0])}
        {#if a}
          <div class="intro" in:rise>
            <button type="button" class="introav" onclick={() => (ui.profile = a.id)} aria-label="Open {a.name}'s profile"><Avatar spec={a.avatar} size={40} /></button>
            <h2>{a.name}</h2>
            <p>{a.role} · {a.bio}</p>
          </div>
        {/if}
      {/if}
      {#each rows as r (r.m.id)}
        <div class="row" in:rise={{ y: r.m.author === 'me' ? 18 : 8 }}>
          <Message m={r.m} first={r.first} last={r.last} showAvatar={avatars && r.m.author !== 'me'} showName={names && r.m.author !== 'me'} />
        </div>
      {/each}
      {#if typingAgent}
        <div class="typing" in:pop={{ from: 0.8, origin: '0% 100%' }} out:popOut>
          <Avatar spec={typingAgent.avatar} size={22} /><span><i></i><i></i><i></i></span><small>{typingAgent.name} is typing</small>
        </div>
      {/if}
    </div>
  {/key}
</div>

{#if th.messages.length === 0 && th.kind === 'chat'}
  <div class="ask" in:fade={{ ms: 200 }}>
    <h1>What’s on your mind?</h1>
    {#if !ui.mobile}<p>{fmtKey(rice.r.keys.scenes)} scenes · {fmtKey(rice.r.keys.customize)} customize</p>{/if}
  </div>
{/if}
{#if hint && sceneChanged}
  <div class="hint" out:fade={{ ms: 600 }} in:fade={{ ms: 300 }}><span>{rice.scene.name}</span></div>
{/if}

{#if !atBottom}
  <button class="jump surface" type="button" aria-label="Jump to latest" onclick={() => toBottom()} in:pop={{ from: 0.5 }} out:popOut={{ to: 0.5 }}>
    <Icon name="down" size={18} />
  </button>
{/if}

<style>
  .thread {
    position: absolute; inset: 0; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain;
    padding: calc(var(--top-h) + 8px) 16px calc(var(--dock-h) + 28px);
    -webkit-mask-image: linear-gradient(to bottom, transparent 0, transparent calc(var(--top-h) - 10px), black calc(var(--top-h) + 14px), black calc(100% - var(--dock-h) - 6px), transparent calc(100% - var(--dock-h) + 40px));
    mask-image: linear-gradient(to bottom, transparent 0, transparent calc(var(--top-h) - 10px), black calc(var(--top-h) + 14px), black calc(100% - var(--dock-h) - 6px), transparent calc(100% - var(--dock-h) + 40px));
  }
  .thread { font-family: var(--font); font-size: var(--fs); }
  :global(.app[data-mobile='true']) .thread { font-size: max(16px, calc(var(--fs) + 1px)); padding-left: 14px; padding-right: 14px; }
  .col { width: min(var(--bw), 100%); margin: 0 auto; display: flex; flex-direction: column; gap: 0; padding: 0 6px; min-height: 100%; justify-content: flex-end; }
  .intro { display: flex; flex-direction: column; align-items: center; text-align: center; padding: 20px 0 22px; opacity: 0.9; }
  .introav { border-radius: 24px; transition: transform var(--t3) var(--spring-bouncy); }
  .introav:hover { transform: scale(1.06) rotate(-2deg); }
  .intro h2 { margin: 12px 0 2px; font: 600 18px/24px var(--font-ui); letter-spacing: -0.015em; }
  .intro p { margin: 0; max-width: 40ch; color: var(--fg-3); font: 400 13px/1.5 var(--font-ui); }
  .typing { display: inline-flex; align-items: center; gap: 8px; margin-top: 12px; padding: 6px 12px 6px 6px; border-radius: 999px; background: var(--surf); border: 1px solid var(--surf-line); backdrop-filter: var(--fx); align-self: flex-start; font-size: 0.8em; color: var(--fg-3); }
  .typing span { display: inline-flex; gap: 3px; }
  .typing i { width: 5px; height: 5px; border-radius: 50%; background: var(--fg-2); animation: td 1.1s ease-in-out infinite; }
  .typing i:nth-child(2) { animation-delay: 0.15s; } .typing i:nth-child(3) { animation-delay: 0.3s; }
  @keyframes td { 30% { transform: translateY(-3px); opacity: 1; } 0%, 60%, 100% { opacity: 0.4; } }
  .ask { position: absolute; left: 0; right: 0; top: 27%; text-align: center; pointer-events: none; padding: 0 24px; }
  /* desktop: the prompt sits just above the composer so the start of work reads as one group */
  :global(.app:not([data-mobile='true'])) .ask { top: auto; bottom: calc(var(--dock-h) + 36px); }
  .ask h1 { margin: 0; font: 500 22px/28px var(--font-ui); letter-spacing: -0.025em; color: var(--fg); text-shadow: 0 1px 24px rgb(var(--veil) / 0.6); }
  .ask p { margin: 10px 0 0; font-size: 12.5px; color: var(--fg-3); }
  .hint { position: absolute; left: 0; right: 0; top: calc(var(--top-h) + 10px); display: flex; justify-content: center; align-items: center; gap: 10px; font-size: 0.78em; color: var(--fg-3); pointer-events: none; text-shadow: 0 1px 8px rgb(var(--veil) / 0.8); }
  .jump { position: absolute; left: 50%; bottom: calc(var(--dock-h) + 18px); translate: -50% 0; width: 38px; height: 38px; border-radius: 50%; display: grid; place-items: center; color: var(--fg-2); z-index: 5; }
</style>
