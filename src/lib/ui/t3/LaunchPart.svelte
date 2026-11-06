<script lang="ts">
 import { onMount } from 'svelte';
 import { api } from '../../core/remote';
 import { coding } from './state.svelte';
 import type { PartProps } from '../parts/registry';
 let {part}:PartProps=$props();
 type Question={id:string;question:string;options?:{label:string}[]};
 type Pending={binding:string;requestId:string;kind:string;questions?:Question[];prompt?:string;command?:string;inApp?:boolean;responseCapability?:{type:string}};
 type Task={id:string;threadId:string;title:string;status:string;link:string|null;connector?:string;lastSyncAt?:string;pending:Pending[];actions:{kind:string;request_id:string;arguments:unknown;status:string}[]};
 type View={id:string;kind:string;status:string;arguments:{project?:string;threads?:{title:string;brief:string;model?:unknown}[];threadId?:string;message?:string};tasks:Task[];actions:Task["actions"];paused:boolean;deadline:string;automation:{answers:number;wakes:number;maxAnswers:number;maxWakes:number}};
 let view=$state<View|null>(null),busy=$state(false),err=$state('');
 let projects=$state<{id:string;title:string}[]>([]),answers=$state<Record<string,string>>({});
 let project=$state(''),threads=$state<{title:string;brief:string;model?:unknown}[]>([]);
 let initialized=false;
 async function refresh(){try{const v=await api<View>(`/api/t3/proposals/${part.proposalId}`);view=v;if(!initialized){project=v.arguments.project??'';threads=v.arguments.threads??[];initialized=true;}}catch(e){err=(e as Error).message;}}
 $effect(()=>{coding.revision;void refresh();});
 onMount(()=>{void api<{id:string;title:string}[]>('/api/t3/projects').then(p=>projects=p).catch(()=>{});});
 async function decide(action:string){busy=true;err='';try{view=await api<View>(`/api/t3/proposals/${part.proposalId}`,{method:'POST',body:{action,arguments:view?.kind==='launch'?{project,threads}:undefined},retries:0});}catch(e){err=(e as Error).message;}finally{busy=false;}}
 async function respond(t:Task,p:Pending,decision?:string){busy=true;err='';try{await api('/api/t3/respond',{method:'POST',body:{threadId:t.threadId,requestId:p.requestId,...(decision?{decision,requestBinding:p.binding}:{answers:Object.fromEntries((p.questions??[]).map(q=>[q.id,answers[`${p.requestId}:${q.id}`]??'']))})},retries:0});await refresh();}catch(e){err=(e as Error).message;}finally{busy=false;}}
