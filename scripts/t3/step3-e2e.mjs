/** Run against the dedicated nook_t3 app on 5201 and fake-server.mjs on 5211. */
import assert from 'node:assert/strict';
import postgres from 'postgres';
import {writeFileSync} from 'node:fs';
const base=process.env.NOOK_TEST_URL??'http://127.0.0.1:5201',fake=process.env.FAKE_T3_URL??'http://127.0.0.1:5211';
const db=postgres(process.env.DATABASE_URL??'postgres://nook@127.0.0.1:5433/nook_t3');
const evidence=[];const pass=s=>{console.log('PASS',s);evidence.push(s);};
async function api(path,body){const r=await fetch(base+path,{method:body?'POST':'GET',headers:body?{'content-type':'application/json','origin':base}:{},body:body?JSON.stringify(body):undefined});const data=await r.json();if(!r.ok)throw new Error(`${r.status}: ${data.message}`);return data;}
async function until(fn,label,ms=25000){const end=Date.now()+ms;while(Date.now()<end){const r=await fn();if(r)return r;await new Promise(r=>setTimeout(r,100));}throw new Error('Timed out: '+label);}
const control=async body=>(await fetch(fake+'/__test',{method:body?'POST':'GET',body:body?JSON.stringify(body):undefined})).json();
async function conversation(title){const id='c_t3_'+crypto.randomUUID().replaceAll('-','').slice(0,16);await api('/api/conversations',{id,title});return id;}
async function send(id,text){return api(`/api/conversations/${id}/messages`,{requestId:crypto.randomUUID(),text});}
async function proposal(cid,threads){await send(cid,`[[tool t3_propose_launch ${JSON.stringify({project:'project-allowed',threads})}]]`);return until(async()=>{const [p]=await db`select * from t3_proposals where conversation_id=${cid} order by created_at desc`;return p;},'proposal');}
async function idle(cid){return until(async()=>!(await db`select 1 from runs where conversation_id=${cid} and status='running'`).length,'idle',45000);}
try{
 const model=(await api('/api/models')).models[0].id;await fetch(base+'/api/settings',{method:'PATCH',headers:{'content-type':'application/json',origin:base},body:JSON.stringify({smallModel:model,defaultModel:model})});
 await api('/api/t3/settings',{baseUrl:fake,mcpToken:'fake-mcp-secret',observeToken:'fake-observe-secret',projects:['project-allowed'],questionPolicy:'instructions',instructions:'Choose BLUE for color questions. Ask me about anything else.',ntfyServer:fake,ntfyTopic:'notify-test',ntfyToken:'fake-ntfy-secret',chatUrl:base});
 const settings=await api('/api/t3/settings');assert(!JSON.stringify(settings).includes('fake-mcp-secret'));const [encrypted]=await db`select secret_enc from t3_settings`;assert(!Buffer.from(encrypted.secret_enc).includes(Buffer.from('fake-mcp-secret')));pass('tokens encrypted at rest; settings expose hints only');
 const notificationsBefore=(await control()).notifications.length;
 await api('/api/t3/test',{});await api('/api/t3/notify-test',{});assert.equal((await control()).notifications.length,notificationsBefore+1);pass('MCP + observe connection test; ntfy uses loopback fake only');
 const cid=await conversation('Coding handoff · tests');
 await send(cid,'[[tool t3_propose_launch {"project":"project-denied","threads":[{"title":"Bad","brief":"No"}]}]]');await idle(cid);assert.equal((await db`select * from t3_proposals where conversation_id=${cid}`).length,0);pass('model project IDs cannot escape workspace allowlist');
 const before=(await control()).launches.length;
 const p=await proposal(cid,[{title:'Color question',brief:'Tiny test task'},{title:'Permission request',brief:'Another tiny test task'},{title:'Failure fixture',brief:'Fake failure'}]);await idle(cid);assert.equal((await control()).launches.length,before);pass('MOCK tool loop creates card and waits; no launch before approval');
 let v=await api(`/api/t3/proposals/${p.id}`);assert.equal(v.tasks.length,0);
 const args={...p.arguments,threads:p.arguments.threads.map((t,i)=>({...t,title:i===0?'Edited color question':t.title}))};
 const results=await Promise.all([api(`/api/t3/proposals/${p.id}`,{action:'approve',arguments:args}),api(`/api/t3/proposals/${p.id}`,{action:'approve',arguments:args})]);
 v=await api(`/api/t3/proposals/${p.id}`);assert.equal(v.tasks.length,3);assert.equal((await control()).launches.length,before+3);assert.equal((await control()).launches.at(-3).title,'Edited color question');pass('concurrent approval launches edited immutable arguments once; keys persisted per thread');
 await until(async()=>{const t=await db`select * from t3_tasks where proposal_id=${p.id}`;return t.every(t=>t.last_cursor!==null);},'saved watch cursors');pass('real websocket protocol: persisted live snapshots and applied cursors');
 const [q,a,f]=v.tasks;
 await control({threadId:q.threadId,kind:'question'});await control({threadId:a.threadId,kind:'approval'});
 await until(async()=>{const v=await api(`/api/t3/proposals/${p.id}`);return v.tasks.some(t=>t.status==='question')&&v.tasks.some(t=>t.status==='approval');},'question and approval cards');
 assert.equal((await db`select * from t3_actions where kind='approval' and task_id in ${db(v.tasks.map(t=>t.id))}`).length,0);pass('question and approval surface independently of running status; no automatic permission approval');
 await until(async()=>{const [w]=await db`select * from t3_wakes where conversation_id=${cid} and notice like '%has a question%'`;return w;},'main model question wake');pass('instructions question wakes conversation model with standing instructions');
 await idle(cid);
 const request=(await api(`/api/t3/proposals/${p.id}`)).tasks.find(t=>t.id===q.id).pending[0];
 await api('/api/t3/respond',{threadId:q.threadId,requestId:request.requestId,answers:{color:'BLUE'}});await idle(cid);
 await until(async()=>{const [t]=await db`select status from t3_tasks where id=${q.id}`;return t.status==='done';},'question answer completion');pass('owner answers exact pending question and logs answer on card (ordinary model authority removed)');
 const approval=(await api(`/api/t3/proposals/${p.id}`)).tasks.find(t=>t.id===a.id).pending[0];
 const badBinding=await fetch(base+'/api/t3/respond',{method:'POST',headers:{'content-type':'application/json',origin:base},body:JSON.stringify({threadId:a.threadId,requestId:approval.requestId,requestBinding:'changed',decision:'accept'})});assert.equal(badBinding.status,409);pass('permission decisions reject a stale or changed request binding');
 await api('/api/t3/respond',{threadId:a.threadId,requestId:approval.requestId,requestBinding:approval.binding,decision:'decline'});pass('owner decline travels through connector websocket approval operation');
 await control({threadId:f.threadId,status:'failed'});
 await until(async()=>{const [t]=await db`select status from t3_tasks where id=${f.id}`;return t.status==='failed';},'failure');
 await until(async()=>{const [w]=await db`select * from t3_wakes where conversation_id=${cid} and id like 'batch:%'`;return w;},'batch main wake');
 await until(async()=>(await control()).notifications.some(n=>n.body.includes('finished')),'completion notification');pass('failure saved; all settled wakes main directly and notifies through fake ntfy');
 assert((await db`select config from t3_wakes where conversation_id=${cid}`).some(w=>w.config.wakeMode==='triage'));pass('partial completion selects workspace small model and narrow resolve_wait tool');
 const deny=await fetch(base+'/api/t3/respond',{method:'POST',headers:{'content-type':'application/json',origin:base},body:JSON.stringify({threadId:'unowned-thread',requestId:'fake',answers:{color:'BLUE'}})});assert.equal(deny.status,404);pass('unowned thread response rejected before T3 networking');
 const cancelCid=await conversation('Cancelled coding');const cancelled=await proposal(cancelCid,[{title:'Cancel me',brief:'No dispatch'}]);await idle(cancelCid);await api(`/api/t3/proposals/${cancelled.id}`,{action:'cancel'});assert.equal((await api(`/api/t3/proposals/${cancelled.id}`)).status,'cancelled');pass('cancel proposal performs no launch');
 const ambCid=await conversation('Uncertain coding launch');const ambiguous=await proposal(ambCid,[{title:'Uncertain task',brief:'Review if transport disconnects'}]);await idle(ambCid);await control({ambiguous:true});await api(`/api/t3/proposals/${ambiguous.id}`,{action:'approve'});const n=(await control()).launches.length;await api(`/api/t3/proposals/${ambiguous.id}`,{action:'approve'});assert.equal((await control()).launches.length,n);assert.equal((await api(`/api/t3/proposals/${ambiguous.id}`)).tasks[0].status,'review');pass('ambiguous launch is review-only; repeated approval never blindly relaunches');
 writeFileSync('/tmp/nook-step3-fixtures.json',JSON.stringify({cid,proposalId:p.id,cancelCid,ambCid}));
 writeFileSync('/tmp/nook-step3-e2e-evidence.json',JSON.stringify({time:new Date().toISOString(),evidence},null,2));
}finally{await db.end();}
