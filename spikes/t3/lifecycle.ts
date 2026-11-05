import { readFileSync, writeFileSync } from 'node:fs';
import { connect, call, projectId, rest, record } from './client.js';
const stage=process.argv[2]??'launch';
const client=await connect();
try {
 if(stage==='launch') {
 if(!projectId)throw new Error('Set T3_PROJECT_ID to the throwaway project id.');
 const args={projectId,title:'nook-step0-question',runtimeMode:'approval-required',interactionMode:'plan',workspaceStrategy:{type:'root'},modelSelection:{provider:'claudeAgent',model:'claude-haiku-5-5',options:[{id:'effort',value:'low'}]},clientRequestId:'nook-step0-question-v1',message:'Connector test only. Do not inspect files or use shell. Use AskUserQuestion to ask exactly one question: Which word should I echo? Offer ALPHA and BETA. Wait for the answer, then reply with only the chosen word. Do not delegate.'};
 writeFileSync('evidence/launch-request.json',JSON.stringify(args,null,2));
 const r=await call(client,'t3_thread_launch',args);
 writeFileSync('/tmp/nook-t3-spike/thread.json',JSON.stringify(r));
 await call(client,'t3_thread_read',{threadId:r.threadId,limit:5,maxCharsPerItem:1000});
 await call(client,'t3_thread_wait',{threadId:r.threadId,runId:r.runId,timeoutMs:1});
 } else {
 const r=JSON.parse(readFileSync('/tmp/nook-t3-spike/thread.json','utf8'));
 const threadId=r.threadId;
 if(stage==='read') {
 await call(client,'t3_thread_read',{threadId,view:'activity',limit:20,maxCharsPerItem:2000});
 await call(client,'t3_pending_request',{threadId,action:'list'});
 const snapshot=await rest(`/api/orchestration/threads/${threadId}/bounded`);writeFileSync('evidence/snapshot-latest.json',JSON.stringify(snapshot,null,2));
 } else if(stage==='auto-answer') {
 const list=await call(client,'t3_pending_request',{threadId,action:'list'});
 const requestId=list.requestIds[0];
 if(!requestId)throw new Error("No pending question; it may already have been answered.");
 await call(client,'t3_pending_request',{threadId,action:'read',requestId});
 await call(client,'t3_pending_request',{threadId,action:'respond',requestId,answers:{'Which word should I echo?':'ALPHA'}});
 } else if(stage==='retry') await call(client,'t3_thread_launch',JSON.parse(readFileSync('evidence/launch-request.json','utf8')));
 else if(stage==='pending') await call(client,'t3_pending_request',{threadId,action:'read',requestId:process.argv[3]});
 else if(stage==='answer') await call(client,'t3_pending_request',{threadId,action:'respond',requestId:process.argv[3],answers:JSON.parse(process.argv[4])});
 else if(stage==='send') await call(client,'t3_thread_send',{threadId,mode:'auto',clientRequestId:process.argv[3],message:process.argv[4]});
 else if(stage==='interrupt') await call(client,'t3_thread_interrupt',{threadId,clientRequestId:process.argv[3],reason:'Spike cancellation test'});
 else if(stage==='wait') await call(client,'t3_thread_wait',{threadId,timeoutMs:1000,untilDelegatedWorkSettled:true});
 }
} finally { await client.close(); }
