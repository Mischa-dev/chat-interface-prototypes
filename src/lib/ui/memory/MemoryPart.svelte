<script lang="ts">
  import type { PartProps } from '../parts/registry';
  import { api } from '../../core/remote';
  import { chat } from '../../core/chat.svelte';
  import { toast } from '../../core/toast.svelte';
  let {part,message}:PartProps=$props();
  let open=$state(false),items=$state<Array<{id:string;text:string}>>([]);
  const ids=$derived(Array.isArray(part.memoryIds)?part.memoryIds as string[]:[]);
  const conversationId=$derived(chat.threads.find(t=>t.messages.some(m=>m.id===message.id))?.id);
  async function expand(){open=!open;if(open){try{items=(await api<Array<{id:string;text:string}>>('/api/memory')).filter(m=>ids.includes(m.id));}catch(e){toast((e as Error).message);}}}
  async function exclude(id:string){
    if(!conversationId)return;
    try{await api('/api/memory',{method:'POST',body:{action:'exclude-memory',conversationId,id},retries:0});toast('Excluded from this chat’s future replies');}catch(e){toast((e as Error).message);}
  }
</script>
<div class="memory-part">
  <button class="chip" aria-expanded={open} onclick={expand}>{String(part.summary??'Memory')}</button>
  {#if open}<div class="detail">{#each items as m(m.id)}<p>{m.text}</p>{#if part.action==='used'}<button onclick={()=>exclude(m.id)}>exclude from this chat</button>{/if}{:else}<p>Memory removed or unavailable. Changes and undo are in Customize → Chat → Memory.</p>{/each}</div>{/if}
</div>
<style>
  .memory-part{max-width:100%;font:11px var(--mono);color:var(--fg-3)}button{cursor:pointer;color:var(--fg-2);font:inherit;border:1px solid var(--line);border-radius:6px;background:var(--hl);padding:7px 9px;max-width:100%;text-align:left;overflow-wrap:anywhere}.detail{margin-top:6px;padding:10px;border:1px solid var(--line);border-radius:6px}.detail p{line-height:1.6;overflow-wrap:anywhere}.detail button{font-size:10px}@media(pointer:coarse){button{min-height:44px}}
</style>
