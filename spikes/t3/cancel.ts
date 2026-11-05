import {readFileSync,writeFileSync} from 'node:fs';
import {connect,call,rest} from './client.js';
const c=await connect();const {threadId}=JSON.parse(readFileSync('/tmp/nook-t3-spike/thread.json','utf8'));
try {
 const sent=await call(c,'t3_thread_send',{threadId,mode:'auto',clientRequestId:'nook-step0-interrupt-turn-v1',message:'Connector stop test. AskUserQuestion with question STOP_TEST and options ONE and TWO, then wait for an answer. Do not use any other tool or delegate.'});
 await call(c,'t3_thread_interrupt',{threadId,runId:sent.runId,clientRequestId:'nook-step0-interrupt-v1',reason:'Deliberate spike interruption'});
 await call(c,'t3_thread_wait',{threadId,runId:sent.runId,timeoutMs:10000});
 const snapshot=await rest(`/api/orchestration/threads/${encodeURIComponent(threadId)}/bounded`);writeFileSync('evidence/interrupted-snapshot.json',JSON.stringify(snapshot,null,2));
 await call(c,'t3_thread_interrupt',{threadId,runId:sent.runId,clientRequestId:'nook-step0-interrupt-v2',reason:'Check terminal interruption'});
} finally {await c.close()}
