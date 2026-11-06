import { error, json, type RequestHandler } from '@sveltejs/kit';
import { settings, saveSettings, projects, notifyOwner, withClient } from '$lib/server/t3service/settings';
import { approveProposal, proposalView, respond } from '$lib/server/t3service/tasks';
import { refreshWatches } from '$lib/server/t3service/watch';
import { z } from 'zod';
import { resumeAutomation } from '$lib/server/t3service/limits';
const handler:RequestHandler=async ({locals,params,request})=>{
 const p=locals.p!, parts=(params.path ?? '').split('/'), path=parts[0];
 if(!p || p.role!=='owner') error(403,'Owner only');
 try {
 if(request.method==='GET') {
   if(path==='settings') {const s=await settings(p.workspaceId);return json({data:s.data,hints:s.hints});}
   if(path==='projects') {if(p.role!=='owner') error(403,'Owner only');return json(await projects(p.workspaceId));}
   if(path==='proposals' && parts[1]) return json(await proposalView(p.workspaceId,parts[1]));
 } else {
   if(p.role!=='owner') error(403,'Owner only');
   const body=await request.json();
   if(path==='settings') {const r=await saveSettings(p,body);await refreshWatches(p.workspaceId);return json(r);}
   if(path==='test') {await projects(p.workspaceId,true);await withClient(p.workspaceId,async c=>{const {connectMcp,rest}=await import('$lib/server/t3/transport');await rest(c.config,{},'/api/auth/websocket-ticket/rpc','POST');const session=await connectMcp(c.config);await session.close();});return json({ok:true});}
   if(path==='notify-test') {const s=await settings(p.workspaceId);if(!s.data.ntfyTopic) error(409,'Configure an ntfy topic');await notifyOwner(p.workspaceId,'','test');return json({ok:true});}
   if(path==='proposals' && parts[1]) {if(body.action==='resume') {await resumeAutomation(p.workspaceId,parts[1]);return json(await proposalView(p.workspaceId,parts[1]));}if(!['approve','cancel'].includes(body.action)) error(400,'Choose approve or cancel');await approveProposal(p.workspaceId,parts[1],body.arguments,body.action==='cancel');return json(await proposalView(p.workspaceId,parts[1]));}
   if(path==='respond') {const a=z.object({threadId:z.string(),requestId:z.string(),answers:z.record(z.string(),z.unknown()).optional(),requestBinding:z.string().optional(),decision:z.enum(['accept','decline']).optional()}).parse(body);return json(await respond(p.workspaceId,undefined,a.threadId,a.requestId,a,true));}
 }
 error(404,'Unknown coding endpoint');
 } catch(e) {
   if(e instanceof z.ZodError) error(400,'Invalid coding arguments');
   if(e && typeof e==='object' && 'status' in e && typeof e.status==='number' && e.status < 500) throw e;
   error(502,'Coding operation failed. Check configuration or review the operation in T3.');
 }
};
export const GET=handler;export const POST=handler;
