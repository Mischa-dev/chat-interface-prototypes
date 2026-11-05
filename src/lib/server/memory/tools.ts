import { z } from 'zod';
import { registerTool, assertRunActive, type ToolContext } from '../tools/registry';
import { sql } from '../db';
import { store, searchPastChats, conversation } from './store';
import { rememberRequest } from './policy';
const Write=z.object({text:z.string().min(1).max(1200),kind:z.enum(['fact','preference','decision']).optional(),scope:z.enum(['personal','project','conversation']).optional()}).strict();
const Query=z.object({query:z.string().max(300).default('')}).strict();
const Id=z.object({id:z.string().min(1).max(100)}).strict();
async function source(ctx:ToolContext) {
  const [m]=await sql<{id:string;text:string}[]>`select m.id,m.text from runs r join messages m on m.id=r.input_message_id where r.id=${ctx.runId} and r.workspace_id=${ctx.workspaceId}`;
  if(!m) throw new Error('Source user message not found');
  return m;
}
const object=(properties:Record<string,unknown>,required:string[]=[])=>({type:'object',properties,required,additionalProperties:false});
const str={type:'string'};
const guard = (ctx: ToolContext) => ({ signal: ctx.signal, assertRunActive: (tx: import('../db').Tx) => ctx.assertRunActive ? ctx.assertRunActive(tx) : assertRunActive(ctx, tx) });
registerTool({name:'memory_remember',label:'Remembering',description:'Save a durable user fact, preference or decision with exact source provenance. Never save credentials. Sensitive information requires an explicit user request to remember.',inputSchema:object({text:str,kind:{enum:['fact','preference','decision']},scope:{enum:['personal','project','conversation']}},['text']),async run(input,ctx){
  const b=Write.parse(input),m=await source(ctx);
  const saved=await store.remember(ctx.workspaceId,{...b,explicit:rememberRequest(m.text),sources:[m.id],conversationId:ctx.conversationId},guard(ctx));
  ctx.addPart({type:'memory',action:'saved',memoryIds:[saved.id],summary:`Learned: ${saved.text}`});
  return {content:JSON.stringify(saved),summary:'memory saved'};
}});
registerTool({name:'memory_search',label:'Searching memory',description:'Retrieve current saved memories in this conversation scope.',inputSchema:object({query:str}),async run(input,ctx){
  const b=Query.parse(input),c=await conversation(sql,ctx.workspaceId,ctx.conversationId);
  if(c.settings.memoryExcluded) return {content:'Memory is disabled for this chat'};
  const memories=await store.list(ctx.workspaceId,{conversationId:ctx.conversationId,projectKey:c.settings.projectKey,query:b.query});
  ctx.addPart({type:'memory',action:'used',memoryIds:memories.map(m=>m.id),summary:`Used ${memories.length} memories`});
  return {content:JSON.stringify(memories),summary:`${memories.length} memories`};
}});
registerTool({name:'memory_revise',label:'Updating memory',description:'Correct an existing memory; retires the previous fact.',inputSchema:object({id:str,text:str,kind:{enum:['fact','preference','decision']},scope:{enum:['personal','project','conversation']}},['id','text']),async run(input,ctx){
  const {id,...b}=Write.extend({id:z.string().min(1)}).parse(input),m=await source(ctx);
  const saved=await store.revise(ctx.workspaceId,id,{...b,explicit:rememberRequest(m.text),sources:[m.id],conversationId:ctx.conversationId},guard(ctx));
  ctx.addPart({type:'memory',action:'updated',memoryIds:[saved.id],summary:`Updated: ${saved.text}`});
  return {content:JSON.stringify(saved),summary:'memory corrected'};
}});
registerTool({name:'memory_forget',label:'Forgetting memory',description:'Permanently remove a saved memory and revisions, block re-learning and invalidate memory checkpoints. Does not delete the source chat.',inputSchema:object({id:str},['id']),async run(input,ctx){
  await store.forget(ctx.workspaceId,Id.parse(input).id,guard(ctx));
  ctx.addPart({type:'memory',action:'forgot',memoryIds:[],summary:'Saved memory removed'});
  return {content:'Removed saved memory and its revisions; re-learning is blocked.',summary:'forgotten'};
}});
registerTool({name:'search_past_chats',label:'Searching chats',description:'Full-text search across past chats, excluding forgotten sources, superseded messages and excluded/deleted conversations.',inputSchema:object({query:str},['query']),async run(input,ctx){
  const c=await conversation(sql,ctx.workspaceId,ctx.conversationId);
  if(c.settings.memoryExcluded) return {content:'Past-chat recall is disabled for this chat'};
  const rows=await searchPastChats(ctx.workspaceId,Query.parse(input).query);
  return {content:JSON.stringify(rows),summary:`${rows.length} source messages`};
}});
