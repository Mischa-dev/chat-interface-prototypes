<script lang="ts">
  import Avatar from '../ui/Avatar.svelte';
  import { agents } from '../core/agents.svelte';
  import { chat } from '../core/chat.svelte';
  import { modelById } from '../core/models';
  import { ui } from '../ui/ui.svelte';
  const busy = $derived(new Set(Object.values(chat.gens).map((g) => g.who)));
</script>
<div class="w"><div class="w-body">
  {#each agents as a (a.id)}
    <button type="button" class="w-row ag" onclick={() => (ui.profile = a.id)}>
      <Avatar spec={a.avatar} size={24} status={a.status} />
      <span class="t"><b>{a.name}</b><small>{busy.has(a.id) ? 'working…' : a.role.toLowerCase()}</small></span>
      <span class="m">{modelById(a.modelId).short.toLowerCase()}</span>
    </button>
  {/each}
</div></div>
<style>
  .ag { width: 100%; text-align: left; }
  .t { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.3; }
  .t b { font-weight: 550; font-size: 13px; }
  .t small { font: 11px var(--mono); color: var(--fg-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .m { font: 10.5px var(--mono); color: var(--fg-3); }
</style>
