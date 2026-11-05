<script lang="ts">
  import { onMount } from 'svelte';
  import { api } from '../../core/remote';
  import { chat } from '../../core/chat.svelte';
  import { toast } from '../../core/toast.svelte';
  import { ui } from '../ui.svelte';
  type M = {id:string;text:string;kind:string;scope:string;pinned:boolean;sources:string[];conversation_id:string|null;project_key:string|null};
  type Log = {id:string;action:string;summary:string;conversation_id:string|null;undoable:boolean;undone_at:string|null;created_at:string};
  let memories=$state<M[]>([]),log=$state<Log[]>([]),notes=$state(''),assistantKey=$state(''),query=$state(''),draft=$state(''),editing=$state(''),editText=$state('');
  let excluded=$state(false),projectKey=$state(''),busy=$state(false),error=$state('');
  let sourceRows=$state<Array<{id:string;conversation_id:string;title:string}>>([]),sourceFor=$state('');
  const cid=$derived(chat.activeId);
  const endpoint='/api/memory';
  async function refresh(){
    [memories,log]=await Promise.all([api<M[]>(endpoint+'?q='+encodeURIComponent(query)),api<Log[]>(endpoint+'?view=log')]);
  }
  async function loadProfile(){const p=await api<Array<{assistant_key:string;notes:string}>>(endpoint+'?view=profile');notes=p.find(p=>p.assistant_key===assistantKey)?.notes??'';}
  async function loadChat(id:string){try{const c=await api<{excluded:boolean;projectKey:string}>(endpoint+'?view=conversation&conversationId='+encodeURIComponent(id));excluded=c.excluded;projectKey=c.projectKey;}catch{excluded=false;}}
  onMount(()=>{void Promise.all([refresh(),loadProfile()]).catch(e=>error=e.message);});
  $effect(()=>{const id=cid;if(id)void loadChat(id);});
  async function mutate(body:unknown){
    if(busy)return; busy=true;error='';
    try{const r=await api<{applied?:number;skipped?:string}>(endpoint,{method:'POST',body,retries:0,timeoutMs:40000});await refresh();if(r.applied!==undefined)toast(`Memory: ${r.applied} changes${r.skipped?' · '+r.skipped:''}`);}
    catch(e){error=(e as Error).message;}finally{busy=false;}
  }
  async function sources(m:M){
    sourceFor=sourceFor===m.id?'':m.id;if(!sourceFor)return;
    try{sourceRows=await api(endpoint+'?view=sources&id='+encodeURIComponent(m.id));}catch(e){error=(e as Error).message;}
  }
  async function openChat(id:string){try{if(!chat.thread(id))await chat.remote?.load(id);chat.select(id);ui.customize=false;}catch(e){error=(e as Error).message;}}
</script>

