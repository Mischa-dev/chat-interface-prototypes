import { type Tx } from '../db';
import { assertRunActive, type ToolContext } from '../tools/registry';
import { questionSettings } from './settings';
export type QuestionAuthority = {threadId:string;requestId:string;policy:{questionPolicy:string;instructions:string}};
export async function fence(ctx:ToolContext,tx:Tx) { await (ctx.assertRunActive ? ctx.assertRunActive(tx) : assertRunActive(ctx,tx)); }
export async function questionAuthority(ctx:ToolContext,threadId:string,requestId:string,tx:Tx) {
 const [w]=await tx<{config:{questionAuthority?:QuestionAuthority}}[]>`select config from t3_wakes where run_id=${ctx.runId} and workspace_id=${ctx.workspaceId} and conversation_id=${ctx.conversationId} and status='running'`;
 const a=w?.config.questionAuthority;
 await tx`select workspace_id from t3_settings where workspace_id=${ctx.workspaceId} for share`;
 const p=await questionSettings(ctx.workspaceId,ctx.conversationId);
 if (!a || a.threadId!==threadId || a.requestId!==requestId || p.questionPolicy==='ask' || a.policy.questionPolicy!==p.questionPolicy || a.policy.instructions!==p.instructions) throw new Error('Question authority changed or is not bound to this wake; ask the owner');
}
