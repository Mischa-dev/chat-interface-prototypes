<script lang="ts">
  import Thread from '../ui/Thread.svelte';
  import Markdown from '../core/Markdown.svelte';
  import { chat } from '../core/chat.svelte';
  import { agentById } from '../core/agents.svelte';
  import { modelById } from '../core/models';
  import { timeLabel } from '../core/util';
  let { props }: { props: Record<string, unknown> } = $props();
  // a log can follow the active thread, or be pinned to one (a read-only side view; click to focus it)
  const pinned = $derived(props.thread && props.thread !== 'active' ? chat.threads.find((t) => t.id === props.thread) : null);
  let box = $state<HTMLDivElement>();
  $effect(() => { void pinned?.messages.length; void pinned?.messages.at(-1)?.text; queueMicrotask(() => box && (box.scrollTop = box.scrollHeight)); });
  const who = (a: string, modelId?: string) => (a === 'me' ? 'you' : agentById(a)?.name.toLowerCase() ?? modelById(modelId ?? 'opus').short.toLowerCase());
</script>

{#if pinned}
  <div class="pin" style:--bw={props.column ? undefined : '100%'}>
    <button type="button" class="hd" onclick={() => chat.select(pinned.id)} title="Make this the active thread"><span class="w-acc">◆</span>{pinned.title.toLowerCase()}<span class="sp"></span>{pinned.id === chat.activeId ? 'active' : 'focus ›'}</button>
    <div class="ms" bind:this={box}>
      {#each pinned.messages.filter((m) => m.author !== 'system') as m (m.id)}
        <div class="m"><span class="g" class:me={m.author === 'me'}>{who(m.author, m.modelId)} <time>{timeLabel(m.at)}</time></span><div class="b"><Markdown text={m.text} streaming={m.state === 'streaming'} /></div></div>
      {:else}<div class="w-empty">empty thread</div>{/each}
    </div>
  </div>
{:else}
  <!-- The conversation fills its frame; column=true keeps a centred reading measure. -->
  <div class="logw" style:--bw={props.column ? undefined : '100%'}><Thread styleOverride={(props.style as string) || ''} /></div>
{/if}

<style>
  .logw { position: relative; height: 100%; min-height: 0; --top-h: 2px; --dock-h: 0px; }
  .pin { height: 100%; display: flex; flex-direction: column; min-height: 0; }
  .hd { display: flex; align-items: center; gap: 8px; height: 30px; padding: 0 12px; flex: none; font: 500 11px var(--mono); color: var(--fg-3); border-bottom: 1px solid var(--line); text-align: left; }
  .hd:hover { color: var(--fg); }
  .sp { flex: 1; }
  .ms { flex: 1; overflow: auto; padding: 10px max(14px, calc((100% - var(--bw)) / 2)); display: flex; flex-direction: column; gap: 12px; font-size: 13px; line-height: 1.55; --md-gap: 8px; --md-mono: var(--mono); --md-code-bg: var(--code); --md-code-fg: var(--fg); --md-accent: var(--accent); }
  .g { font: 500 10.5px var(--mono); color: var(--acc2, var(--accent)); }
  .g.me { color: var(--accent); }
  .g time { color: var(--fg-3); margin-left: 6px; }
  .b { color: var(--fg); }
</style>
