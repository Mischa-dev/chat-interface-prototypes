import WebSocket from 'ws';
import { base, rest, record } from './client.js';
export async function socket() {
 const {status,data}=await rest('/api/auth/websocket-ticket/rpc','POST');
 if(status!==200)throw new Error(`Ticket failed ${status}`);
 const url=new URL('/ws',base); url.protocol=url.protocol==='https:'?'wss:':'ws:';
 url.searchParams.set('orchestrationProtocol','2');url.searchParams.set('wsTicket',data.ticket);
 const ws=new WebSocket(url);
 await new Promise<void>((resolve,reject)=>{ws.once('open',resolve);ws.once('error',()=>reject(new Error('Websocket failed (URL suppressed: ticket secret)')));});
 record('ws-open',{path:'/ws?orchestrationProtocol=2&wsTicket=[REDACTED]'});
 let seq=0;
 ws.on('message',raw=>{
  const data=JSON.parse(raw.toString());
  for(const f of Array.isArray(data)?data:[data]) {
   record('ws-receive',f);
   if(f._tag==='Ping')ws.send(JSON.stringify({_tag:'Pong'}));
   if(f._tag==='Chunk')ws.send(JSON.stringify({_tag:'Ack',requestId:f.requestId}));
  }
 });
 ws.on('close',(code)=>record('ws-close',{code}));
 return {
  ws,
  request(tag:string,payload:unknown){const frame={_tag:'Request',id:String(++seq),tag,payload,headers:[]};record('ws-send',frame);ws.send(JSON.stringify(frame));return frame.id;},
  close(){ws.close();},
 };
}
