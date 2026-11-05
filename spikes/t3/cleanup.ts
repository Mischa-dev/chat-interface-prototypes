import {readFileSync} from 'node:fs';
import {connect,call,record} from './client.js';
const threads=['thread','approval-thread','failure-thread'].map(name=>JSON.parse(readFileSync(`/tmp/nook-t3-spike/${name}.json`,'utf8')));
const projectId=threads[0].projectId;
if(!threads.every(t=>t.projectId===projectId))throw new Error('Refusing mixed-project cleanup');
const c=await connect();
try {
 for(const t of threads)await call(c,'t3_thread_organize',{threadId:t.threadId,action:'archive'});
 try{await call(c,'t3_project_delete',{projectId,force:true});}catch(e){record('cleanup-api-refused',{projectId,error:String(e)});}
} finally{await c.close()}
