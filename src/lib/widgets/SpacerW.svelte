<script lang="ts">
  import { shell } from '../shell/shell.svelte';
  let { props, id }: { props: Record<string, unknown>; id: string } = $props();
</script>
{#if shell.edit}
  <button type="button" class="pick" onclick={() => (shell.selected = id)}>{props.pick ? '+ choose a widget' : 'empty'}</button>
{/if}
<style>.pick { width: 100%; height: 100%; min-height: 40px; border: 1px dashed var(--line-2); border-radius: 4px; font: 12px var(--mono); color: var(--fg-3); } .pick:hover { color: var(--accent); border-color: var(--accent); }</style>
