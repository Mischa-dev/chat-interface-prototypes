import {writeFileSync} from 'node:fs';
import {connect,call,projectId,record,rest} from './client.js';
if(!projectId)throw new Error('Set T3_PROJECT_ID to the throwaway project id.');
const c=await connect();
try {
 const r=await call(c,'t3_thread_launch',{projectId,title:'nook-step0-deliberate-failure',runtimeMode:'approval-required',modelSelection:{provider:'claudeAgent',model:'nook-intentionally-nonexistent-model'},workspaceStrategy:{type:'root'},clientRequestId:'nook-step0-failure-v1',message:'Reply OK. Do not use tools or delegate.'});
 writeFileSync('/tmp/nook-t3-spike/failure-thread.json',JSON.stringify(r));
 await call(c,'t3_thread_wait',{threadId:r.threadId,runId:r.runId,timeoutMs:15000});
 await call(c,'t3_thread_read',{threadId:r.threadId,view:'activity',limit:10,maxCharsPerItem:1500});
 const snapshot=await rest(`/api/orchestration/threads/${encodeURIComponent(r.threadId)}/bounded`);writeFileSync('evidence/failure-snapshot.json',JSON.stringify(snapshot,null,2));
} catch(e){record('deliberate-failure',{message:String(e)});console.log(String(e));} finally{await c.close()}
