import assert from 'node:assert/strict';import postgres from 'postgres';import {readFileSync,writeFileSync} from 'node:fs';
const db=postgres(process.env.DATABASE_URL??'postgres://nook@127.0.0.1:5433/nook_t3'),base=process.env.NOOK_TEST_URL??'http://127.0.0.1:5201';const f=JSON.parse(readFileSync('/tmp/nook-step3-fixtures.json'));
const evidence=[];const pass=s=>{console.log('PASS',s);evidence.push(s);};
async function api(path,body){const r=await fetch(base+path,{method:body?'POST':'GET',headers:body?{'content-type':'application/json',origin:base}:{},body:body?JSON.stringify(body):undefined});const d=await r.json();if(!r.ok)throw new Error('API '+r.status);return d;}
async function until(fn){for(let i=0;i<400;i++){const r=await fn();if(r)return r;await new Promise(r=>setTimeout(r,100));}throw new Error('Timeout');}
async function idle(){await until(async()=>!(await db`select 1 from runs where conversation_id=${f.cid} and status='running'`).length);}
async function proposeMessage(threadId,text){await idle();await api(`/api/conversations/${f.cid}/messages`,{requestId:crypto.randomUUID(),text:`[[tool t3_propose_message ${JSON.stringify({threadId,message:text})}]]`});const p=await until(async()=>{const [p]=await db`select * from t3_proposals where conversation_id=${f.cid} and kind='message' and arguments->>'message'=${text} order by created_at desc limit 1`;return p;});await idle();return p;}
try{
 const [task]=await db`select * from t3_tasks where proposal_id=${f.proposalId} and thread_id is not null order by id limit 1`;
 const cancelled=await proposeMessage(task.thread_id,'Cancelled new instructions '+Date.now());await api(`/api/t3/proposals/${cancelled.id}`,{action:'cancel'});await api(`/api/t3/proposals/${cancelled.id}`,{action:'approve'});assert.equal((await db`select * from t3_actions where request_id=${cancelled.id}`).length,0);pass('cancelled message proposal cannot dispatch through a later approve request');
 const p=await proposeMessage(task.thread_id,'Approved new instructions '+Date.now());await Promise.all([api(`/api/t3/proposals/${p.id}`,{action:'approve'}),api(`/api/t3/proposals/${p.id}`,{action:'approve'})]);
 const [a]=await db`select * from t3_actions where request_id=${p.id}`;assert.equal(a.status,'done');assert.equal((await db`select * from t3_actions where request_id=${p.id}`).length,1);
 await until(async()=>{const [t]=await db`select * from t3_tasks where id=${task.id}`;return t.run_id!==task.run_id&&t.status==='running';});pass('new instructions require approval, send once, record new run ID, and restart the watch');
 await api('/api/t3/settings',{questionPolicy:'ask'});await fetch((process.env.FAKE_T3_URL??'http://127.0.0.1:5211')+'/__test',{method:'POST',body:JSON.stringify({threadId:task.thread_id,kind:'question'})});
 const request=await until(async()=>{const v=await api(`/api/t3/proposals/${f.proposalId}`);return v.tasks.find(t=>t.id===task.id).pending.find(p=>p.kind==='question');});
 await idle();await api(`/api/conversations/${f.cid}/messages`,{requestId:crypto.randomUUID(),text:`[[tool t3_answer_question ${JSON.stringify({threadId:task.thread_id,requestId:request.requestId,answers:{color:'BLUE'}})}]]`});await idle();assert.equal((await db`select * from t3_actions where task_id=${task.id} and request_id=${request.requestId}`).length,0);pass('ask policy blocks model question responses before dispatch');
 await api('/api/t3/respond',{threadId:task.thread_id,requestId:request.requestId,answers:{color:'BLUE'}});pass('owner can answer a question under ask policy');
 const stale=await fetch(base+'/api/t3/respond',{method:'POST',headers:{'content-type':'application/json',origin:base},body:JSON.stringify({threadId:task.thread_id,requestId:request.requestId,answers:{color:'GREEN'}})});assert.equal(stale.status,409);pass('stale or already answered request is rejected');
 await api('/api/t3/settings',{questionPolicy:'instructions',assistantPolicies:{'test-assistant':{questionPolicy:'ask',instructions:'Owner decides every question.'}}});
 const cid='c_persona_'+Date.now();await api('/api/conversations',{id:cid,kind:'persona',members:['test-assistant']});
 const s=await api('/api/t3/settings');assert.equal(s.data.assistantPolicies['test-assistant'].questionPolicy,'ask');pass('assistant question policy overrides persist alongside workspace defaults');
 writeFileSync('/tmp/nook-step3-authority-evidence.json',JSON.stringify({evidence},null,2));
}finally{await db.end();}
