import { createHash } from 'node:crypto';
import { error } from '@sveltejs/kit';
import { z } from 'zod';
import { sql, type Tx } from '../db';
import { fence, questionAuthority } from './authority';
import { claimBudget } from './limits';
import { newId } from '../crypto';
import { publish } from '../bus';
import type { ToolContext } from '../tools/registry';
import { T3Client, type LaunchInput, type PendingRequest, type ThreadState } from '../t3';
import { settings, withClient, questionSettings } from './settings';

export const launchSchema = z.object({ project:z.string().min(1).max(150), threads:z.array(z.object({title:z.string().trim().min(1).max(160),brief:z.string().trim().min(1).max(20000),model:z.object({provider:z.string().max(80),model:z.string().max(120),options:z.array(z.object({id:z.string().max(80),value:z.union([z.string().max(120),z.boolean()])})).max(12).optional()}).optional()})).min(1).max(6) });
export const defaultModel = {provider:'claudeAgent',model:'claude-haiku-5-5',options:[{id:'effort',value:'low'}]};
export function resolveLaunch(input:unknown) { const a=launchSchema.parse(input);return {...a,threads:a.threads.map(t=>({...t,model:t.model ? {...t.model,options:[...(t.model.options ?? []),...((t.model.options ?? []).some(o=>o.id==='effort')?[]:[{id:'effort',value:'low'}])]} : structuredClone(defaultModel)}))}; }
export type LaunchArgs = z.infer<typeof launchSchema>;
export interface Task { id:string; workspace_id:string; conversation_id:string; proposal_id:string; project_id:string; thread_id:string|null; run_id:string|null; link:string|null; client_request_id:string; credential_id:string; base_url:string; arguments:LaunchInput; status:string; pending_requests:PendingRequest[]; last_cursor:number|null; state:ThreadState|null; seen_keys:string[]; wake_state:Record<string,unknown> }
export interface Proposal {id:string;workspace_id:string;conversation_id:string;message_id:string;kind:'launch'|'message';arguments:LaunchArgs|{threadId:string;message:string};status:string}
export async function requireProject(ws:string,id:string) { if (!(await settings(ws)).data.projects.includes(id)) error(403,'Project is not on the workspace allowlist'); }
export async function owned(ws:string,threadId:string,convId?:string) {
 const [t] = await sql<Task[]>`select * from t3_tasks where workspace_id=${ws} and thread_id=${threadId} ${convId ? sql`and conversation_id=${convId}` : sql``}`;
 if (!t) error(404,'Thread was not launched by this workspace');
 const s = await settings(ws);
 await requireProject(ws,t.project_id);
 if (s.data.baseUrl !== t.base_url) error(409,'T3 environment changed; reconcile this task manually');
 return t;
}
export async function propose(ctx:ToolContext,kind:'launch'|'message',input:unknown) {
 const args = kind === 'launch' ? resolveLaunch(input) : z.object({threadId:z.string(),message:z.string().trim().min(1).max(20000)}).parse(input);
 if ('project' in args) await requireProject(ctx.workspaceId,args.project); else await owned(ctx.workspaceId,args.threadId,ctx.conversationId);
 const id = newId('t3p');
 await sql.begin(async tx=>{
 await fence(ctx,tx);
 await tx`insert into t3_proposals (id,workspace_id,conversation_id,message_id,kind,arguments)
 values (${id},${ctx.workspaceId},${ctx.conversationId},${ctx.messageId},${kind},${tx.json(args as never)})`;
 });
 ctx.addPart({type:'t3_launch',proposalId:id});
 return {content:`Proposal ${id} is awaiting the owner's approval. Stop and wait for the user; nothing has been launched or sent.`,summary:'Awaiting approval'};
}
export const taskChanged = (ws:string,conv:string,id?:string) => publish(ws,{type:'t3.changed',conversationId:conv,proposalId:id});
export async function proposalView(ws:string,id:string) {
 const [p] = await sql<Proposal[]>`select * from t3_proposals where workspace_id=${ws} and id=${id}`;
 if (!p) error(404,'Proposal not found');
 const tasks = await sql<Task[]>`select * from t3_tasks where workspace_id=${ws} and proposal_id=${id} order by created_at,id`;
 const actions = await sql`select task_id,request_id,kind,arguments,status from t3_actions where workspace_id=${ws} and (request_id=${id} or task_id in (select id from t3_tasks where proposal_id=${id})) order by created_at`;
 if(p.kind==='launch') p.arguments=resolveLaunch(p.arguments);
 return { ...p, actions, tasks:tasks.map(t=>({id:t.id,threadId:t.thread_id,runId:t.run_id,link:safeLink(t.link),status:t.status,title:t.arguments.title,pending:t.pending_requests.map(safePending),connector:t.state?.connector,lastSyncAt:t.state?.lastSyncAt,actions:actions.filter(a=>a.task_id === t.id)})) };
}
function safeLink(link:string|null) { if (!link) return null; try {const u=new URL(link);return ['https:','http:','t3:','t3code:'].includes(u.protocol) && !u.username && !u.password && !u.search ? link : null;} catch {return null;} }
function canonical(value:unknown):unknown {return Array.isArray(value)?value.map(canonical):value && typeof value==='object'?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,canonical(v)])):value;}
export function safePending(p:PendingRequest) {
 // The entire bound prompt and raw details must be displayable, or T3 owns review.
 const details=JSON.stringify(canonical({prompt:p.prompt,raw:p.raw}),null,2);
 const inApp=p.kind!=='approval' || (!!p.prompt && details.length<=30000);
 return {binding:createHash('sha256').update(JSON.stringify(canonical({requestId:p.requestId,kind:p.kind,prompt:p.prompt,raw:p.raw}))).digest('hex'),requestId:p.requestId,kind:p.kind,questions:p.questions,prompt:p.kind==='approval'?undefined:p.prompt,responseCapability:p.responseCapability,inApp,command:p.kind==='approval' && inApp?details:undefined};
}
export async function approveProposal(ws:string,id:string,input:unknown,cancel=false) {
 const s = await settings(ws);
 const result = await sql.begin(async tx=>{
   const [p] = await tx<Proposal[]>`select * from t3_proposals where id=${id} and workspace_id=${ws} for update`;
   if (!p) error(404,'Proposal not found');
   if (p.status !== 'proposed') return {p,tasks:[] as Task[],fresh:false};
   const [visible] = await tx`select 1 from messages m join conversations c on c.id=m.conversation_id where m.id=${p.message_id} and m.superseded_at is null and c.deleted_at is null`;
   if (!visible) error(409,'This proposal is no longer active');
   if (cancel) {await tx`update t3_proposals set status='cancelled' where id=${id}`;return {p,tasks:[] as Task[],fresh:false};}
   const args = p.kind === 'launch' ? resolveLaunch(input ?? p.arguments) : p.arguments as {threadId:string;message:string};
   const tasks:Task[]=[];
   if ('project' in args) {
     await requireProject(ws,args.project);
     for (const thread of args.threads) {
       const launch:LaunchInput = {projectId:args.project,title:thread.title,message:thread.brief,clientRequestId:newId('t3launch'),runtimeMode:'approval-required',workspaceStrategy:{type:'root'},modelSelection:thread.model!};
       const [task] = await tx<Task[]>`insert into t3_tasks (id,workspace_id,conversation_id,proposal_id,project_id,client_request_id,credential_id,base_url,arguments)
       values (${newId('t3t')},${ws},${p.conversation_id},${id},${args.project},${launch.clientRequestId},${s.credentialId},${s.data.baseUrl},${tx.json(launch as never)}) returning *`;
       tasks.push(task);
     }
   }
   let messageAction:string|null=null;
   if (!('project' in args)) { const t=await owned(ws,args.threadId,p.conversation_id);messageAction=await claimAction(t,id,'message',args,tx); }
   await tx`update t3_proposals set status='approved',deadline=now()+interval '2 hours',arguments=${tx.json(args as never)} where id=${id}`;
   return {p:{...p,arguments:args},tasks,fresh:true,messageAction};
 });
 taskChanged(ws,result.p.conversation_id,id);
 if (!result.fresh || cancel || !result.tasks.length && result.p.kind === 'launch') return;
 if (result.p.kind === 'message') {
   const args = result.p.arguments as {threadId:string;message:string};
   const a = result.messageAction;
   if (!a) return;
   try {
     const t = await owned(ws,args.threadId,result.p.conversation_id);
     const r=await withClient(ws,c=>c.send({threadId:args.threadId,message:args.message,clientRequestId:a,mode:'auto'}));
     await sql`update t3_tasks set run_id=${r.runId},status='running',seen_keys='[]',wake_state='{}' where id=${t.id}`;
     await finishAction(a,'done');
     await import('./watch').then(m=>m.refreshWatches(ws,true));
   } catch {await finishAction(a,'review');await sql`update t3_proposals set status='review' where id=${id}`;taskChanged(ws,result.p.conversation_id,id);}
 } else {
   for (const t of result.tasks) {
     try {
       // Dispatch exactly once. A crash or ambiguous response leaves a reviewable intent.
       const current=await settings(ws,true);
       if(current.credentialId!==t.credential_id || current.data.baseUrl!==t.base_url || !current.data.projects.includes(t.project_id)) throw new Error('Approved environment or credentials changed');
       const client=new T3Client({baseUrl:t.base_url,mcpToken:current.secrets.mcpToken!,observeToken:current.secrets.observeToken!});
       const r=await client.launch(t.arguments).finally(()=>client.close());
       if (!r.threadId || r.projectId !== t.project_id || !r.runId) throw new Error('Unexpected launch result');
       await sql`update t3_tasks set thread_id=${r.threadId},run_id=${r.runId},link=${r.link ?? null},status='running',updated_at=now() where id=${t.id}`;
     } catch {await sql`update t3_tasks set status='review',updated_at=now() where id=${t.id}`;await sql`update t3_proposals set status='review' where id=${id}`;}
     taskChanged(ws,t.conversation_id,id);
   }
   await import('./watch').then(m=>m.refreshWatches(ws));
 }
}
async function claimAction(t:Task,req:string,kind:string,args:unknown,tx:Tx|typeof sql=sql) {
 const id=newId('t3cmd');
 const rows=await tx`insert into t3_actions(id,workspace_id,task_id,request_id,kind,arguments) values (${id},${t.workspace_id},${t.id},${req},${kind},${tx.json(args as never)}) on conflict do nothing returning id`;
 return rows.length ? id : null;
}
const finishAction=(id:string,status:string)=>sql`update t3_actions set status=${status} where id=${id}`;
export async function respond(ws:string,convId:string|undefined,threadId:string,requestId:string,body:{answers?:Record<string,unknown>;decision?:'accept'|'decline';requestBinding?:string},human=false,ctx?:ToolContext) {
 const t=await owned(ws,threadId,convId), credentialId=(await settings(ws)).credentialId;
 if(!human && !ctx) error(403,'A request-bound question wake is required');
 if (body.decision && body.answers) error(400,'Choose a question answer or a permission decision');
 if (body.decision && !human) error(403,'Only the owner can approve T3 permissions');
 if (!human && (await questionSettings(ws,t.conversation_id)).questionPolicy === 'ask') error(403,'The owner answers questions in this workspace');
 return withClient(ws,async c=>{
   const pending=(await c.listPendingRequests(threadId,ctx?.signal)).find(p=>p.requestId === requestId);
   if (!pending || (pending.responseCapability?.type === 'not_resumable')) error(409,'Request is no longer answerable');
   if (body.decision ? pending.kind !== 'approval' : pending.kind !== 'question') error(400,'Wrong request kind');
   if (body.decision && body.requestBinding !== safePending(pending).binding) error(409,'Permission details changed; refresh and review the request again');
   if (body.decision && !safePending(pending).inApp) error(409,'Permission details are unavailable; review this request in T3');
   if (body.answers) {
     const q=await c.readQuestion(threadId,requestId,ctx?.signal);
     if (!q.questions.length || Object.keys(body.answers).some(k=>!q.questions.some(q=>q.id===k)) || q.questions.some(q=>!(q.id in body.answers!))) error(400,'Answer each exact question ID');
     if (JSON.stringify(body.answers).length>16000) error(400,'Answer too long');
   } else if (!body.decision) error(400,'Answers required');
   let id:string|null=null;
   let budgetExceeded=false;
   // The stop fence covers authority, claim and dispatch, including async MCP
   // connection setup. Stop cannot commit ahead of a dispatch already in flight.
   await sql.begin(async tx=>{
     if(ctx) await fence(ctx,tx);
     const [environment]=await tx<{data:{baseUrl:string;projects:string[]};credential_id:string}[]>`select data,credential_id from t3_settings where workspace_id=${ws} for share`;
     if(environment?.credential_id!==credentialId || environment.data.baseUrl!==t.base_url || !environment.data.projects.includes(t.project_id)) error(409,'T3 authority changed; refresh the card');
     if(ctx) {await questionAuthority(ctx,threadId,requestId,tx);
       if(!await sql.begin(budgetTx=>claimBudget(budgetTx,ws,t.proposal_id,`answer:${t.id}:${requestId}`,'answers'))) {budgetExceeded=true;return;}}
     // These separate commits are durable before networking, while the outer
     // transaction continues holding the conversation fence.
     id=await claimAction(t,requestId,pending.kind,body);
     if(!id) error(409,'Response already dispatched; review its outcome');
     ctx?.signal.throwIfAborted();
     try {
       if(body.decision) await c.respondApproval({threadId,requestId,commandId:id,decision:body.decision});
       else await c.respondQuestion({threadId,requestId,answers:body.answers!},ctx?.signal);
       await finishAction(id,'done');
     } catch {await finishAction(id,'review');}
   });
   if(budgetExceeded) {taskChanged(ws,t.conversation_id,t.proposal_id);error(409,'Automation limit reached; owner must resume from the card');}
   const [action]=await sql`select status from t3_actions where id=${id!}`;
   if(action?.status==='review') error(502,'Response outcome uncertain; review in T3 before retrying');
   await sql`update t3_tasks set pending_requests=${sql.json((await c.listPendingRequests(threadId,ctx?.signal)) as never)} where id=${t.id}`;
   taskChanged(ws,t.conversation_id,t.proposal_id);
   return {ok:true};
 });
}
