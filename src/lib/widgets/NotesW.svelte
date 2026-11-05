<script lang="ts">
  import { wdata } from './store.svelte';
  let { props, id }: { props: Record<string, unknown>; id: string } = $props();
</script>
<div class="w">
  <textarea class="nt" placeholder={(props.title as string) || 'scratch — persists locally'} value={wdata.notes[id] ?? ''} oninput={(e) => (wdata.notes[id] = e.currentTarget.value)} aria-label="Notes"></textarea>
</div>
<style>
  .nt { flex: 1; width: 100%; resize: none; border: 0; outline: none; background: transparent; color: var(--fg); padding: 12px; font: 12.5px/1.65 var(--mono); }
  .nt::placeholder { color: var(--fg-3); }
</style>
