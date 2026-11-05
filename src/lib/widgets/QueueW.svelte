<script lang="ts">
  import { chat } from '../core/chat.svelte';
</script>
<div class="w"><div class="w-body">
  {#each chat.queue as q (q.id)}
    <div class="w-row"><span class="w-acc w-mono">{q.reason === 'steering' ? '↪' : '≡'}</span><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">{q.text}</span><button type="button" class="w-btn" onclick={() => chat.sendQueuedNow(q.id)}>now</button><button type="button" class="w-btn" onclick={() => chat.unqueue(q.id)}>×</button></div>
  {:else}
    <div class="w-empty">queue empty<br />⇧↵ queues a message</div>
  {/each}
</div></div>
