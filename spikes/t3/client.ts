import { appendFileSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
export const base = process.env.T3_URL ?? 'http://127.0.0.1:3773';
export const token = readFileSync(process.env.T3_TOKEN_FILE ?? '/tmp/nook-t3-spike/token','utf8').trim();
export const observeToken = readFileSync(process.env.T3_OBSERVE_TOKEN_FILE ?? '/tmp/nook-t3-spike/observe-token','utf8').trim();
export const projectId = process.env.T3_PROJECT_ID;
mkdirSync('evidence',{recursive:true});
export function record(label: string, data: unknown) {
  const serialized = JSON.stringify({at:new Date().toISOString(),label,data});
  if(serialized.includes(token) || serialized.includes(observeToken)) throw new Error('Refusing to log credential');
  appendFileSync('evidence/trace.jsonl',serialized+'\n');
}
export async function connect() {
  const client = new Client({name:'nook-step0-spike',version:'0.1.0'});
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp',base),{requestInit:{headers:{Authorization:`Bearer ${token}`}}}));
  return client;
}
export async function call(client: Client,name: string,args: Record<string,unknown>) {
  const response = await client.callTool({name,arguments:args});
  record('mcp',{request:{name,arguments:args},response});
  const data = response.structuredContent ?? (response.content as any[]).find(x=>x.type==='text')?.text;
  console.log(name,JSON.stringify(data));
  if(response.isError) throw new Error(JSON.stringify(data));
  return data as any;
}
export async function rest(path: string, method='GET', body?: unknown) {
  const response=await fetch(new URL(path,base),{method,headers:{Authorization:`Bearer ${observeToken}`,'x-t3-orchestration-protocol':'2','content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(10000)});
  const text=await response.text();let data:any;try{data=JSON.parse(text)}catch{data={text:text.slice(0,300)}};
  // Tickets are secrets; never persist them.
  record('http',{request:{path,method,body},status:response.status,contentType:response.headers.get('content-type'),response:path.includes('websocket-ticket')?{...data,ticket:'[REDACTED]'}:data});
  return {status:response.status,data};
}
