// Isolated local DB only; fake provider servers and mock models, no API keys or remote calls.
// DATABASE_URL=postgres://nook@127.0.0.1:5433/nook_engine_steer_1105 NOOK_MOCK_MODELS=1 node tests/review-steering-checkpoints.mjs
import assert from 'node:assert/strict';
import {createServer as viteServer} from 'vite';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
assert.match(process.env.DATABASE_URL??'',/\/nook_engine_steer_/);
process.env.NOOK_CHECKPOINT_CHARS='2500';
const vite=await viteServer({server:{middlewareMode:true,hmr:false},optimizeDeps:{noDiscovery:true,include:[]}});
const id=p=>p+'_'+randomUUID().replaceAll('-','');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const until=async fn=>{for(let i=0;i<700;i++){const r=await fn();if(r)return r;await sleep(20);}throw Error('Timeout');};
let sql;const servers=[];
try {
 const db=await vite.ssrLoadModule('/src/lib/server/db.ts');sql=db.sql;await db.migrate();
 const runs=await vite.ssrLoadModule('/src/lib/server/runs.ts');
 const {compactContext}=await vite.ssrLoadModule('/src/lib/server/checkpoints.ts');
 const {registerTool}=await vite.ssrLoadModule('/src/lib/server/tools/registry.ts');
 const {availableModels,setSettings}=await vite.ssrLoadModule('/src/lib/server/models.ts');
 const {encryptSecret}=await vite.ssrLoadModule('/src/lib/server/crypto.ts');
 const {store}=await vite.ssrLoadModule('/src/lib/server/memory/store.ts');
 const ws=id('ws'),uid=id('u');await sql`insert into workspaces(id,name) values(${ws},'Steer tests')`;await sql`insert into users(id,email) values(${uid},${uid+'@example.com'})`;await sql`insert into memberships(workspace_id,user_id) values(${ws},${uid})`;
 const p={workspaceId:ws,userId:uid,email:uid+'@example.com',role:'owner'};
 const models=await availableModels(p),slow=models.find(m=>m.id.endsWith(':mock-slow')).id,fast=models.find(m=>m.id.endsWith(':mock-fast')).id;
 const conv=async()=>{const cid=id('c');await sql`insert into conversations(id,workspace_id) values(${cid},${ws})`;return cid;};
 const send=(cid,text,extra={})=>runs.accept(p,cid,{text,requestId:id('req'),modelId:fast,...extra});
 const done=runId=>until(async()=>{const [r]=await sql`select * from runs where id=${runId}`;return r.status!=='running'&&r;});
 const idle=cid=>until(async()=>!(await sql`select 1 from runs where conversation_id=${cid} and status='running'`).length && !(await sql`select 1 from pending_inputs where conversation_id=${cid}`).length);
 // Freeze a real tool while steers merge. Tool result and steer order must survive next request.
 let gate,release,entered;registerTool({name:'steer_gate',label:'Gate',description:'test gate',inputSchema:{type:'object'},async run(){entered=true;await gate;return {content:'paired outcome'};}});
 for(const kind of ['anthropic','openai','openai-compatible']) {
  const captured=[];let probe=false;
  const server=createServer(async(req,res)=>{
   let b='';for await(const c of req)b+=c;const body=JSON.parse(b);captured.push(body);
   res.writeHead(200,{'content-type':'text/event-stream'});
   const ev=(type,data)=>res.write(`event: ${type}\ndata: ${JSON.stringify({type,...data})}\n\n`);
   if(kind==='anthropic') {
    ev('message_start',{message:{id:id('msg'),type:'message',role:'assistant',model:body.model,content:[],stop_reason:null,stop_sequence:null,usage:{input_tokens:12,output_tokens:1}}});
    ev('content_block_start',{index:0,content_block:probe?{type:'text',text:''}:{type:'tool_use',id:'call_gate',name:'steer_gate',input:{}}});
    ev('content_block_delta',{index:0,delta:probe?{type:'text_delta',text:'Next answer.'}:{type:'input_json_delta',partial_json:'{}'}});ev('content_block_stop',{index:0});ev('message_delta',{delta:{stop_reason:probe?'end_turn':'tool_use',stop_sequence:null},usage:{output_tokens:4}});ev('message_stop',{});
   } else if(kind==='openai') {
    if(probe)ev('response.output_text.delta',{delta:'Next answer.'});
    ev('response.completed',{response:{id:id('resp'),status:'completed',output:probe?[{type:'message',role:'assistant',id:id('msg'),status:'completed',content:[{type:'output_text',text:'Next answer.',annotations:[]}]}]:[{type:'reasoning',id:'rs_gate',encrypted_content:'opaque-signature',summary:[]},{type:'function_call',id:'fc_gate',call_id:'call_gate',name:'steer_gate',arguments:'{}'}],usage:{input_tokens:12,output_tokens:4}}});
   } else {
    res.write('data: '+JSON.stringify({choices:[{index:0,delta:probe?{content:'Next answer.'}:{tool_calls:[{index:0,id:'call_gate',type:'function',function:{name:'steer_gate',arguments:'{}'}}]},finish_reason:probe?'stop':'tool_calls'}]})+'\n\ndata: [DONE]\n\n');
   }
   res.end();
  });servers.push(server);await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const cn=id('cn'),enc=encryptSecret('fake-local-key',ws+':'+cn);
  await sql`insert into connections(id,workspace_id,kind,label,base_url,secret_enc,key_version,models) values(${cn},${ws},${kind},'Fixture',${'http://127.0.0.1:'+server.address().port+'/v1'},${enc.data},${enc.version},${sql.json([{id:'fixture',caps:{effort:['low'],steer:true,vision:true}}])})`;
  const cid=await conv(),modelId=cn+':fixture';entered=false;gate=new Promise(r=>release=r);
  const first=await send(cid,'Use the gate',{modelId});await until(()=>entered);
  const queued=await send(cid,'Ordinary queued',{mode:'queue',modelId});
  const req=id('req');const steer=await send(cid,'Steer A',{mode:'steer',modelId,requestId:req});
  assert.deepEqual(await send(cid,'Steer A',{mode:'steer',modelId,requestId:req}),steer);
  const second=await send(cid,'Steer B',{mode:'steer',modelId});assert.equal(second.queuedId,steer.queuedId);
  const [pending]=await sql`select * from pending_inputs where id=${steer.queuedId}`;assert.equal(pending.text,'Steer A\n\nSteer B');assert.equal(pending.reason,'steering');
  probe=true;release();assert.equal((await done(first.runId)).stop_reason,'steered');await idle(cid);
  const [m]=await sql`select * from messages where run_id=${first.runId}`;assert.equal(m.state,'done');assert.equal(m.delivery,'steered');assert.deepEqual(m.native.content,[]);assert.equal(m.native.steps[0].results.length,1);
  const replay=captured[1];
  if(kind==='anthropic') {
   assert.equal(replay.messages.at(-2).content.filter(b=>b.type==='tool_use').length,1);
   assert.deepEqual(replay.messages.at(-1).content.map(b=>b.type),['tool_result','text']);
   assert.equal(replay.messages.at(-1).content[1].text.trim(),'Steer A\n\nSteer B');
  } else if(kind==='openai') {
   assert.equal(replay.input.at(-2).type,'function_call_output');assert.equal(replay.input.at(-1).role,'user');
   assert.equal(replay.input.filter(x=>x.type==='function_call').length,1);assert.equal(replay.input.find(x=>x.type==='reasoning').encrypted_content,'opaque-signature');
  } else {
   assert.equal(replay.messages.at(-2).role,'tool');assert.equal(replay.messages.at(-1).role,'user');assert(replay.messages.every(m=>!Array.isArray(m)));
   assert.equal(replay.messages.filter(m=>m.tool_calls).length,1);
  }
  const delivered=await sql`select text,delivery from messages where conversation_id=${cid} and role='user' order by seq`;
  assert.equal(delivered[1].delivery,'steered');assert.equal(delivered[2].text,'Ordinary queued');
  const duplicate=await send(cid,'Steer A',{modelId,mode:'steer',requestId:req});assert.equal(duplicate.status,'started');
  console.log('PASS',kind,'paired tool boundary, merged steers, priority, ledger replay and request shape');
  const compactCid=await conv();
  for(let n=0;n<6;n++) {
   await sql`insert into messages(id,workspace_id,conversation_id,role,author,text) values(${id('m')},${ws},${compactCid},'user','me',${'Checkpoint source '+n})`;
   await sql`insert into messages(id,workspace_id,conversation_id,role,author,text) values(${id('m')},${ws},${compactCid},'assistant','assistant','Prior answer.')`;
  }
  await setSettings(p,{smallModel:modelId});
  const index=captured.length;assert((await compactContext(ws,compactCid,{manual:true})).compacted);
  assert.equal(captured[index].model,'fixture');
  await done((await send(compactCid,'After compaction A',{modelId})).runId);
  await done((await send(compactCid,'After compaction B',{modelId})).runId);
  const a=kind==='openai'?captured[index+1].input:captured[index+1].messages;
  const b=kind==='openai'?captured[index+2].input:captured[index+2].messages;
  assert(JSON.stringify(a).includes('checkpoint'));
  assert.deepEqual(b.slice(0,a.length),a,'after checkpoint, full request prefix remains byte identical');
  console.log('PASS',kind,'SMALL-model summary request, labelled checkpoint turn, exact later native replay');

 }
 // Stop keeps pending steer, converts it into paused ordinary queue.
 let cid=await conv();entered=false;gate=new Promise(r=>release=r);
 let first=await send(cid,'[[tool steer_gate {}]]',{modelId:slow});await until(()=>entered);
 await send(cid,'Keep this steer',{mode:'steer'});await runs.stop(p,cid);release();await done(first.runId);await sleep(100);
 let [q]=await sql`select * from pending_inputs where conversation_id=${cid}`;assert.equal(q.reason,'queued');assert.equal(await runs.drain(ws,cid),false);
 console.log('PASS stop converts steer into paused queue');
 // Thinking handoff and streaming deadline, portable partial text, no late flush resurrection.
 cid=await conv();first=await send(cid,'Discuss concurrency',{modelId:slow});const start=Date.now();await send(cid,'hello',{mode:'steer'});assert.equal((await done(first.runId)).stop_reason,'steered');assert(Date.now()-start<1800);await idle(cid);
 cid=await conv();first=await send(cid,'Discuss concurrency',{modelId:slow});await until(async()=>{const [m]=await sql`select * from messages where run_id=${first.runId}`;return m.text.length>12;});
 const before=Date.now();await send(cid,'hello',{mode:'steer'});assert.equal((await done(first.runId)).stop_reason,'steered');assert(Date.now()-before<2100);
 const [partial]=await sql`select * from messages where run_id=${first.runId}`;assert.equal(partial.state,'stopped');assert.equal(partial.native,null);assert.equal(partial.delivery,'steered');assert(partial.text);await idle(cid);await sleep(450);assert.equal((await sql`select text from messages where id=${partial.id}`)[0].text,partial.text);
 console.log('PASS thinking/text steering bounded, partial portable text and fenced flushes');
 // Small model checkpoint with real source history; retained tail remains append-only afterwards.
 await setSettings(p,{smallModel:fast,defaultModel:slow});
 cid=await conv();
 for(let n=0;n<6;n++) {await sql`insert into messages(id,workspace_id,conversation_id,role,author,text) values(${id('m')},${ws},${cid},'user','me',${'Decision '+n+': use teal.'})`;await sql`insert into messages(id,workspace_id,conversation_id,role,author,text,native) values(${id('m')},${ws},${cid},'assistant','assistant',${'Artifact visual-'+n},${sql.json({kind:'anthropic',content:[{type:'thinking',thinking:'old',signature:'old-signature'}]})})`;}
 const [visualMessage]=await sql`select id from messages where conversation_id=${cid} and role='assistant' order by seq offset 3 limit 1`;
 const aid=id('art');
 await sql`insert into artifacts(id,workspace_id,conversation_id,message_id,kind,title,text_alt,spec) values(${aid},${ws},${cid},${visualMessage.id},'table','Garden costs','Visual alternative: basil costs 12 dollars.',${sql.json({})})`;
 await sql`insert into artifact_versions(workspace_id,artifact_id,version,conversation_id,message_id,kind,title,text_alt,spec) values(${ws},${aid},1,${cid},${visualMessage.id},'table','Garden costs','Visual alternative: basil costs 12 dollars.',${sql.json({})})`;
 const staleRun=id('run');await sql`insert into runs(id,workspace_id,conversation_id,status,config,output_message_id) values(${staleRun},${ws},${cid},'completed',${sql.json({})},${visualMessage.id})`;
 await sql`update messages set run_id=${staleRun} where id=${visualMessage.id}`;
 const jobs=await Promise.all([compactContext(ws,cid,{manual:true}),compactContext(ws,cid)]);assert(jobs[0].compacted);assert(!jobs[1].compacted);
 const [cp]=await sql`select * from checkpoints where conversation_id=${cid}`;assert.equal(cp.model,fast);assert.match(cp.text,/Decision/);assert.match(cp.text,/Visual alternative: basil costs 12 dollars/);assert.equal((await sql`select 1 from messages where conversation_id=${cid} and native is not null`).length,0);
 await sql`update messages set native=${sql.json({kind:'anthropic',content:[{type:'thinking',signature:'late-old-signature'}]})} where id=${visualMessage.id}`;assert.equal((await sql`select native from messages where id=${visualMessage.id}`)[0].native,null);
 first=await send(cid,'hello');await done(first.runId);
 let h=await runs.history(cid,(await sql`select output_message_id from runs where id=${first.runId}`)[0].output_message_id);assert.match(h[0].text,/<context source="checkpoint">/);assert(h.length<10);
 assert.deepEqual(await runs.history(cid,(await sql`select output_message_id from runs where id=${first.runId}`)[0].output_message_id),h);
 console.log('PASS durable SMALL-model checkpoint, old reasoning dropped, stable tail replay, one job');
 // Forget while a summary job is in flight must fence the stale write, and rebuild omits source pair.
 const original=(await sql`select id from messages where conversation_id=${cid} and role='user' order by seq`)[0];
 const fact=await store.remember(ws,{text:'Decision 0: use teal.',sources:[original.id],conversationId:cid,explicit:true});
 const job=compactContext(ws,cid,{manual:true});await sleep(60);await store.forget(ws,fact.id);await job;
 assert.equal((await sql`select * from checkpoints where conversation_id=${cid}`).length,0);
 await compactContext(ws,cid,{manual:true});const [rebuilt]=await sql`select * from checkpoints where conversation_id=${cid}`;assert(rebuilt);assert(!rebuilt.text.includes('Decision 0:'));assert(!rebuilt.text.includes('visual-0'));
 await runs.editMessage(p,original.id,{text:'Edited oldest source',requestId:id('req'),modelId:fast});assert.equal((await sql`select * from checkpoints where conversation_id=${cid}`).length,0);await idle(cid);
 assert.equal((await compactContext(ws,await conv(),{manual:true})).compacted,false);
 console.log('PASS forget fences in-flight summary; rebuild excludes forgotten pair; edit invalidates; trivial skipped');
 // Automatic trigger and input accepted while a manual compaction owns the conversation.
 const auto=await conv();
 for(let n=0;n<6;n++) {
  await sql`insert into messages(id,workspace_id,conversation_id,role,author,text) values(${id('m')},${ws},${auto},'user','me',${'Long retained facts. '.repeat(35)+n})`;
  await sql`insert into messages(id,workspace_id,conversation_id,role,author,text) values(${id('m')},${ws},${auto},'assistant','assistant','Acknowledged.')`;
 }
 await done((await send(auto,'hello')).runId);
 assert((await sql`select 1 from checkpoints where conversation_id=${auto}`).length);
 const manual=await conv();
 for(let n=0;n<6;n++) await sql`insert into messages(id,workspace_id,conversation_id,role,author,text) values(${id('m')},${ws},${manual},'user','me',${'Plan item '+n})`;
 const pendingJob=compactContext(ws,manual,{manual:true});await sleep(35);
 const queued=await send(manual,'hello while compacting',{mode:'steer'});assert.equal(queued.status,'queued');
 assert.equal((await sql`select reason from pending_inputs where id=${queued.queuedId}`)[0].reason,'compacting');
 await pendingJob;await runs.drain(ws,manual);await idle(manual);
 assert.equal((await sql`select delivery from messages where conversation_id=${manual} and text='hello while compacting'`)[0].delivery,'queued');
 console.log('PASS automatic threshold and queue while compacting');
 const during=await conv();
 for(let n=0;n<6;n++) await sql`insert into messages(id,workspace_id,conversation_id,role,author,text) values(${id('m')},${ws},${during},'user','me',${'Large source '.repeat(80)+n})`;
 first=await send(during,'Discuss this',{modelId:slow});
 await until(async()=>(await sql`select checkpoint_job from conversations where id=${during}`)[0].checkpoint_job);
 await send(during,'hello after summary cancellation',{mode:'steer'});
 assert.equal((await done(first.runId)).stop_reason,'steered');await idle(during);
 assert.equal((await sql`select delivery from messages where conversation_id=${during} and text='hello after summary cancellation'`)[0].delivery,'steered');
 console.log('PASS steer during automatic checkpoint cancels summary and still drains');
 const hang=createServer(async(req,res)=>{for await(const _ of req){}res.writeHead(200,{'content-type':'text/event-stream'});res.flushHeaders();});servers.push(hang);
 await new Promise(r=>hang.listen(0,'127.0.0.1',r));const cn=id('cn');
 await sql`insert into connections(id,workspace_id,kind,label,base_url,models) values(${cn},${ws},'openai-compatible','Timeout fixture',${'http://127.0.0.1:'+hang.address().port},${sql.json([{id:'hang',caps:{effort:[]}}])})`;
 await setSettings(p,{smallModel:cn+':hang'});
 const timeoutCid=await conv();for(let n=0;n<6;n++)await sql`insert into messages(id,workspace_id,conversation_id,role,author,text) values(${id('m')},${ws},${timeoutCid},'user','me',${'Timeout source '+n})`;
 const clock=Date.now();await assert.rejects(compactContext(ws,timeoutCid,{manual:true}));assert(Date.now()-clock<33000);
 assert.equal((await sql`select checkpoint_job from conversations where id=${timeoutCid}`)[0].checkpoint_job,null);
 assert.equal((await sql`select 1 from checkpoints where conversation_id=${timeoutCid}`).length,0);
 console.log('PASS stalled provider times out at 30s, releases claim, no incomplete checkpoint');


} finally {
 for(const server of servers){server.closeAllConnections();await new Promise(r=>server.close(r));}
 if(sql){await sleep(150);await sql.end({timeout:2});}await vite.close();
}
