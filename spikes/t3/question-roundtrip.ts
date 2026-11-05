import {readFileSync,writeFileSync} from 'node:fs';
import {connect,call,record,rest} from './client.js';
import {socket} from './websocket.js';
const {threadId}=JSON.parse(readFileSync('/tmp/nook-t3-spike/thread.json','utf8'));
let client=await connect();
const s=await socket();
s.request('orchestration.subscribeThread',{threadId,requestCompletionMarker:true,acceptBoundedSnapshot:true});
let handling=false;let done:()=>void;const finished=new Promise<void>(r=>done=r);
s.ws.on('message',async raw=>{
 const frames=JSON.parse(raw.toString());
 for(const f of Array.isArray(frames)?frames:[frames])for(const x of f.values??[]) {
  if(x.kind==='event'&&x.event.type==='runtime-request.updated'&&x.event.payload.status==='pending'&&!handling){
   handling=true;
   try {
    const requestId=x.event.payload.id;
    // Save the pending state; close both connections, then reconstruct independently.
    const snapshot=await rest(`/api/orchestration/threads/${encodeURIComponent(threadId)}/bounded`);
    writeFileSync('evidence/question-pending-snapshot.json',JSON.stringify(snapshot,null,2));
    const cursor=x.sequence;writeFileSync('/tmp/nook-t3-spike/question-cursor',String(cursor));
    s.close();await client.close();record('disconnect-mid-question',{threadId,cursor});
    client=await connect();
    await call(client,'t3_thread_read',{threadId,view:'activity',afterPosition:7,limit:20,maxCharsPerItem:1000});
    await call(client,'t3_pending_request',{threadId,action:'read',requestId});
    await call(client,'t3_pending_request',{threadId,action:'respond',requestId,answers:{'Choose a test color.':'BLUE'}});
    const r=await call(client,'t3_thread_wait',{threadId,timeoutMs:15000,untilDelegatedWorkSettled:true});
    record('question-roundtrip-complete',r);
    await call(client,'t3_thread_read',{threadId,view:'messages',limit:20,maxCharsPerItem:1000});
   } finally {done!();}
  }
 }
});
await call(client,'t3_thread_send',{threadId,mode:'auto',clientRequestId:'nook-step0-question-roundtrip-v1',message:'Connector test. Do not inspect files or use shell. Call AskUserQuestion now: question exactly "Choose a test color." with options BLUE and GREEN. After the answer, return only the chosen color. Do not delegate.'});
const timeout=setTimeout(()=>{record('question-timeout',{});done!()},45000);
await finished;clearTimeout(timeout);s.close();await client.close();
