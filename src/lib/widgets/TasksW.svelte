<script lang="ts">
  import { wdata } from './store.svelte';
  import { uid } from '../core/util';
  let { id }: { id: string } = $props();
  let draft = $state('');
  const list = $derived(wdata.tasks[id] ?? [{ id: 't1', t: 'ship the theming PR', d: true }, { id: 't2', t: 'record a 20s demo', d: false }, { id: 't3', t: 'reply to sam', d: false }]);
  function save(next: typeof list) { wdata.tasks[id] = next; }
  function add() { if (!draft.trim()) return; save([...list, { id: uid('t'), t: draft.trim(), d: false }]); draft = ''; }
</script>
<div class="w"><div class="w-body">
  {#each list as t (t.id)}
    <label class="w-row tk" class:d={t.d}><input type="checkbox" checked={t.d} onchange={() => save(list.map((x) => (x.id === t.id ? { ...x, d: !x.d } : x)))} /><span>{t.t}</span><button type="button" aria-label="Remove task" onclick={(e) => { e.preventDefault(); save(list.filter((x) => x.id !== t.id)); }}>×</button></label>
  {/each}
  <form class="add" onsubmit={(e) => { e.preventDefault(); add(); }}><span class="w-acc w-mono">+</span><input placeholder="add task" bind:value={draft} aria-label="Add task" /></form>
</div></div>
<style>
  .tk { font-size: 13px; cursor: pointer; }
  .tk input { accent-color: var(--accent); margin: 0; }
  .tk span { flex: 1; }
  .tk.d span { color: var(--fg-3); text-decoration: line-through; }
  .tk button { opacity: 0; color: var(--fg-3); width: 22px; } .tk:hover button { opacity: 1; }
  .add { display: flex; align-items: center; gap: 10px; padding: 4px 6px; }
  .add input { flex: 1; border: 0; background: none; outline: none; color: var(--fg); font: 12.5px var(--mono); }
</style>
