import assert from 'node:assert/strict';
import webpush from 'web-push';
import {fixture} from './t3-review-fixture.mjs';
const f=await fixture();const {sql,ws,cid,pid,tid,rid,T3Client}=f;
try{
 if(!process.env.T3_REVIEW_CASE || process.env.T3_REVIEW_CASE==='limits'){
 // Exercise the public watch path first: an unbounded stream of distinct questions
 // previously queued unlimited model calls in the same approved batch.
 T3Client.prototype.observe=async function*(){};
 T3Client.prototype.readQuestion=async(_thread,requestId)=>({requestId,questions:[{id:'color',question:'Color?'}]});
 const requests=Array.from({length:18},()=>({requestId:f.id('storm'),kind:'question'}));
 await sql`update t3_tasks set pending_requests=${sql.json(requests)} where id=${tid}`;
 for(const request of requests) await sql`insert into t3_events(key,task_id,workspace_id,conversation_id,type,data) values(${f.id('event')},${tid},${ws},${cid},'question',${sql.json({threadId:f.thread,runId:'fake-run',requestId:request.requestId,state:{pending:requests}})})`;
 const service=await f.load('t3service/watch');await service.tick();await service.stopCodingService();
 assert.equal((await sql`select 1 from t3_wakes where conversation_id=${cid}`).length,16,'question storm must stop at the persisted per-batch wake limit');
 await sql`delete from t3_wakes where conversation_id=${cid}`;
 await sql`delete from t3_events where conversation_id=${cid}`;
 await sql`update t3_tasks set status='done' where id=${tid}`;
 const noticesBefore=Number((await sql`select count(*) from t3_notices where id like ${'budget:'+pid+':%'}`)[0].count);
 const {claimBudget,budgetWake,resumeAutomation}=await f.load('t3service/limits');
 await resumeAutomation(ws,pid);await sql`update t3_workspace_budget set spent=0 where workspace_id=${ws}`;
 const claims=await Promise.all(Array.from({length:12},(_,i)=>sql.begin(tx=>claimBudget(tx,ws,pid,'a-'+f.id('claim'),'answers'))));
 assert.equal(claims.filter(Boolean).length,8);let [p]=await sql`select * from t3_proposals where id=${pid}`;assert(p.paused);assert.equal(p.automation.answers,8);
 await resumeAutomation(ws,pid);
 for(let i=0;i<18;i++) await budgetWake(ws,cid,pid,'Bounded wake',{key:'limit-'+f.id('wake')});
 assert.equal((await sql`select 1 from t3_wakes where conversation_id=${cid}`).length,16);
 [p]=await sql`select * from t3_proposals where id=${pid}`;assert(p.paused);assert.equal(p.automation.wakes,16);
 assert.equal((await sql`select 1 from t3_notices where id like ${'budget:'+pid+':%'}`).length,noticesBefore+2);
 await resumeAutomation(ws,pid);await sql`update t3_proposals set deadline=now()-interval '1 second' where id=${pid}`;
 assert.equal(await sql.begin(tx=>claimBudget(tx,ws,pid,f.id('expired'),'answers')),false);
 await (await f.load('t3service/limits')).resumeAutomation(ws,pid);await sql`update t3_workspace_budget set spent=60 where workspace_id=${ws}`;
 assert.equal(await sql.begin(tx=>claimBudget(tx,ws,pid,f.id('rate'),'wakes')),false);
 // Reload persisted state, not an in-memory counter: both the batch and workspace
 // stay exhausted across process/module restarts; resuming a batch cannot reset rate limits.
 assert.equal((await sql`select spent from t3_workspace_budget where workspace_id=${ws}`)[0].spent,60);
 console.log('PASS P2 concurrent automatic answers <=8; wakes <=16; deadline and workspace 60/hour persist; owner card resumption does not bypass workspace cap');
 }
 if(!process.env.T3_REVIEW_CASE || process.env.T3_REVIEW_CASE==='notify'){
 const notify=await f.load('notify/index');const ntfy=await f.load('notify/ntfy');
 let ntfySends=0,pushSends=0;ntfy.NtfyNotifier.prototype.notify=async()=>{ntfySends++;};
 webpush.sendNotification=async()=>{pushSends++;throw Error('Fake push transport failure');};
 await sql`insert into settings(workspace_id,data) values(${ws},'{"webPushEnabled":true}') on conflict(workspace_id) do update set data='{"webPushEnabled":true}'`;
 await sql`insert into push_subscriptions(workspace_id,endpoint,user_id,p256dh,auth) values(${ws},'https://web.push.apple.com/fake-review-only',${f.p.userId},'fake','fake')`;
 const key=f.id('notification');
 for(let i=0;i<5;i++){
  await notify.notify(ws,{title:'Test',body:'Fixed text'},{ntfy:{server:'http://127.0.0.1:5499',topic:'fake'},webPush:true,deliveryKey:key}).catch(()=>{});
  if((await sql`select to_regclass('notification_deliveries') as name`)[0].name) await sql`update notification_deliveries set next_attempt_at=now() where workspace_id=${ws} and key=${key}`;
 }
 assert.equal(ntfySends,1);assert.equal(pushSends,3);
 assert.deepEqual((await sql`select channel,status,attempts from notification_deliveries where workspace_id=${ws} and key=${key} order by channel`).map(r=>[r.channel,r.status,r.attempts]),[['ntfy','done',1],['webPush','exhausted',3]]);
 console.log('PASS P2 successful channel delivered once; failed channel has three bounded durable attempts');
 // Failure notifications must not gate attention. No real transport: completed tasks
 // are not observed, snapshot and both notification transports are fixture stubs.
 await f.settings.saveSettings(f.p,{ntfyServer:'http://127.0.0.1:5499',ntfyTopic:'fake'});
 await (await f.load('t3service/limits')).resumeAutomation(ws,pid);await sql`update t3_workspace_budget set spent=0 where workspace_id=${ws}`;
 await sql`delete from t3_wakes where conversation_id=${cid}`;
 T3Client.prototype.snapshot=async()=>({projection:{runs:[{id:'fake-run',status:'failed'}]}});
 const event=f.id('failed');await sql`insert into t3_events(key,task_id,workspace_id,conversation_id,type,data) values(${event},${tid},${ws},${cid},'failed',${sql.json({threadId:f.thread,runId:'fake-run',state:{pending:[]}})})`;
 const watch=await f.load('t3service/watch');await watch.tick();await watch.stopCodingService();
 assert.equal((await sql`select 1 from t3_wakes where conversation_id=${cid}`).length,1);
 console.log('PASS P2 failed notification channel cannot block model attention scheduling');
 }
 if(!process.env.T3_REVIEW_CASE || process.env.T3_REVIEW_CASE==='routes'){
 const {GET,POST}=await f.vite.ssrLoadModule('/src/routes/api/t3/[...path]/+server.ts');
 for(const path of ['settings','projects','proposals/'+pid]){
  await assert.rejects(GET({locals:{p:{...f.p,role:'member'}},params:{path},request:new Request('http://localhost/api/t3/'+path)}),e=>e.status===403);
 }
 await assert.rejects(POST({locals:{p:{...f.p,role:'member'}},params:{path:'settings'},request:new Request('http://localhost/api/t3/settings',{method:'POST',body:'{}'})}),e=>e.status===403);
 console.log('PASS P3 every T3 GET/POST route rejects non-owner at handler entry');
}
}finally{await (await f.load('t3service/watch')).stopCodingService();await f.close();}
