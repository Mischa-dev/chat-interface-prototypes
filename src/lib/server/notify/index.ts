import { NtfyNotifier } from './ntfy.js';
import type { Notification, NtfyConfig, Notifier } from './types.js';
export { NtfyNotifier, NotificationError } from './ntfy.js';
export type * from './types.js';
export interface NotificationChannels { ntfy?: NtfyConfig; webPush?: boolean; deliveryKey?: string }
/** Durable callers reuse a key. Each channel is claimed and retried independently,
 * at most three times. A crash during delivery is uncertain and consumes an attempt. */
export async function notify(workspaceId:string, notification:Notification, config?:NtfyConfig|Notifier|NotificationChannels):Promise<void> {
 if(config && 'notify' in config) return config.notify(workspaceId,notification);
 const channels:NotificationChannels=config && 'server' in config ? {ntfy:config} : config ?? {webPush:true};
 const sql=channels.deliveryKey ? (await import('../db')).sql : undefined;
 const sends:{name:string;send:()=>Promise<void>}[]=[];
 if(channels.ntfy) sends.push({name:'ntfy',send:()=>new NtfyNotifier(channels.ntfy!).notify(workspaceId,notification)});
 if(channels.webPush) sends.push({name:'webPush',send:()=>import('./webpush').then(m=>m.notifyWebPush(workspaceId,notification))});
 const results=await Promise.allSettled(sends.map(async ({name,send})=>{
   const key=channels.deliveryKey;
   if(!key || !sql) return send();
   await sql`insert into notification_deliveries(workspace_id,key,channel) values(${workspaceId},${key},${name}) on conflict do nothing`;
   const claimed=await sql`update notification_deliveries set attempts=attempts+1,status='sending',next_attempt_at=now()+interval '30 seconds' where workspace_id=${workspaceId} and key=${key} and channel=${name} and status<>'done' and attempts<3 and next_attempt_at<=now() returning channel`;
   if(!claimed.length) return;
   try {await send();await sql`update notification_deliveries set status='done' where workspace_id=${workspaceId} and key=${key} and channel=${name}`;}
   catch {await sql`update notification_deliveries set status=case when attempts>=3 then 'exhausted' else 'pending' end where workspace_id=${workspaceId} and key=${key} and channel=${name}`;}
 }));
 if(results.some(r=>r.status==='rejected')) throw new Error('Notification delivery failed');
 if(channels.deliveryKey && sql && (await sql`select 1 from notification_deliveries where workspace_id=${workspaceId} and key=${channels.deliveryKey} and status<>'done' and attempts<3`).length) throw new Error('Notification delivery pending');
}