<details class="memory" open>
  <summary>Memory <span>profile · facts · history</span></summary>
  <p class="hint">Remembers on its own after a chat settles. Review changes here and undo them in one tap.</p>
  {#if error}<p role="alert" class="error">{error}</p>{/if}
  <section aria-label="Memory for this chat">
    <button class="toggle" role="switch" aria-checked={excluded} disabled={busy} onclick={async()=>{await mutate({action:'exclude',conversationId:cid,excluded:!excluded});await loadChat(cid);}}>
      <span>Don’t remember this chat</span><b>{excluded?'on':'off'}</b>
    </button>
    <p class="hint">On removes this chat’s saved memories and excludes it from recall, extraction and past-chat search. The chat stays readable.</p>
    <div class="row"><input aria-label="Conversation project key" placeholder="project key (optional)" bind:value={projectKey}/><button disabled={busy} onclick={()=>mutate({action:'project',conversationId:cid,projectKey})}>set project</button></div>
    <button class="quiet" disabled={busy||excluded} onclick={()=>mutate({action:'extract',conversationId:cid})}>extract now</button>
  </section>
  <section aria-label="Memory profile">
    <h4>Profile</h4>
    <label>Assistant key <input aria-label="Profile assistant key" placeholder="blank = workspace profile" bind:value={assistantKey} onchange={loadProfile}/></label>
    <textarea aria-label="Memory profile" placeholder="What should nook always know?" rows="3" bind:value={notes}></textarea>
    <button disabled={busy} onclick={()=>mutate({action:'profile',assistantKey,notes})}>save profile</button>
    <p class="hint">Always included. Never put passwords or keys here.</p>
  </section>
  <section aria-label="Saved memories">
    <h4>Saved memories <span>{memories.length}</span></h4>
    <form class="row" onsubmit={e=>{e.preventDefault();void refresh().catch(e=>error=e.message);}}><input aria-label="Search saved memories" placeholder="search memories" bind:value={query}/><button>search</button></form>
    <form class="row add" onsubmit={async e=>{e.preventDefault();await mutate({action:'remember',text:draft,kind:'fact'});if(!error)draft='';}}><input aria-label="New memory" placeholder="remember something…" maxlength="1200" bind:value={draft}/><button disabled={busy||!draft.trim()}>save</button></form>
    {#each memories as m(m.id)}
      <article>
        <div class="meta">{m.scope}{m.project_key?' / '+m.project_key:''} · {m.kind}{m.pinned?' · pinned':''}</div>
        {#if editing===m.id}<textarea aria-label="Edit memory" bind:value={editText}></textarea><div class="row"><button disabled={busy} onclick={async()=>{await mutate({action:'edit',id:m.id,text:editText});if(!error)editing='';}}>save correction</button><button onclick={()=>editing=''}>cancel</button></div>{:else}<p>{m.text}</p>{/if}
        <div class="actions"><button onclick={()=>{editing=m.id;editText=m.text;}}>edit</button><button disabled={busy} onclick={()=>mutate({action:'pin',id:m.id,pinned:!m.pinned})}>{m.pinned?'unpin':'pin'}</button><button disabled={busy} onclick={()=>mutate({action:'forget',id:m.id})}>forget</button>{#if m.sources.length}<button onclick={()=>sources(m)}>sources ({m.sources.length})</button>{/if}</div>
        {#if sourceFor===m.id}{#each sourceRows as s(s.id)}<button class="source" onclick={()=>openChat(s.conversation_id)}>{s.title} · {s.id}</button>{/each}{/if}
      </article>
    {:else}<p class="hint">No saved memories yet.</p>{/each}
    <p class="hint">Forget permanently removes the fact and its revisions, and blocks re-learning. Source chats remain readable.</p>
  </section>
  <section aria-label="Memory log"><h4>Memory log</h4>
    {#each log as entry(entry.id)}<article><div class="meta">{entry.action} · {new Date(entry.created_at).toLocaleString()}</div><p>{entry.summary}</p><div class="actions">{#if entry.undoable&&!entry.undone_at}<button disabled={busy} onclick={()=>mutate({action:'undo',id:entry.id})}>undo</button>{/if}{#if entry.conversation_id}<button onclick={()=>openChat(entry.conversation_id!)}>source chat</button>{/if}</div></article>{:else}<p class="hint">Automatic and manual changes appear here.</p>{/each}
  </section>
  <details><summary>Delete this source chat</summary><p class="hint">Permanently deletes the chat and removes its saved memories. This cannot be undone.</p><button class="danger" disabled={busy} onclick={async()=>{if(confirm('Permanently delete this chat and its memories?')){await mutate({action:'delete-chat',conversationId:cid});if(!error){ui.customize=false;chat.newChat();}}}}>delete chat permanently</button></details>
</details>
<style>
  .memory{margin:18px 0;padding:12px;border:1px solid var(--line);border-radius:8px;font:12px var(--mono);color:var(--fg-2);min-width:0}
  summary{cursor:pointer;font-weight:600;color:var(--fg);min-height:32px;line-height:32px}summary span,.hint,.meta,h4 span{font-weight:400;color:var(--fg-3)}summary span{font-size:10px;margin-left:8px}
  section{border-top:1px solid var(--line);padding-top:12px;margin-top:14px}h4{font-size:12px;margin:0 0 10px;font-weight:500}.hint{font-size:11px;line-height:1.6;margin:8px 0}.error,.danger{color:var(--danger)}
  label{display:grid;gap:6px;font-size:11px}.row{display:flex;gap:6px;flex-wrap:wrap}.row input{flex:1;min-width:120px}.add{margin-top:6px}
  input,textarea{background:var(--hl);border:1px solid var(--line);border-radius:5px;color:var(--fg);padding:9px;font:12px var(--mono);min-width:0;max-width:100%}textarea{display:block;width:100%;box-sizing:border-box;resize:vertical;margin:8px 0}
  button{font:11px var(--mono);padding:8px 10px;border:1px solid var(--line);border-radius:5px;min-height:34px;color:var(--fg-2);background:var(--hl);cursor:pointer}button:disabled{opacity:.45;cursor:default}.toggle{display:flex;justify-content:space-between;width:100%;gap:8px}.toggle b{font-weight:500}.toggle[aria-checked=true]{border-color:var(--fg-2)}
  article{padding:12px 0;border-bottom:1px solid var(--line)}article p{line-height:1.7;margin:5px 0;overflow-wrap:anywhere}.meta{font-size:10px}.actions{display:flex;flex-wrap:wrap;gap:5px}.source{display:block;max-width:100%;overflow-wrap:anywhere;margin-top:6px;text-align:left}.quiet{margin-top:8px}
  @media(pointer:coarse){button{min-height:44px}input,textarea{font-size:16px}.memory{padding:10px}summary span{display:block;margin:0;line-height:1.5}summary{padding-bottom:8px}}
</style>
