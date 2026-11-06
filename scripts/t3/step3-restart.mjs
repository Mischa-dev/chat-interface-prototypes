/** Usage: prepare; stop only nook on 5201; offline; restart nook; verify. T3 is a fake. */
import assert from 'node:assert/strict';import postgres from 'postgres';import {readFileSync,writeFileSync} from 'node:fs';
const db=postgres(process.env.DATABASE_URL??'postgres://nook@127.0.0.1:5433/nook_t3'),base=process.env.NOOK_TEST_URL??'http://127.0.0.1:5201';const mode=process.argv[2];
const api=async(path,body)=>{const r=await fetch(base+path,{method:body?'POST':'GET',headers:body?{'content-type':'application/json',origin:base}:{},body:body?JSON.stringify(body):undefined});if(!r.ok)throw new Error('API '+r.status);return r.json();};
async function until(fn){for(let i=0;i<300;i++){const r=await fn();if(r)return r;await new Promise(r=>setTimeout(r,100));}throw new Error('Restart test timeout');}
try{
 if(mode==='prepare'){
 const cid='c_restart_'+Date.now();await api('/api/conversations',{id:cid,title:'Durable coding watch'});await api(`/api/conversations/${cid}/messages`,{requestId:crypto.randomUUID(),text:'[[tool t3_propose_launch {"project":"project-allowed","threads":[{"title":"Restart recovery","brief":"Fake only"}]}]]'});
 const p=await until(async()=>{const [p]=await db`select * from t3_proposals where conversation_id=${cid}`;return p;});await api(`/api/t3/proposals/${p.id}`,{action:'approve'});
 const t=await until(async()=>{const [t]=await db`select * from t3_tasks where proposal_id=${p.id}`;return t?.last_cursor!==null&&t?.state?.connector==='live'&&t;});
 writeFileSync('/tmp/nook-step3-restart.json',JSON.stringify({cid,proposalId:p.id,taskId:t.id,threadId:t.thread_id,cursor:Number(t.last_cursor)}));console.log('PASS pre-restart watch checkpoint saved');
 }else{
 const f=JSON.parse(readFileSync('/tmp/nook-step3-restart.json'));
 if(mode==='offline'){await fetch((process.env.FAKE_T3_URL??'http://127.0.0.1:5211')+'/__test',{method:'POST',body:JSON.stringify({threadId:f.threadId,status:'completed'})});console.log('PASS fake task completed while nook server was stopped');}
 if(mode==='verify'){
 await api('/api/models');await until(async()=>{const [t]=await db`select * from t3_tasks where id=${f.taskId}`;return t.status==='done';});
 const data=await(await fetch((process.env.FAKE_T3_URL??'http://127.0.0.1:5211')+'/__test')).json();assert(data.subscriptions.some(s=>s.threadId===f.threadId&&s.cursor===f.cursor));
 const wakes=await db`select * from t3_wakes where conversation_id=${f.cid} and id like 'batch:%'`;assert.equal(wakes.length,1);
 const [task]=await db`select * from t3_tasks where id=${f.taskId}`;assert(Number(task.last_cursor)>f.cursor);
 console.log('PASS server restart resumed exact persisted cursor, reconciled missed completion, one batch wake');writeFileSync('/tmp/nook-step3-restart-evidence.json',JSON.stringify({passed:true,resumedCursor:true,missedCompletion:true,batchWakes:wakes.length},null,2));
 }
 }
}finally{await db.end();}
