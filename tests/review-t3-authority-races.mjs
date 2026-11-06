// Port of /tmp/sol-s34/repo/tests/.review-authority-races.mjs, inverted into regressions.
import assert from 'node:assert/strict';
import {fixture} from './t3-review-fixture.mjs';
const f=await fixture();const {sql,ws,cid,rid,tid,thread,ctx,T3Client,tasks}=f;
const originalRespond=T3Client.prototype.respondQuestion;
try{
 if(!process.env.T3_REVIEW_CASE || process.env.T3_REVIEW_CASE==='stop'){
 const req=f.id('question');await f.bind(req);
 let release,entered;const blocked=new Promise(r=>entered=r);let sent=0;
 T3Client.prototype.listPendingRequests=async()=>{if(sent)return [];entered();await new Promise(r=>release=r);return [{requestId:req,kind:'question'}];};
 T3Client.prototype.readQuestion=async()=>({questions:[{id:'color',question:'Color?'}]});
 T3Client.prototype.respondQuestion=async()=>{sent++;return {sequence:1};};
 const response=tasks.respond(ws,cid,thread,req,{answers:{color:'BLUE'}},false,ctx);
 await blocked;const runs=await f.load('runs');await runs.stop(f.p,cid,rid);
 assert.equal((await sql`select status from runs where id=${rid}`)[0].status,'cancelled');
 release();await assert.rejects(response);assert.equal(sent,0);assert.equal((await sql`select 1 from t3_actions where task_id=${tid}`).length,0);
 console.log('PASS P1 stopped run cannot dispatch answer after pending-request fetch resumes');
 await assert.rejects(tasks.propose(ctx,'launch',{project:'allowed',threads:[{title:'Stopped',brief:'No'}]}));
 assert.equal((await sql`select 1 from t3_proposals where conversation_id=${cid}`).length,1);
 const triage=f.id('triage');await sql`insert into t3_wakes(id,workspace_id,conversation_id,notice,config,status,run_id) values(${triage},${ws},${cid},'Triage','{"wakeMode":"triage"}','running',${rid})`;
 const result=await f.registry.runTool('resolve_wait',{action:'respond',note:'Too late'},ctx);
 assert(result.isError);assert.equal((await sql`select decision from t3_wakes where id=${triage}`)[0].decision,null);
 console.log('PASS P1 stopped proposal creation and triage decision cannot persist');
 }
 if(!process.env.T3_REVIEW_CASE || process.env.T3_REVIEW_CASE==='permission'){
 const suffix='DANGEROUS_UNDISPLAYED_SUFFIX';
 for(const length of [10020,40000]){
  const approval={requestId:f.id('approval'),kind:'approval',prompt:'echo safe'+' '.repeat(length)+'; '+suffix,raw:{command:'echo full raw',secretDetail:'also displayed'}};
  const view=tasks.safePending(approval);let approved=0;
  T3Client.prototype.listPendingRequests=async()=>[approval];T3Client.prototype.respondApproval=async()=>{approved++;return {sequence:2};};
  if(view.inApp){assert(view.command.includes(suffix));assert(view.command.includes('also displayed'));await tasks.respond(ws,undefined,thread,approval.requestId,{decision:'accept',requestBinding:view.binding},true);assert.equal(approved,1);}
  else {assert.equal(view.command,undefined);await assert.rejects(tasks.respond(ws,undefined,thread,approval.requestId,{decision:'accept',requestBinding:view.binding},true));assert.equal(approved,0);}
 }
 console.log('PASS P1 long permission suffix is fully displayed or in-app approval is refused');
}
T3Client.prototype.respondQuestion=originalRespond;
// Connector cancellation also applies while an MCP session is still opening.
 const abort=new AbortController();let releaseSession,ready;let calls=0;
 const opening=new Promise(r=>ready=r);
 const client=new T3Client({baseUrl:'http://127.0.0.1:5499',mcpToken:'fake',observeToken:'fake'},{connectMcp:async()=>{ready();await new Promise(r=>releaseSession=r);return {async callTool(){calls++;return {structuredContent:{sequence:1}};},async close(){}};}});
 const cancelled=client.respondQuestion({threadId:thread,requestId:'cancel-opening',answers:{color:'BLUE'}},abort.signal);
 await opening;abort.abort();releaseSession();await assert.rejects(cancelled);assert.equal(calls,0);await client.close();
 console.log('PASS connector cancellation prevents mutation after delayed MCP connection setup');
}finally{await f.close();}
