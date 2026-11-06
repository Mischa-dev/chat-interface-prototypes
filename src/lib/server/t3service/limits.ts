import { sql, type Tx } from '../db';
import { publish } from '../bus';
import { wake, type WakeOptions } from '../runs';
// A batch gets 8 automatic answers / 16 model wakes and two hours. Across a
// workspace, at most 60 automatic operations per hour. Owner resumption is explicit.
export async function claimBudget(tx:Tx,ws:string,proposal:string,key:string,kind:'answers'|'wakes') {
 const [p]=await tx<{automation:Record<string,number>;paused:boolean;expired:boolean;deadline:Date;conversation_id:string}[]>`select automation,paused,deadline,conversation_id,deadline<=now() as expired from t3_proposals where id=${proposal} and workspace_id=${ws} for update`;
 if (!p) return false;
 if ((await tx`select 1 from t3_budget_claims where key=${key}`).length) return true;
 await tx`insert into t3_workspace_budget(workspace_id) values(${ws}) on conflict do nothing`;
 const [b]=await tx<{spent:number}[]>`update t3_workspace_budget set spent=case when window_start<=now()-interval '1 hour' then 0 else spent end,window_start=case when window_start<=now()-interval '1 hour' then now() else window_start end where workspace_id=${ws} returning spent`;
 if(p.paused || p.expired || p.automation[kind]>=p.automation[kind==='answers'?'maxAnswers':'maxWakes'] || b.spent>=60) {
   await tx`update t3_proposals set paused=true where id=${proposal}`;
   await tx`insert into t3_notices(id,workspace_id,conversation_id,kind) values(${'budget:'+proposal+':'+p.deadline.toISOString()},${ws},${p.conversation_id},'failure') on conflict do nothing`;
   return false;
 }
 await tx`update t3_workspace_budget set spent=spent+1 where workspace_id=${ws}`;
 await tx`update t3_proposals set automation=jsonb_set(automation,${[kind]},to_jsonb(${p.automation[kind]+1}::int)) where id=${proposal}`;
 await tx`insert into t3_budget_claims(key,proposal_id,kind) values(${key},${proposal},${kind})`;
 return true;
}
export async function budgetWake(ws:string,conv:string,proposal:string,notice:string,opts:WakeOptions) {
 const ok=await sql.begin(tx=>claimBudget(tx,ws,proposal,'wake:'+opts.key,'wakes'));
 if(!ok) {publish(ws,{type:'t3.changed',conversationId:conv,proposalId:proposal});return;}
 await wake(ws,conv,notice,{...opts,proposalId:proposal});
}
export async function resumeAutomation(ws:string,id:string) {
 await sql`update t3_proposals set paused=false,deadline=now()+interval '2 hours',automation=jsonb_set(jsonb_set(automation,'{answers}','0'),'{wakes}','0') where workspace_id=${ws} and id=${id}`;
 // Do not replay old requests. Fresh events may automate; existing requests remain on the card.
}
