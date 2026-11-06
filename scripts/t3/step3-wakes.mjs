/** Engine-level MOCK acceptance: no provider API calls. Dedicated nook_t3 database only. */
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import postgres from 'postgres';
import {writeFileSync} from 'node:fs';
Object.assign(process.env,{DATABASE_URL:process.env.DATABASE_URL??'postgres://nook@127.0.0.1:5433/nook_t3',AUTH_MODE:'dev',NOOK_ALLOW_DEV_AUTH:'1',OWNER_EMAIL:'owner@example.com',NOOK_MOCK_MODELS:'1'});
const vite=await createServer({server:{middlewareMode:true,hmr:{port:24689}},appType:'custom'});
const db=postgres(process.env.DATABASE_URL);const evidence=[];const pass=s=>{evidence.push(s);console.log('PASS',s);};
async function until(fn,label){const end=Date.now()+30000;while(Date.now()<end){if(await fn())return;await new Promise(r=>setTimeout(r,50));}throw new Error('Timed out: '+label);}
try{
 const {wake,drainWakes,history,stop}=await vite.ssrLoadModule('/src/lib/server/runs.ts');
 const [ws]=await db`select id from workspaces limit 1`;
 const [conn]=await db`select * from connections where kind='mock' limit 1`;
 const model=`${conn.id}:mock-fast`;
 await db`update settings set data=data || ${db.json({smallModel:model,defaultModel:model})} where workspace_id=${ws.id}`;
 const cid='c_wakes_'+Date.now();await db`insert into conversations(id,workspace_id,title) values(${cid},${ws.id},'Wake engine acceptance')`;
 for(const action of ['respond','wait','escalate']){
  const key=`test-${action}-${Date.now()}`;
  await wake(ws.id,cid,`[[tool resolve_wait ${JSON.stringify({action,note:`Validated ${action} decision.`})}]]`,{key,model:'small'});
  await until(async()=>{const [w]=await db`select status from t3_wakes where id=${key}`;return w.status==='completed';},action);
  const [w]=await db`select * from t3_wakes where id=${key}`;assert.equal(w.decision.action,action);
  const [run]=await db`select * from runs where id=${w.run_id}`;assert.deepEqual(run.config.tools,['resolve_wait']);
  const [out]=await db`select * from messages where id=${run.output_message_id}`;
  if(action==='respond')assert.equal(out.text,'Validated respond decision.');else assert(out.superseded_at);
  if(action==='escalate')assert.equal((await db`select * from t3_wakes where id=${key+':main'}`).length,1);
  pass(`structured ${action}: validated, recorded, narrow tools; ${action==='respond'?'short assistant note':action==='wait'?'no chat noise':'main wake queued'}`);
  await until(async()=>!(await db`select 1 from runs where conversation_id=${cid} and status='running'`).length,'idle');
 }
 // Hold an existing run: wake must remain durable without changing the history prefix.
 const hold='hold_'+Date.now();await db.begin(async tx=>{await tx`select 1 from conversations where id=${cid} for no key update`;await tx`insert into runs(id,workspace_id,conversation_id,status,config) values(${hold},${ws.id},${cid},'running',${db.json({modelRef:model,connectionId:conn.id,kind:'mock',model:'mock-fast',author:'assistant',effort:'low',maxTokens:1000,tools:[]})})`;});
 const before=await db`select id,text,context from messages where conversation_id=${cid} order by seq`;
 await wake(ws.id,cid,'Queued while busy.',{key:'busy-'+hold});
 const [queued]=await db`select * from t3_wakes where id=${'busy-'+hold}`;assert.equal(queued.status,'pending');
 assert.deepEqual(await db`select id,text,context from messages where conversation_id=${cid} order by seq`,before);
 await db`update runs set status='completed' where id=${hold}`;await drainWakes(ws.id,cid);
 await until(async()=>{const [w]=await db`select status from t3_wakes where id=${'busy-'+hold}`;return w.status==='completed';},'queued wake drain');
 const notices=await db`select * from messages where conversation_id=${cid} and role='system' order by seq`;
 assert(notices.every(n=>n.author==='nook'&&n.text.startsWith('[nook notice] ')&&n.context===''));
 assert.deepEqual((await db`select id,text,context from messages where conversation_id=${cid} order by seq`).slice(0,before.length),[...before]);
 await wake(ws.id,cid,'different duplicate notice',{key:'busy-'+hold});assert.equal((await db`select * from t3_wakes where id=${'busy-'+hold}`).length,1);
 pass('busy wake persists; idle drain appends visible system notice once; earlier text/context stays byte identical');
 const anchor=(await db`select id from messages where conversation_id=${cid} order by seq desc limit 1`)[0].id;
 const h1=await history(cid,anchor),h2=await history(cid,anchor);
 assert.deepEqual(h1,h2);assert(h1.some(t=>t.role==='user'&&t.text==='[nook notice] Queued while busy.'));
 pass('actual provider history maps notices to user-role turns and replays byte identical');
 const cancelKey='cancel-'+Date.now();await wake(ws.id,cid,'Cancellation test.',{key:cancelKey});
 const [owner]=await db`select m.user_id,u.email from memberships m join users u on u.id=m.user_id where workspace_id=${ws.id} limit 1`;
 await stop({workspaceId:ws.id,userId:owner.user_id,email:owner.email,role:'owner'},cid);
 const [cancelled]=await db`select status from t3_wakes where id=${cancelKey}`;assert.equal(cancelled.status,'cancelled');
 pass('stopping a wake records cancellation durably for question-notification fallback');
 const capacityCid='c_capacity_'+Date.now();await db`insert into conversations(id,workspace_id) values(${capacityCid},${ws.id})`;
 const held=[];for(let i=0;i<6;i++){const id='c_hold_'+Date.now()+'_'+i,run='capacity_'+id;held.push(run);await db`insert into conversations(id,workspace_id) values(${id},${ws.id})`;await db`insert into runs(id,workspace_id,conversation_id,status,config) values(${run},${ws.id},${id},'running',${db.json({modelRef:model,connectionId:conn.id,kind:'mock',model:'mock-fast',author:'assistant',effort:'low',maxTokens:1000})})`;}
 const capKey='capacity-wake-'+Date.now();await wake(ws.id,capacityCid,'Wait for workspace capacity.',{key:capKey});
 assert.equal((await db`select status from t3_wakes where id=${capKey}`)[0].status,'pending');assert.equal((await db`select * from messages where conversation_id=${capacityCid}`).length,0);
 await db`update runs set status='completed' where id in ${db(held)}`;await drainWakes(ws.id,capacityCid);
 await until(async()=>{const [w]=await db`select status from t3_wakes where id=${capKey}`;return w.status==='completed';},'capacity drain');
 pass('workspace capacity prevents wake execution and notice insertion; freeing capacity drains it');
 const {questionSettings}=await vite.ssrLoadModule('/src/lib/server/t3service/settings.ts');
 await db`update t3_settings set data=data || ${db.json({assistantPolicies:{'test-assistant':{questionPolicy:'ask',instructions:'Owner decides.'}}})} where workspace_id=${ws.id}`;
 const persona='c_policy_'+Date.now();await db`insert into conversations(id,workspace_id,kind,members) values(${persona},${ws.id},'persona','["test-assistant"]')`;
 assert.equal((await questionSettings(ws.id,persona)).questionPolicy,'ask');pass('persona policy overrides the workspace instructions policy at runtime');
 writeFileSync('/tmp/nook-step3-wakes-evidence.json',JSON.stringify({evidence},null,2));
}finally{await db.end(); const {sql}=await vite.ssrLoadModule('/src/lib/server/db.ts');await sql.end({timeout:2});await vite.close();}
process.exit(0);
