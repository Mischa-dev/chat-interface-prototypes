import {readFileSync,writeFileSync} from 'node:fs';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {base,token,observeToken,record,rest} from './client.js';
import {socket} from './websocket.js';
const init={jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'nook-spike',version:'0.1'}}};
for(const [path,method,bearer,body,protocol] of [
 ['/api/mcp','POST',observeToken,init,false],
 ['/api/mcp','GET',observeToken,undefined,false],
 ['/api/event','GET',observeToken,undefined,false],
 ['/mcp','POST',observeToken,init,false],
 ['/api/orchestration/shell','GET',observeToken,undefined,false],
 ['/api/orchestration/shell','GET',token,undefined,true],
 ['/.well-known/t3/environment','GET',observeToken,undefined,false],
 ['/.well-known/oauth-protected-resource/mcp','GET',observeToken,undefined,false],
] as const){
 const r=await fetch(new URL(path,base),{method,headers:{Authorization:`Bearer ${bearer}`,Accept:'application/json, text/event-stream','content-type':'application/json',...(protocol?{'x-t3-orchestration-protocol':'2'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(5000)});
 const txt=await r.text();let data:any;try{data=JSON.parse(txt)}catch{data={prefix:txt.slice(0,100),bytes:txt.length}};
 record('endpoint-probe',{request:{path,method,tokenAudience:bearer===token?'mcp':'ordinary',body,protocolHeader:protocol?'2':undefined},response:{status:r.status,contentType:r.headers.get('content-type'),body:data}});
}
const c=new Client({name:'nook-wire-proof',version:'0.1'});
const transport=new StreamableHTTPClientTransport(new URL('/mcp',base),{requestInit:{headers:{Authorization:`Bearer ${token}`}},fetch:async (url,options)=>{
 const r=await fetch(url,options);
 const requestBody=options?.body?JSON.parse(String(options.body)):null;
 const initializeResponse=requestBody?.method==='initialize'?await r.clone().json():undefined;
 record('mcp-wire',{initializeResponse,method:options?.method,requestBody:options?.body?JSON.parse(String(options.body)):null,status:r.status,contentType:r.headers.get('content-type'),sessionHeader:r.headers.get('mcp-session-id')});
 return r;
}});
await c.connect(transport);await c.listTools();await c.close();
const {threadId}=JSON.parse(readFileSync('/tmp/nook-t3-spike/thread.json','utf8'));
const s=await socket();
s.request('orchestration.subscribeThread',{threadId,afterSequence:999999999,requestCompletionMarker:true,acceptBoundedSnapshot:true});
s.ws.send(JSON.stringify({_tag:'Ping'}));record('ws-send',{_tag:'Ping'});
await new Promise(r=>setTimeout(r,700));s.close();
for(const suffix of ['', '/bounded','/transcript','/history?cursor=invalid-test-cursor']){
 const result=await rest(`/api/orchestration/threads/${encodeURIComponent(threadId)}${suffix}`);
 console.log(suffix||'snapshot',result.status,Object.keys(result.data));
}
