// DATABASE_URL=postgres://nook@127.0.0.1:5433/nook_runfix node tests/review-runs.mjs MODE
// Modes run in separate processes so shutdown and fake endpoints are fully isolated.
import assert from 'node:assert/strict';
import { createServer as createVite } from 'vite';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
assert(/\/nook_runfix(?:_review_[a-z0-9_]+)?$/.test(process.env.DATABASE_URL??''));
const mode = process.argv[2];
const vite = await createVite({server:{middlewareMode:true,hmr:false},optimizeDeps:{noDiscovery:true,include:[]}});
let sql, server;
const id = p => `${p}_${randomUUID().replaceAll('-','').slice(0,20)}`;
const sleep = ms => new Promise(r=>setTimeout(r,ms));
async function until(fn) { for(let i=0;i<500;i++){const v=await fn();if(v)return v;await sleep(20);}throw Error('Timed out'); }
try {
  const db = await vite.ssrLoadModule('/src/lib/server/db.ts'); sql=db.sql; await db.migrate();
  const runs = await vite.ssrLoadModule('/src/lib/server/runs.ts');
  const { registerTool } = await vite.ssrLoadModule('/src/lib/server/tools/registry.ts');
  const { encryptSecret } = await vite.ssrLoadModule('/src/lib/server/crypto.ts');
  const { snapshot } = await vite.ssrLoadModule('/src/lib/server/conversations.ts');
  const { subscribe } = await vite.ssrLoadModule('/src/lib/server/bus.ts');
  const ws=id('ws'), cid=id('c'), uid=id('u');
  await sql`insert into workspaces(id,name) values(${ws},'Run regression')`;
  await sql`insert into users(id,email) values(${uid},${uid+'@example.com'})`;
  await sql`insert into memberships(workspace_id,user_id) values(${ws},${uid})`;
  await sql`insert into conversations(id,workspace_id) values(${cid},${ws})`;
  const p={workspaceId:ws,userId:uid,email:uid+'@example.com',role:'owner'};
  let executed=0, requests=[], hang=false, failing=false, probe=false;
  const kind=(mode==='limit-anthropic'||mode==='proposal-anthropic')?'anthropic':'openai';
  server=createServer(async(req,res)=>{
    const chunks=[];for await(const c of req)chunks.push(c);
    const body=JSON.parse(Buffer.concat(chunks));requests.push(body);
    if(hang && requests.length>1){res.writeHead(200,{'content-type':'text/event-stream'});res.flushHeaders();return;}
    if(failing && requests.length>1){res.writeHead(400,{'content-type':'application/json'});res.end('{"error":{"message":"deliberate round failure"}}');return;}
    res.writeHead(200,{'content-type':'text/event-stream'});
    const event=(type,data)=>res.write(`event: ${type}\ndata: ${JSON.stringify({type,...data})}\n\n`);
    const callId='call_'+requests.length;
    const name=mode==='visual-stop'?'make_visual':mode==='proposal-anthropic'?'t3_propose_message':'regression_effect';
    const input=mode==='visual-stop'?{kind:'table',title:'Completed visual',text_alt:'A row',spec:{columns:[{key:'a',label:'A'}],rows:[{a:1}]}}:{};
    if(kind==='anthropic'){
      event('message_start',{message:{id:'msg_'+requests.length,type:'message',role:'assistant',model:body.model,content:[],stop_reason:null,stop_sequence:null,usage:{input_tokens:12,output_tokens:1}}});
      event('content_block_start',{index:0,content_block:probe?{type:'text',text:''}:{type:'tool_use',id:callId,name,input:{}}});
      event('content_block_delta',{index:0,delta:probe?{type:'text_delta',text:'next turn'}:{type:'input_json_delta',partial_json:JSON.stringify(input)}});
      event('content_block_stop',{index:0});event('message_delta',{delta:{stop_reason:probe?'end_turn':'tool_use',stop_sequence:null},usage:{output_tokens:4}});event('message_stop',{});
    }else{
      if(probe)event('response.output_text.delta',{delta:'next turn'});
      event('response.completed',{response:{id:'resp_'+requests.length,status:'completed',output:probe?[{type:'message',id:'msg_'+requests.length,role:'assistant',status:'completed',content:[{type:'output_text',text:'next turn',annotations:[]}]}]:[{type:'function_call',id:'fc_'+callId,call_id:callId,name,arguments:JSON.stringify(input)}],usage:{input_tokens:12,output_tokens:4,input_tokens_details:{cached_tokens:3},output_tokens_details:{reasoning_tokens:2}}}});
    }
    res.end();
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const conn=id('cn'), enc=encryptSecret('fake-test-key',`${ws}:${conn}`);
  const descriptor={id:'test-model',name:'Test',short:'Test',caps:{effort:['low'],vision:true}};
  await sql`insert into connections(id,workspace_id,kind,label,base_url,secret_enc,key_version,models) values(${conn},${ws},${kind},'Fake',${`http://127.0.0.1:${server.address().port}/v1`},${enc.data},${enc.version},${sql.json([descriptor])})`;
  registerTool({name:'regression_effect',label:'Effect',description:'test',inputSchema:{type:'object'},async run(){executed++;return {content:'done'};}});
  if(mode==='proposal-anthropic')registerTool({name:'t3_propose_message',label:'Proposal',description:'fixture',inputSchema:{type:'object'},async run(){return {content:'Proposal saved; owner approval required'};}});
  const send=text=>runs.accept(p,cid,{requestId:id('req'),text,modelId:conn+':test-model'});
  const finished=runId=>until(async()=>{const [r]=await sql`select * from runs where id=${runId}`;return r?.status!=='running'&&r;});
  const output=async runId=>(await sql`select * from messages where run_id=${runId}`)[0];
  if(mode.startsWith('limit-')){
    const first=await send('Always ask for tools');const r=await finished(first.runId);const m=await output(first.runId);
    assert.equal(executed,10);assert.equal(r.status,'failed');assert.equal(m.state,'stopped');assert.match(m.error,/tool limit reached/i);assert.equal(m.native,null);assert.match(m.text,/tool limit reached/i);
    probe=true;assert.equal((await finished((await send('Next turn')).runId)).status,'completed');
    const next=requests.at(-1);
    if(kind==='anthropic')assert(!next.messages.flatMap(m=>m.content).some(b=>b.type==='tool_use'),'no unanswered native call in next request');
    else assert(!next.input.some(i=>i.type==='function_call'),'portable next request');
    assert.equal(r.usage.input,132);console.log('PASS',mode,'10 executed rounds; stopped with safe next-turn request');
  }else if(mode==='proposal-anthropic'){
    const first=await send('Create a proposal');assert.equal((await finished(first.runId)).status,'completed');
    const m=await output(first.runId);assert.deepEqual(m.native.content,[]);assert.equal(m.native.steps.length,1);
    probe=true;assert.equal((await finished((await send('Next turn')).runId)).status,'completed');
    const blocks=requests.at(-1).messages.flatMap(m=>m.content);
    assert.equal(blocks.filter(b=>b.type==='tool_use').length,1);assert.equal(blocks.filter(b=>b.type==='tool_result').length,1);
    console.log('PASS proposal tool boundary replays each Anthropic call/result exactly once');
  }else if(mode==='visual-stop'||mode.startsWith('usage-')){
    hang=mode!=='usage-failure';failing=mode==='usage-failure';
    const first=await send('Complete a tool then wait');
    await until(()=>requests.length>=2);
    if(mode==='visual-stop') await until(async()=> (await output(first.runId)).parts.some(p=>p.type==='artifact'));
    if(mode==='usage-shutdown')await runs.interruptAll();
    else if(!failing)await runs.stop(p,cid);
    const r=await finished(first.runId),m=await output(first.runId);

    assert.equal(m.text,'');assert.equal(m.thinking,null);
    if(mode==='visual-stop'){
      assert.equal(m.superseded_at,null);assert((await snapshot(p,cid)).thread.messages.some(x=>x.id===m.id));
      assert.equal((await sql`select * from artifacts where message_id=${m.id}`).length,1);
    }
    assert.equal(r.usage?.input,12);assert.equal(m.usage?.input,12);assert.equal(r.usage.output,4);assert.equal(r.usage.cacheRead,3);assert.equal(r.usage.reasoning,2);
    console.log('PASS',mode,'completed-round usage preserved; interrupted round unknown');
  }else if(mode==='queue'){
    hang=true;const first=await send('Hold');await until(()=>requests.length>=2);
    const {blobs,digest}=await vite.ssrLoadModule('/src/lib/server/blobs.ts');const bytes=Buffer.from('queued file');const key=await blobs.put(bytes),att=id('att');
    await sql`insert into attachments(id,workspace_id,kind,name,mime,size,sha256,blob_key) values(${att},${ws},'text','queued.txt','text/plain',${bytes.length},${digest(bytes)},${key})`;
    const queued=await runs.accept(p,cid,{requestId:id('req'),text:'Edit with files',attachmentIds:[att],modelId:conn+':test-model'});
    const s=await snapshot(p,cid);assert.equal(s.queue[0].attachments[0].id,att);
    // publishQueue uses the same snapshot reader; check its payload via the bus subscription.
    const events=[];const off=subscribe(ws,e=>events.push(e));await runs.publishQueue(ws,cid);off();assert.equal(events.at(-1).queue[0].attachments[0].id,att);
    const removed=await runs.unqueue(p,queued.queuedId);assert.equal(removed.text,'Edit with files');assert.equal(removed.attachments[0].id,att);
    const [a]=await sql`select * from attachments where id=${att}`;assert.equal(a.request_id,null);assert.equal(a.message_id,null);
    await assert.rejects(runs.unqueue(p,queued.queuedId));await runs.stop(p,cid);
    hang=false;probe=true;const sent=await runs.accept(p,cid,{requestId:id('req'),text:removed.text,attachmentIds:removed.attachments.map(a=>a.id),modelId:conn+':test-model'});await finished(sent.runId);assert.equal(sent.message.attachments[0].id,att);
    console.log('PASS queue snapshot/event/edit release + immediate resend');
  }else if(mode==='memory'){
    probe=true;const {store}=await vite.ssrLoadModule('/src/lib/server/memory/store.ts');
    const fact=await store.remember(ws,{text:'I prefer amber tea',explicit:true});const first=await send('Which tea do I prefer?');await finished(first.runId);
    const [r]=await sql`select * from runs where id=${first.runId}`;const checkpoint=async()=>(await sql`select context from messages where id=${r.input_message_id}`)[0].context;
    const original=await checkpoint();assert.match(original,/amber tea/);
    await finished((await runs.regenerate(p,r.output_message_id,{requestId:id('req')})).runId);assert.equal(await checkpoint(),original,'compatible replay stays byte-identical');
    await store.revise(ws,fact.id,{text:'I prefer violet tea',explicit:true});assert.equal(await checkpoint(),null,'invalid differs from valid-empty');
    const [current]=await sql`select id from messages where conversation_id=${cid} and role='assistant' and superseded_at is null`;
    const regen=await runs.regenerate(p,current.id,{requestId:id('req')});await finished(regen.runId);
    assert.match(await checkpoint(),/violet tea/);assert(!/amber tea/.test(await checkpoint()));
    assert.equal((await output(first.runId)).native,null,'incompatible native reasoning discarded');
    console.log('PASS invalid checkpoint rebuilt on regeneration; compatible replay byte-identical');
  }else throw Error('Unknown mode');
} finally {
  if(server){server.closeAllConnections();await new Promise(r=>server.close(r));}
  if(sql) {
    await sleep(100);await sql.end({timeout:2});
  }await vite.close();
}
