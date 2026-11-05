import {readFileSync,writeFileSync} from 'node:fs';
import {connect,call,rest,record,base,observeToken} from './client.js';
const c=await connect();
const {threadId,projectId}=JSON.parse(readFileSync('/tmp/nook-t3-spike/thread.json','utf8'));
const a=await rest(`/api/orchestration/threads/${encodeURIComponent(threadId)}/bounded`);
await call(c,'t3_thread_read',{threadId,limit:1,runLimit:1,afterPosition:999999,maxCharsPerItem:1});
await call(c,'t3_thread_read',{threadId,limit:1,runLimit:1,afterPosition:999999,maxCharsPerItem:1});
const b=await rest(`/api/orchestration/threads/${encodeURIComponent(threadId)}/bounded`);
record('repeat-read-comparison',{sameSnapshotSequence:a.data.snapshotSequence===b.data.snapshotSequence,before:a.data.snapshotSequence,after:b.data.snapshotSequence,sameRequests:JSON.stringify(a.data.projection.runtimeRequests)===JSON.stringify(b.data.projection.runtimeRequests)});
const r=await fetch(new URL('/api/orchestration/shell',base),{headers:{Authorization:`Bearer ${observeToken}`,'x-t3-orchestration-protocol':'2'}});
const shell:any=await r.json();record('shell-filtered',{status:r.status,keys:Object.keys(shell),note:'Only throwaway project and thread records retained; unrelated records omitted',response:{...shell,projects:shell.projects?.filter((p:any)=>p.id===projectId),threads:shell.threads?.filter((t:any)=>t.projectId===projectId),archivedThreads:shell.archivedThreads?.filter((t:any)=>t.projectId===projectId)}});
// Same launch key after later runs: still identifies initial run, no new thread/turn.
await call(c,'t3_thread_launch',JSON.parse(readFileSync('evidence/launch-request.json','utf8')));
await c.close();