</script>
<section onpointerdown={e=>e.stopPropagation()} onpointermove={e=>e.stopPropagation()} onpointerup={e=>e.stopPropagation()} class="coding-card" aria-label="Coding handoff">
 <header><span class="mark" aria-hidden="true">↗</span><strong>{view?.kind==='message'?'New coding instructions':'Coding handoff'}</strong><span>{view?.status??'Loading…'}</span></header>
 {#if view?.status==='proposed'}
  {#if view.kind==='launch'}
   <label>Target project<select bind:value={project}>{#if !projects.some(p=>p.id===project)}<option value={project}>{project}</option>{/if}{#each projects as p}<option value={p.id}>{p.title}</option>{/each}</select></label>
   {#each threads as t,i}
    <div class="thread-edit"><label>Thread {i+1}<input aria-label="Thread {i+1} title" bind:value={t.title} maxlength="160" /></label><label>Brief<textarea aria-label="Thread {i+1} brief" bind:value={t.brief} rows="3" maxlength="20000"></textarea></label><p class="muted">Provider / model / options (exact launch selection)</p><pre>{JSON.stringify(t.model,null,2)}</pre></div>
   {/each}
   <p class="muted">Review the project and briefs. Launching starts work in T3 with permissions requiring approval.</p>
  {:else}<p>{view.arguments.message}</p>{/if}
  <div class="buttons"><button class="primary" disabled={busy} onclick={()=>decide('approve')}>{busy?'Working…':view.kind==='launch'?'Launch':'Send instructions'}</button><button disabled={busy} onclick={()=>decide('cancel')}>Cancel</button></div>
 {:else if view}
  {#if view.status==='review'}<p class="warning">Dispatch outcome needs review in T3. Do not resend blindly.</p>{/if}
  {#if view.paused || new Date(view.deadline).getTime()<=Date.now()}<p class="warning">Automatic question answers and wakes are paused. Review pending requests before resuming.</p><button disabled={busy} onclick={()=>decide('resume')}>Resume automation for 2 hours</button>{/if}
  <p class="muted">Automation: {view.automation.answers}/{view.automation.maxAnswers} answers · {view.automation.wakes}/{view.automation.maxWakes} wakes · deadline {view.deadline}</p>
  {#if view.kind==='message'}<p>{view.arguments.message}</p>{#each view.actions as a}<details open><summary>{a.kind} · {a.status}</summary><pre>{JSON.stringify(a.arguments,null,2)}</pre></details>{/each}{/if}
  {#each view.tasks as t}
   <article><div class="task-heading"><strong>{t.title}</strong><span class:done={t.status==='done'}>{t.status}</span></div>
    {#if t.link}<a href={t.link} target="_blank" rel="noreferrer">Open in T3 ↗</a>{/if}
    {#if t.connector && t.connector!=='live'}<p class="warning">Connection: {t.connector}. Execution status may be out of date.</p>{/if}
    {#if t.status==='review'}<p class="warning">Uncertain dispatch. Review in T3 before taking further action.</p>{/if}
    {#each t.pending as p}
     <div class="request"><b>{p.kind==='approval'?'Permission requested':'Question from T3'}</b>
      {#if p.prompt && p.kind!=='approval'}<p>{p.prompt}</p>{/if}
      {#if p.kind==='approval'}<details><summary>Complete permission details</summary><pre>{p.command}</pre></details><p class="muted">Only you can grant this permission.</p>{/if}
      {#each p.questions??[] as q}<label>{q.question}{#if q.options}<span class="muted">{q.options.map(o=>o.label).join(' · ')}</span>{/if}<input aria-label={q.question} bind:value={answers[`${p.requestId}:${q.id}`]} /></label>{/each}
      {#if p.responseCapability?.type==='not_resumable' || (p.kind==='approval' && !p.inApp)}<p>Open T3 to resolve this request.</p>
      {:else if t.actions.some(a=>a.request_id===p.requestId)}<p>Response dispatched; {t.actions.find(a=>a.request_id===p.requestId)?.status}. Review in T3 if it is still pending.</p>
      {:else if p.kind==='approval'}<div class="buttons"><button disabled={busy} onclick={()=>respond(t,p,'accept')}>Approve permission</button><button disabled={busy} onclick={()=>respond(t,p,'decline')}>Decline</button></div>
      {:else if p.questions?.length}<button disabled={busy||p.questions.some(q=>!answers[`${p.requestId}:${q.id}`]?.trim())} onclick={()=>respond(t,p)}>Send answer</button>{/if}
     </div>
    {/each}
    {#each t.actions as a}<details><summary>{a.kind} · {a.status}</summary><pre>{JSON.stringify(a.arguments,null,2)}</pre></details>{/each}
   </article>
  {/each}
  {#if view.status==='cancelled'}<p class="muted">Cancelled. No work was dispatched.</p>{/if}
 {/if}
 {#if err}<p role="alert" class="warning">{err}</p>{/if}
</section>
<style>
 .coding-card{border:1px solid var(--line,#ddd);border-radius:16px;padding:18px;margin:12px 0;max-width:680px;min-width:0;box-sizing:border-box;background:var(--ink);color:var(--fg);font-size:14px;overflow:hidden}header,.task-heading,.buttons{display:flex;align-items:center;gap:10px}header{margin-bottom:18px}.task-heading>strong{min-width:0;overflow-wrap:anywhere}header>span:last-child,.task-heading>span{margin-left:auto;font-size:12px;color:var(--fg-3)}.mark{font-size:24px;color:var(--accent)}label{display:grid;gap:7px;font-size:12px;margin:10px 0}input,textarea,select{font:inherit;font-size:14px;color:inherit;background:transparent;border:1px solid var(--line,#ccc);border-radius:8px;padding:10px;width:100%;box-sizing:border-box}textarea{resize:vertical;min-height:85px}.thread-edit,article{border-top:1px solid var(--line,#ddd);padding:10px 0}.muted{color:var(--fg-3);font-size:12px;line-height:1.5}button{font:inherit;border:1px solid var(--line,#ccc);border-radius:8px;background:transparent;color:inherit;padding:9px 14px;cursor:pointer}button.primary{background:#435b45;color:#fff;border-color:#435b45}button:disabled{opacity:.5;cursor:wait}a{color:var(--accent);font-size:12px}pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:11px;max-height:240px;overflow:auto}.request{background:#8585750d;padding:12px;margin-top:12px;border-radius:10px}.warning{color:var(--accent);font-size:12px}.task-heading .done{color:#507c45}details{font-size:12px;margin-top:10px}@media(max-width:500px){.coding-card{padding:14px}header{gap:7px}.buttons{flex-wrap:wrap}}
</style>
