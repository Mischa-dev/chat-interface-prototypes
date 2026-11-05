<script lang="ts">
 import { agents } from '../../core/agents.svelte';
 import { onMount } from 'svelte';
 import { api } from '../../core/remote';
 let scope=$state('workspace'),policy=$state('instructions'),instructions=$state('');
 let data=$state({assistantPolicies:{} as Record<string,{questionPolicy:string;instructions:string}>,baseUrl:'',projects:[] as string[],questionPolicy:'instructions',instructions:'',ntfyServer:'https://ntfy.sh',ntfyTopic:'',chatUrl:'https://chat.mischanelson.dev'});
 let hints=$state<Record<string,string>>({}),secrets=$state({mcpToken:'',observeToken:'',ntfyToken:''}),projectIds=$state(''),busy=$state(false),result=$state('');
 async function load(){const s=await api<{data:typeof data;hints:Record<string,string>}>('/api/t3/settings');data=s.data;hints=s.hints;projectIds=data.projects.join(', ');setScope();}
 onMount(()=>{void load().catch(e=>result=e.message);});
 function setScope(){const s=scope==='workspace'?data:data.assistantPolicies?.[scope]??data;policy=s.questionPolicy;instructions=s.instructions;}
 async function action(kind:string){if(scope==='workspace'){data.questionPolicy=policy;data.instructions=instructions;}else data.assistantPolicies={...data.assistantPolicies,[scope]:{questionPolicy:policy,instructions}};busy=true;result='';try{const s=await api<{data:typeof data;hints:Record<string,string>}>('/api/t3/settings',{method:'POST',body:{...data,projects:projectIds.split(/[\s,]+/).filter(Boolean),...secrets},retries:0});data=s.data;hints=s.hints;secrets={mcpToken:'',observeToken:'',ntfyToken:''};if(kind!=='save') await api(`/api/t3/${kind}`,{method:'POST',body:{},retries:0});result=kind==='save'?'Coding settings saved.':kind==='test'?'T3 connection verified.':'Test notification sent.';}catch(e){result=(e as Error).message;}finally{busy=false;}}
</script>
<section aria-label="Coding settings"><h3>Coding (T3)</h3><p>Hand off coding work after you approve its project and brief. Choose a Small model in Connections for partial-update triage.</p>
 <label>T3 server URL<input type="url" bind:value={data.baseUrl} placeholder="http://127.0.0.1:3773" /></label>
 <label>MCP token · {hints.mcpToken??'not set'}<input type="password" autocomplete="new-password" bind:value={secrets.mcpToken} placeholder="Leave blank to keep saved token" /></label>
 <label>Observe token · {hints.observeToken??'not set'}<input type="password" autocomplete="new-password" bind:value={secrets.observeToken} placeholder="Leave blank to keep saved token" /></label>
 <label>Allowed T3 project IDs<input bind:value={projectIds} placeholder="Comma separated project IDs" /></label>
 <label>Question policy for<select bind:value={scope} onchange={setScope}><option value="workspace">Workspace default</option>{#each agents as a}<option value={a.id}>{a.name}</option>{/each}</select></label>
 <label>When a coding thread asks a question<select bind:value={policy}><option value="ask">Always ask me</option><option value="instructions">Answer when it can, following my instructions</option><option value="always">Always answer</option></select></label>
 <label>Standing instructions<textarea rows="3" bind:value={instructions} placeholder="What may the assistant decide for you?"></textarea></label>
 <label>ntfy server<input type="url" bind:value={data.ntfyServer} /></label><label>ntfy topic<input bind:value={data.ntfyTopic} /></label>
 <label>ntfy token (optional) · {hints.ntfyToken??'not set'}<input type="password" autocomplete="new-password" bind:value={secrets.ntfyToken} placeholder="Leave blank to keep saved token" /></label>
 <label>Chat URL for notifications<input type="url" bind:value={data.chatUrl} /></label>
 <div class="buttons"><button disabled={busy} onclick={()=>action('save')}>Save coding settings</button><button disabled={busy} onclick={()=>action('test')}>Test connection</button><button disabled={busy} onclick={()=>action('notify-test')}>Send test notification</button></div>
 {#if result}<p role="status">{result}</p>{/if}
</section>
<style>section{margin-top:28px;border-top:1px solid var(--line,#ddd);padding-top:18px}p{font-size:12px;opacity:.75}label{display:grid;gap:6px;font-size:12px;margin:12px 0}input,textarea,select{font:inherit;padding:9px;border:1px solid var(--line,#ccc);border-radius:7px;background:transparent;color:inherit;box-sizing:border-box;width:100%}.buttons{display:flex;flex-wrap:wrap;gap:8px}button{padding:8px;border:1px solid var(--line,#ccc);border-radius:7px;background:transparent;color:inherit;cursor:pointer}</style>
