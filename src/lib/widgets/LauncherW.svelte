<script lang="ts">
  import { commands, run } from '../shell/commands';
  const ids = ['new', 'edit', 'theme-next', 'layout-next', 'scene-next', 'compact'];
  const list = $derived(ids.map((i) => commands.find((c) => c.id === i)).filter((c) => !!c));
</script>
<div class="ln">{#each list as c (c.id)}<button type="button" class="w-btn" onclick={() => run(c.id)}>{c.title.toLowerCase()}</button>{/each}</div>
<style>.ln { height: 100%; display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 10px; align-content: start; } .ln .w-btn { justify-content: flex-start; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }</style>
