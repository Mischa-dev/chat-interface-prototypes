<script lang="ts">
  import Avatar from '../ui/Avatar.svelte';
  import Icon from '../ui/Icon.svelte';
  import { chat } from '../core/chat.svelte';
  import { agentById } from '../core/agents.svelte';
  import { relTime } from '../core/util';
  import { ui } from '../ui/ui.svelte';
  let { props }: { props: Record<string, unknown> } = $props();
  let q = $state('');
  const list = $derived([...chat.threads].filter((t) => (t.messages.length || t.id === chat.activeId) && (!q || t.title.toLowerCase().includes(q.toLowerCase()))).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt));
</script>
<div class="w">
  <div class="top"><Icon name="search" size={13} /><input placeholder="threads" bind:value={q} aria-label="Search threads" /><button type="button" class="nw" aria-label="New chat" onclick={() => chat.newChat()}><Icon name="plus" size={14} /></button></div>
  <div class="w-body list">
    {#each list as t, i (t.id)}
      <button type="button" class="w-row it" class:on={t.id === chat.activeId} onclick={() => { chat.select(t.id); ui.sidebar = false; }}>
        {#if props.numbers !== false}<span class="n">{i < 9 ? i + 1 : ''}</span>{/if}
        {#if t.kind === 'persona' && agentById(t.members[0])}<Avatar spec={agentById(t.members[0])!.avatar} size={16} />{:else if t.kind === 'group'}<span class="g">◇</span>{/if}
        <span class="t">{t.title.toLowerCase()}</span>
        {#if t.unread}<span class="u">{t.unread}</span>{/if}
        <span class="m">{relTime(t.updatedAt)}</span>
      </button>
    {/each}
  </div>
</div>
<style>
  .top { display: flex; align-items: center; gap: 8px; height: 34px; padding: 0 8px 0 12px; border-bottom: 1px solid var(--line); color: var(--fg-3); flex: none; }
  .top input { flex: 1; min-width: 0; border: 0; background: none; outline: none; color: var(--fg); font: 12px var(--mono); }
  .nw { display: grid; place-items: center; width: 26px; height: 26px; border-radius: 5px; color: var(--fg-2); } .nw:hover { background: var(--hl); }
  .list { padding: 6px; }
  .it { width: 100%; text-align: left; font-size: 13px; position: relative; }
  .it.on { background: var(--hl-2); }
  .it.on::before { content: ''; position: absolute; left: 0; top: 6px; bottom: 6px; width: 2px; background: var(--accent); border-radius: 2px; }
  .n { width: 12px; font: 10.5px var(--mono); color: var(--fg-3); flex: none; }
  .g { color: var(--acc2, var(--accent)); font-size: 11px; width: 16px; text-align: center; }
  .t { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .m { font: 10.5px var(--mono); color: var(--fg-3); }
  .u { font: 600 10px var(--mono); color: var(--accent); }
</style>
