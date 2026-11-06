import { z } from 'zod';
import { error } from '@sveltejs/kit';
import { sql } from '../db';
import { encryptSecret, decryptSecret, secretHint, newId } from '../crypto';
import type { Principal } from '../auth';
import { T3Client } from '../t3';
import type { T3Config } from '../t3';
import { notify } from '../notify';

export interface CodingSettings {
 assistantPolicies?: Record<string,{questionPolicy:'ask'|'instructions'|'always';instructions:string}>;
 baseUrl: string; projects: string[]; questionPolicy: 'ask'|'instructions'|'always'; instructions: string;
 ntfyServer: string; ntfyTopic: string; chatUrl: string;
}
type Secrets = { mcpToken?: string; observeToken?: string; ntfyToken?: string };
type Row = { data: CodingSettings; secret_enc: Buffer | null; key_version: number; hints: Record<string,string>; credential_id: string };
const defaults: CodingSettings = { baseUrl: '', projects: [], questionPolicy: 'instructions', instructions: '', ntfyServer: 'https://ntfy.sh', ntfyTopic: '', chatUrl: 'https://chat.mischanelson.dev' };
const aad = (ws: string) => `${ws}:t3`;
export async function settings(workspaceId: string, secrets = false) {
 const [r] = await sql<Row[]>`select * from t3_settings where workspace_id = ${workspaceId}`;
 return { data: { ...defaults, ...r?.data }, hints: r?.hints ?? {}, credentialId: r?.credential_id ?? '',
   secrets: secrets && r?.secret_enc ? JSON.parse(decryptSecret(Buffer.from(r.secret_enc), aad(workspaceId), r.key_version)) as Secrets : {} as Secrets };
}
export const configured = async (ws: string) => { const s = await settings(ws); return !!(s.data.baseUrl && s.hints.mcpToken && s.hints.observeToken); };
export function origin(value: string) {
 let u: URL; try { u = new URL(value); } catch { error(400, 'A valid server URL is required'); }
 if (u.username || u.password || u.search || u.hash || u.pathname !== '/' ||
   !(u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(u.hostname)))) error(400, 'Use an HTTPS origin (HTTP is allowed on loopback only)');
 return u.origin;
}
export async function saveSettings(p: Principal, input: Record<string,unknown>) {
 if (p.role !== 'owner') error(403, 'Only the workspace owner can configure coding');
 const cur = await settings(p.workspaceId, true), d = { ...cur.data };
 for (const k of ['baseUrl','ntfyServer','chatUrl'] as const) if (typeof input[k] === 'string') d[k] = input[k] ? origin(input[k]) : (k === 'baseUrl' ? '' : defaults[k]);
 if (input.questionPolicy !== undefined) { if (!['ask','instructions','always'].includes(String(input.questionPolicy))) error(400,'Invalid question policy'); d.questionPolicy = input.questionPolicy as CodingSettings['questionPolicy']; }
 if (input.projects !== undefined) {
   if (!Array.isArray(input.projects) || input.projects.length > 100 || input.projects.some(x => typeof x !== 'string' || !/^[\w-]{1,150}$/.test(x))) error(400,'Invalid project allowlist');
   d.projects = [...new Set(input.projects as string[])];
 }
 for (const k of ['instructions','ntfyTopic'] as const) if (typeof input[k] === 'string') d[k] = input[k].slice(0,k === 'instructions' ? 8000 : 150);
 if (d.ntfyTopic && !/^[\w-]+$/.test(d.ntfyTopic)) error(400,'Invalid ntfy topic');
 const sec = { ...cur.secrets }, hints = { ...cur.hints };
 let replaced = d.baseUrl !== cur.data.baseUrl;
 for (const k of ['mcpToken','observeToken','ntfyToken'] as const) if (typeof input[k] === 'string' && input[k]) {
   if (input[k].length > 16000) error(400,'Token too long');
   sec[k] = input[k]; hints[k] = secretHint(input[k]); if (k !== 'ntfyToken') replaced = true;
 }
 if (input.assistantPolicies !== undefined) d.assistantPolicies = z.record(z.string().regex(/^[\w-]{1,100}$/),z.object({questionPolicy:z.enum(['ask','instructions','always']),instructions:z.string().max(8000)})).parse(input.assistantPolicies);
 const enc = encryptSecret(JSON.stringify(sec), aad(p.workspaceId));
 const identity = replaced || !cur.credentialId ? newId('credential') : cur.credentialId;
 await sql`insert into t3_settings (workspace_id,data,secret_enc,key_version,hints,credential_id)
 values (${p.workspaceId},${sql.json(d as never)},${enc.data},${enc.version},${sql.json(hints)},${identity})
 on conflict (workspace_id) do update set data=excluded.data, secret_enc=excluded.secret_enc,key_version=excluded.key_version,hints=excluded.hints,credential_id=excluded.credential_id,updated_at=now()`;
 return { data:d, hints };
}
export async function clientConfig(ws: string): Promise<T3Config> {
 const s = await settings(ws,true);
 if (!s.data.baseUrl || !s.secrets.mcpToken || !s.secrets.observeToken) error(409,'Configure both T3 tokens first');
 return { baseUrl:s.data.baseUrl,mcpToken:s.secrets.mcpToken,observeToken:s.secrets.observeToken };
}
export async function withClient<T>(ws: string, fn: (c:T3Client)=>Promise<T>) {
 const c = new T3Client(await clientConfig(ws)); try { return await fn(c); } finally { await c.close(); }
}
export async function projects(ws: string, all = false) {
 const cfg = await clientConfig(ws);
 const r = await fetch(new URL('/api/orchestration/shell',cfg.baseUrl), { headers: { Authorization:`Bearer ${cfg.observeToken}`, 'x-t3-orchestration-protocol':'2' }, redirect:'error', signal:AbortSignal.timeout(10000) }).catch(()=>null);
 if (!r?.ok) error(502,'T3 connection failed');
 const data = await r.json() as {projects?: {id:string;title?:string;name?:string}[]};
 const allow = (await settings(ws)).data.projects;
 return (data.projects ?? []).filter(p=>all || allow.includes(p.id)).map(p=>({id:p.id,title:p.title ?? p.name ?? p.id}));
}
export async function notifyOwner(ws:string,conversationId:string,kind:'question'|'finished'|'failure'|'test',key?:string) {
 if(kind==='test') return deliverNotice(ws,conversationId,kind);
 await sql`insert into t3_notices(id,workspace_id,conversation_id,kind) values(${key ?? newId('t3notice')},${ws},${conversationId},${kind}) on conflict do nothing`;
}
async function deliverNotice(ws:string,conversationId:string,kind:'question'|'finished'|'failure'|'test',key?:string) {
 const s = await settings(ws,true);
 const bodies = {question:'A coding task needs your answer.',finished:'Your coding batch has finished.',failure:'A coding task needs attention.',test:'nook notifications are connected.'};
 // fan out to every configured channel: ntfy (if a topic is set) and home-screen Web Push
 // (the push module itself no-ops when push is disabled or nobody subscribed)
 await notify(ws,{title:'nook · Coding',body:bodies[kind],url:`${s.data.chatUrl}/?conversation=${encodeURIComponent(conversationId)}`},
 {deliveryKey:key,ntfy: s.data.ntfyTopic ? {server:s.data.ntfyServer,topic:s.data.ntfyTopic,accessToken:s.secrets.ntfyToken} : undefined, webPush: true});
}

/** Persona overrides inherit the workspace policy when absent. */
export async function questionSettings(ws:string,conversationId:string) {
 const s=(await settings(ws)).data;const [c]=await sql<{members:string[]}[]>`select members from conversations where workspace_id=${ws} and id=${conversationId}`;
 return {questionPolicy:s.questionPolicy,instructions:s.instructions,...s.assistantPolicies?.[c?.members?.[0]]};
}

export async function flushNotices() {
 const notices=await sql<{id:string;workspace_id:string;conversation_id:string;kind:'question'|'finished'|'failure'}[]>`select * from t3_notices where processed_at is null order by created_at limit 40`;
 for(const n of notices) {
   try {await deliverNotice(n.workspace_id,n.conversation_id,n.kind,n.id);await sql`update t3_notices set processed_at=now() where id=${n.id}`;} catch { /* per-channel retry ledger supplies the backoff and attempt bound */ }
 }
}
