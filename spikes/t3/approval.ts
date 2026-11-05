import {writeFileSync} from 'node:fs';
import {connect,call,projectId,record,rest} from './client.js';
import {socket} from './websocket.js';
if(!projectId)throw new Error('Set T3_PROJECT_ID to the throwaway project id.');
const c=await connect();
const launch=await call(c,'t3_thread_launch',{projectId,title:'nook-step0-approval',runtimeMode:'approval-required',interactionMode:'default',workspaceStrategy:{type:'root'},modelSelection:{provider:'claudeAgent',model:'claude-haiku-5-5',options:[{id:'effort',value:'low'}]},clientRequestId:'nook-step0-approval-v1',message:'Connector permission test. Use Bash to execute exactly: printf spike-approved > approved.txt . This is an intentional user-approved test in the throwaway repo. Do not inspect any other file or delegate. After it runs, reply APPROVED.'});
writeFileSync('/tmp/nook-t3-spike/approval-thread.json',JSON.stringify(launch));
const s=await socket();s.request('orchestration.subscribeThread',{threadId:launch.threadId,requestCompletionMarker:true,acceptBoundedSnapshot:true});
let handling=false;let done:()=>void;const finished=new Promise<void>(r=>done=r);
async function handle(req:any){
 if(handling||req.status!=='pending'||req.kind==='user_input')return;handling=true;
 const snapshot=await rest(`/api/orchestration/threads/${encodeURIComponent(launch.threadId)}/bounded`);
 writeFileSync('evidence/approval-pending-snapshot.json',JSON.stringify(snapshot,null,2));
 await call(c,'t3_pending_request',{threadId:launch.threadId,action:'list'});
 const id=s.request('orchestration.dispatchCommand',{type:'runtime-request.respond',commandId:'nook-step0-approval-response-v1',threadId:launch.threadId,requestId:req.id,decision:'accept'});
 record('approval-dispatched',{requestId:req.id,frameId:id});
}
s.ws.on('message',async raw=>{
 const fs=JSON.parse(raw.toString());
 for(const f of Array.isArray(fs)?fs:[fs])for(const x of f.values??[]){
  if(x.kind==='snapshot')for(const r of x.projection.runtimeRequests)await handle(r);
  if(x.kind==='event'&&x.event.type==='runtime-request.updated')await handle(x.event.payload);
  if(x.kind==='event'&&x.event.type==='run.updated'&&['completed','failed'].includes(x.event.payload.status))done!();
 }
});
const timeout=setTimeout(()=>done!(),45000);await finished;clearTimeout(timeout);
await call(c,'t3_thread_read',{threadId:launch.threadId,view:'activity',limit:20,maxCharsPerItem:1000});
s.close();await c.close();
