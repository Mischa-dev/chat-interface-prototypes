/** Loopback-only deterministic protocol-2 + MCP fixture server. No paid model calls. */
import { createServer } from 'node:http';
import { WebSocketServer } from '../../spikes/t3/node_modules/ws/wrapper.mjs';
const instance=process.env.FAKE_T3_ID_PREFIX??crypto.randomUUID().slice(0,8);
const tasks=new Map(),sockets=new Set(),notifications=[],launches=[];let sequence=0;
const snapshot=t=>({snapshotSequence:t.seq,projection:{thread:{id:t.id},runs:[{id:t.runId,ordinal:1,status:t.status}],runtimeRequests:t.pending,turnItems:t.items}});
function update(t,status,kind){t.status=status;t.seq=++sequence;t.pending=[];t.items=[];
 if(kind){const request={id:`request-${t.id}-${t.runId}-${kind}`,kind:kind==='question'?'user_input':'command',status:'pending',responseCapability:{type:'respond'},command:kind==='approval'?'echo test-only':undefined};t.pending=[request];t.items=[{requestId:request.id,runId:t.runId,...(kind==='question'?{questions:[{id:'color',question:'Choose BLUE or GREEN',options:[{label:'BLUE'},{label:'GREEN'}]}]}:{prompt:'Run echo test-only?'})}];}
 for(const s of sockets) if(s.threadId===t.id) s.send(JSON.stringify({_tag:'Chunk',requestId:s.rpcId,values:[{kind:'event',sequence:t.seq,event:{threadId:t.id,type:'run.updated'}}]}));
}
const server=createServer(async(req,res)=>{
 const u=new URL(req.url,'http://localhost');let body='';for await(const c of req)body+=c;let b={};try{b=JSON.parse(body||'{}');}catch{}
 const json=(v,status=200)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(v));};
 if(u.pathname==='/__test'){if(req.method==='POST'){const t=tasks.get(b.threadId);if(t)update(t,b.status??'running',b.kind);else if(b.ambiguous) globalThis.ambiguous=true;}return json({tasks:[...tasks.values()],launches,notifications,subscriptions:[...sockets].map(s=>({threadId:s.threadId,cursor:s.cursor}))});}
 if(u.pathname==='/notify-test'){notifications.push({body,headers:req.headers});return json({ok:true});}
 if(req.headers.authorization!=='Bearer fake-mcp-secret'&&req.headers.authorization!=='Bearer fake-observe-secret')return json({},401);
 if(u.pathname==='/api/orchestration/shell')return json({projects:[{id:'project-allowed',title:'Fixture project'},{id:'project-denied',title:'Private unrelated project'}]});
 if(u.pathname==='/api/auth/websocket-ticket/rpc')return json({ticket:'fake-ticket'});
 if(u.pathname.endsWith('/bounded')){const t=tasks.get(decodeURIComponent(u.pathname.split('/')[4]));return t?json(snapshot(t)):json({},404);}
 if(u.pathname==='/mcp'){
  if(req.method==='GET')return res.writeHead(405).end();
  if(req.method==='DELETE')return res.writeHead(200).end();
  if(b.id===undefined)return res.writeHead(202).end();
  if(b.method==='initialize')return json({jsonrpc:'2.0',id:b.id,result:{protocolVersion:'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'fake-t3',version:'1'}}});
  const a=b.params?.arguments??{},name=b.params?.name;let result={};const t=tasks.get(a.threadId);
  if(name==='t3_thread_launch'){
    let task=[...tasks.values()].find(t=>t.key===a.clientRequestId);
    if(!task){const id=`fake-${instance}-thread-${tasks.size+1}`;task={id,runId:`run-${id}`,key:a.clientRequestId,status:'running',pending:[],items:[],seq:++sequence,title:a.title};tasks.set(id,task);launches.push(a);}
    if(globalThis.ambiguous){globalThis.ambiguous=false;return req.socket.destroy();}
    result={threadId:task.id,runId:task.runId,projectId:a.projectId,link:`http://127.0.0.1:5211/thread/${task.id}`,status:'running',modelSelection:a.modelSelection};
  }else if(name==='t3_thread_wait')result={threadId:t.id,runId:t.runId,status:t.status,timedOut:!['completed','failed','interrupted'].includes(t.status),resultRun:{runId:t.runId,status:t.status}};
  else if(name==='t3_thread_read')result={thread:{threadId:t.id,status:t.status,latestRunId:t.runId,activeRunId:null},items:[{type:'assistant_message',text:`Finished ${t.title}. Test result: BLUE.`}],recentRuns:[],hasMore:false,nextPosition:null};
  else if(name==='t3_thread_send'){update(t,'running');t.runId=`next-${t.runId}`;result={threadId:t.id,runId:t.runId,messageId:'sent-message',status:'running',delivery:'started'};}
  else if(name==='t3_pending_request'){
   if(a.action==='read')result={requestId:a.requestId,questions:t.items[0]?.questions??[]};
   else {update(t,'completed');result={sequence:t.seq};}
  }
  return json({jsonrpc:'2.0',id:b.id,result:{content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result}});
 }
 json({},404);
});
const ws=new WebSocketServer({server});ws.on('connection',s=>{sockets.add(s);s.on('close',()=>sockets.delete(s));s.on('message',bytes=>{const f=JSON.parse(String(bytes));if(f._tag==='Ping')s.send(JSON.stringify({_tag:'Pong'}));if(f.tag==='orchestration.subscribeThread'){s.threadId=f.payload.threadId;s.rpcId=f.id;s.cursor=f.payload.afterSequence;const t=tasks.get(s.threadId);if(!t){s.close();return;}s.send(JSON.stringify({_tag:'Chunk',requestId:f.id,values:[{kind:'snapshot',...snapshot(t)},{kind:'synchronized'}]}));}if(f.tag==='orchestration.dispatchCommand'){const t=tasks.get(f.payload.threadId);update(t,'completed');s.send(JSON.stringify({_tag:'Exit',requestId:f.id,exit:{_tag:'Success',value:{sequence:t.seq}}}));}});});
server.listen(Number(process.env.FAKE_T3_PORT)||5202,'127.0.0.1',()=>console.log('Fake T3/ntfy ready on loopback'));
