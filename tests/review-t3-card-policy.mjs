// Port of /tmp/sol-s34/repo/tests/.review-card-policy.mjs, with authority and restart assertions.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fixture} from './t3-review-fixture.mjs';
const f=await fixture();const {sql,ws,cid,rid,thread,T3Client,tasks,ctx}=f;
try{
 if(!process.env.T3_REVIEW_CASE || process.env.T3_REVIEW_CASE==='policy'){
 const names=await f.registry.availableTools({workspaceId:ws,conversationKind:'chat'});
 assert(!names.includes('t3_answer_question'));assert(names.includes('t3_status'));assert(names.includes('t3_propose_launch'));
 console.log('PASS P1 ordinary runs receive no answer authority');
 const req=f.id('question');await f.bind(req);let sent=0;
 T3Client.prototype.listPendingRequests=async()=>[{requestId:req,kind:'question'}];T3Client.prototype.readQuestion=async()=>({questions:[{id:'color',question:'Color?'}]});T3Client.prototype.respondQuestion=async()=>{sent++;return {sequence:1};};
 await sql`update t3_settings set data=data || '{"instructions":"CHANGED: owner only"}'::jsonb where workspace_id=${ws}`;
 await assert.rejects(tasks.respond(ws,cid,thread,req,{answers:{color:'BLUE'}},false,ctx));assert.equal(sent,0);
 await f.settings.saveSettings(f.p,f.policy);
 await tasks.respond(ws,cid,thread,req,{answers:{color:'BLUE'}},false,ctx);assert.equal(sent,1);
 console.log('PASS P1 request-bound wake answers once; changed standing instructions block dispatch');
 const runs=await f.load('runs');
 const wakeKey=f.id('bound');await runs.wake(ws,cid,'Policy: instructions. Standing instructions: '+f.policy.instructions,{key:wakeKey,questionAuthority:{threadId:thread,requestId:req,policy:f.policy}});
 const [w]=await sql`select * from t3_wakes where id=${wakeKey}`;assert(w.notice.includes('OWNER_RULE_739'));assert(w.config.tools.includes('t3_answer_question'));assert.deepEqual(w.config.questionAuthority.policy,f.policy);
 const other=f.id('other');await runs.wake(ws,cid,'Completed batch',{key:other});assert(!(await sql`select config from t3_wakes where id=${other}`)[0].config.tools.includes('t3_answer_question'));
 }
 if(!process.env.T3_REVIEW_CASE || process.env.T3_REVIEW_CASE==='model'){
 const launch=await tasks.propose(ctx,'launch',{project:'allowed',threads:[{title:'Explicit defaults',brief:'Fake'},{title:'Custom',brief:'Fake',model:{provider:'custom',model:'custom-model'}}]});
 const pid=launch.content.match(/Proposal (\S+)/)[1],view=await tasks.proposalView(ws,pid);
 assert.deepEqual(view.arguments.threads[0].model,{provider:'claudeAgent',model:'claude-haiku-5-5',options:[{id:'effort',value:'low'}]});
 assert.deepEqual(view.arguments.threads[1].model.options,[{id:'effort',value:'low'}]);
 const ui=readFileSync('src/lib/ui/t3/LaunchPart.svelte','utf8');assert(ui.includes('JSON.stringify(t.model'));assert(ui.includes('view.actions'));assert(ui.includes('Complete permission details'));
 T3Client.prototype.launch=async input=>({threadId:f.id('launched'),runId:'run-launch',projectId:'allowed'});
 await tasks.approveProposal(ws,pid,view.arguments);
 const launched=await sql`select arguments from t3_tasks where proposal_id=${pid} order by arguments->>'title'`;
 assert.deepEqual(launched.map(t=>t.arguments.modelSelection).sort((a,b)=>a.provider.localeCompare(b.provider)),view.arguments.threads.map(t=>t.model).sort((a,b)=>a.provider.localeCompare(b.provider)));
 await (await f.load('t3service/watch')).stopCodingService();
 console.log('PASS P2 card shows resolved provider/model/effort and dispatch uses identical selection');
 }
 if(!process.env.T3_REVIEW_CASE || process.env.T3_REVIEW_CASE==='message'){
 const make=async()=>{const id=f.id('message');await sql`insert into t3_proposals(id,workspace_id,conversation_id,message_id,kind,arguments) values(${id},${ws},${cid},${f.mid},'message',${sql.json({threadId:thread,message:'Follow-up'})})`;return id;};
 const msg=await make();T3Client.prototype.send=async()=>{const [p]=await sql`select status from t3_proposals where id=${msg}`;const a=await sql`select * from t3_actions where request_id=${msg}`;assert.equal(p.status,'approved');assert.equal(a.length,1);throw Error('Disconnected after dispatch');};
 await tasks.approveProposal(ws,msg,null);const v=await tasks.proposalView(ws,msg);assert.equal(v.status,'review');assert.equal(v.actions[0].status,'review');assert.equal(v.actions[0].arguments.message,'Follow-up');
 const interrupted=await make();await sql`update t3_proposals set status='approved' where id=${interrupted}`;
 const watch=await f.load('t3service/watch');await watch.startCodingService();await watch.stopCodingService();
 assert.equal((await tasks.proposalView(ws,interrupted)).status,'review');
 console.log('PASS P2 message intent is atomic with approval; ambiguous and legacy interrupted proposals show review');
}
}finally{await (await f.load('t3service/watch')).stopCodingService();await f.close();}
