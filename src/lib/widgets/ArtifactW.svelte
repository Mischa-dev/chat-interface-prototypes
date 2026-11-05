<script lang="ts">
  import ArtifactView from '../ui/ArtifactView.svelte';
  import { chat } from '../core/chat.svelte';
  import { ui } from '../ui/ui.svelte';
  const arts = $derived(chat.active.messages.filter((m) => m.artifact && m.artifact.progress >= 1));
</script>
<div class="w">
  {#if ui.artifact}
    {#key ui.artifact}<ArtifactView />{/key}
  {:else if arts.length}
    <div class="w-body">{#each arts as m (m.id)}<button type="button" class="w-row" style="width:100%" onclick={() => (ui.artifact = m.id)}><span class="w-acc">▸</span>{m.artifact!.title.toLowerCase()}<span class="w-dim">{m.artifact!.kind}</span></button>{/each}</div>
  {:else}
    <div class="w-empty">no artifacts yet<br />try “make me a focus timer”</div>
  {/if}
</div>
