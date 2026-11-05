/** Explicit one-thread live acceptance via nook API. Never stops/restarts T3. ntfy stays fake. */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,chmodSync,writeFileSync,rmSync} from 'node:fs';
import postgres from 'postgres';
if(process.env.T3_LIVE_TEST!=='1')throw new Error('Set T3_LIVE_TEST=1 (one tiny paid Haiku turn)');
const db=postgres('postgres://nook@127.0.0.1:5433/nook_t3');const base='http://127.0.0.1:5201';
const cli=(...a)=>execFileSync('t3',a,{encoding:'utf8',stdio:['ignore','pipe','pipe']});
const sessions=()=>JSON.parse(cli('auth','session','list','--json'));
const id=s=>s.id??s.sessionId;
const before=new Set(sessions().map(id));
const dir=mkdtempSync('/tmp/nook-step3-live-');chmodSync(dir,0o700);const project=dir+'/project';
const evidence=[];let saved,wsId,projectAdded=false;let failure;
async function api(path,body){const r=await fetch(base+path,{method:body?'POST':'GET',headers:body?{'content-type':'application/json',origin:base}:{},body:body?JSON.stringify(body):undefined});const d=await r.json();if(!r.ok)throw new Error(`Nook request failed ${r.status}`);return d;}
async function until(fn,label,ms=90000){const end=Date.now()+ms;while(Date.now()<end){const v=await fn();if(v)return v;await new Promise(r=>setTimeout(r,150));}throw new Error('Timed out: '+label);}
const pass=s=>{evidence.push(s);console.log('PASS',s);};
try{
 const [row]=await db`select * from t3_settings limit 1`;saved=row;wsId=row.workspace_id;
 const secrets={};for(const [key,subject] of [['mcpToken',['--subject','mcp-client']],['observeToken',[]]]){
  const token=cli('auth','session','issue','--scope','orchestration:read','--scope','orchestration:operate','--ttl','2h','--label','nook-step3-test',...subject,'--token-only').trim();
  writeFileSync(`${dir}/${key}`,token,{mode:0o600});chmodSync(`${dir}/${key}`,0o600);secrets[key]=token;
 }
 execFileSync('mkdir',['-p',project]);execFileSync('git',['init','-q',project]);cli('project','add',project,'--title','nook-step3-test');projectAdded=true;
 const shell=await (await fetch('http://127.0.0.1:3773/api/orchestration/shell',{headers:{Authorization:'Bearer '+secrets.observeToken,'x-t3-orchestration-protocol':'2'}})).json();
 const projectId=shell.projects.find(p=>p.workspaceRoot===project)?.id;assert(projectId);
 await api('/api/t3/settings',{baseUrl:'http://127.0.0.1:3773',...secrets,projects:[projectId],questionPolicy:'ask',ntfyServer:'http://127.0.0.1:5211',ntfyTopic:'notify-test',chatUrl:base});await api('/api/t3/test',{});pass('real local T3: MCP audience and ordinary observe token verified through nook');
 const cid='c_live_'+Date.now();await api('/api/conversations',{id:cid,title:'Live T3 · one tiny thread'});
 const threads=[{title:'nook-step3-test question',brief:'Integration test only. Do not inspect files, use shell, or delegate. Immediately use AskUserQuestion to ask exactly "Choose a test color." with options BLUE and GREEN. Wait for an answer, then reply with only the chosen color.',model:{provider:'claudeAgent',model:'claude-haiku-5-5',options:[{id:'effort',value:'low'}]}}];
 await api(`/api/conversations/${cid}/messages`,{requestId:crypto.randomUUID(),text:`[[tool t3_propose_launch ${JSON.stringify({project:projectId,threads})}]]`});
 const p=await until(async()=>{const [p]=await db`select * from t3_proposals where conversation_id=${cid}`;return p;},'proposal');
 await api(`/api/t3/proposals/${p.id}`,{action:'approve'});
 const task=await until(async()=>{const v=await api(`/api/t3/proposals/${p.id}`);return v.tasks.find(t=>t.threadId);},'launch');assert.equal(task.status,'running');
 const [intent]=await db`select * from t3_tasks where id=${task.id}`;assert(intent.client_request_id&&intent.credential_id);pass('one Haiku 5.5 / low thread launched only after persisted card approval');
 const request=await until(async()=>{const v=await api(`/api/t3/proposals/${p.id}`);return v.tasks[0].pending.find(p=>p.kind==='question'&&p.questions?.length);},'real question');
 await until(async()=>{const [t]=await db`select * from t3_tasks where id=${task.id}`;return t.last_cursor!==null&&t.state?.connector==='live';},'live cursor');pass('real websocket observation saved cursor and exposed structured pending question on the card');
 const answers=Object.fromEntries(request.questions.map(q=>[q.id,'BLUE']));await api('/api/t3/respond',{threadId:task.threadId,requestId:request.requestId,answers});
 await until(async()=>{const [t]=await db`select * from t3_tasks where id=${task.id}`;return t.status==='done';},'settled completion');
 const [finished]=await db`select * from t3_tasks where id=${task.id}`;assert(String(finished.wake_state.result).includes('BLUE'));
 await until(async()=>{const [w]=await db`select * from t3_wakes where conversation_id=${cid} and id like 'batch:%'`;return w;},'main wake');
 pass('owner answered exact real question IDs; settled wait/read returned BLUE; all-done queued conversation-model wake');
}catch(e){failure=e;console.error('LIVE TEST FAILED:',e.message);}
finally{
 if(saved){await db`update t3_settings set data=${db.json(saved.data)},secret_enc=${saved.secret_enc},key_version=${saved.key_version},hints=${db.json(saved.hints)},credential_id=${saved.credential_id} where workspace_id=${wsId}`;}
 if(projectAdded){try{cli('project','remove',project,'--force');}catch{failure??=new Error('Project cleanup failed');}}
 for(const s of sessions())if(!before.has(id(s))&&(s.label==='nook-step3-test'||s.client?.label==='nook-step3-test')){try{cli('auth','session','revoke',id(s));}catch{failure??=new Error('Token revocation failed');}}
 const active=sessions().filter(s=>!before.has(id(s))&&(s.label==='nook-step3-test'||s.client?.label==='nook-step3-test'));
 if(active.length)failure??=new Error('Issued token still active');
 rmSync(dir,{recursive:true,force:true});pass('throwaway project removed; issued sessions revoked; mode-600 token files deleted; T3 service untouched');
 writeFileSync('/tmp/nook-step3-live-evidence.json',JSON.stringify({time:new Date().toISOString(),threads:1,model:'claudeAgent/claude-haiku-5-5',effort:'low',evidence,passed:!failure},null,2));await db.end();
}
if(failure)process.exitCode=1;
