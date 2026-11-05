/* Which models a workspace can use: the union of its connections' models. A model reference is
 * `${connectionId}:${nativeModelId}`, so two accounts of the same provider never collide. */
import { sql } from './db';
import { config } from './config';
import { decryptSecret, newId } from './crypto';
import { adapterFor, type ConnectionKind, type Credentials, type ModelDescriptor } from './providers';
import type { Principal } from './auth';

export interface ConnRow { id: string; workspace_id: string; kind: ConnectionKind; label: string; base_url: string | null; secret_enc: Buffer | null; secret_hint: string | null; key_version: number; models: ModelDescriptor[]; created_at: Date }
export interface Settings { defaultModel?: string; smallModel?: string }

/** the UI's provider ids (core/types.ts ProviderId) */
const uiProvider = (k: ConnectionKind) => (k === 'anthropic' ? 'anthropic' : k === 'openai' ? 'openai' : 'local');

export const aad = (c: { workspace_id: string; id: string }) => `${c.workspace_id}:${c.id}`;

export async function connections(p: Principal) {
  if (config.mockModels) await ensureMock(p);
  return sql<ConnRow[]>`select * from connections where workspace_id = ${p.workspaceId} order by created_at`;
}

async function ensureMock(p: Principal) {
  await sql`insert into connections (id, workspace_id, kind, label, models)
    select ${newId('cn')}, ${p.workspaceId}, 'mock', 'Mock (local)', ${sql.json(adapterFor('mock').defaultModels() as never)}
    where not exists (select 1 from connections where workspace_id = ${p.workspaceId} and kind = 'mock')`;
}

export async function availableModels(p: Principal) {
  const conns = await connections(p);
  return conns.flatMap((c) => (c.models ?? []).map((m) => ({
    id: `${c.id}:${m.id}`, provider: uiProvider(c.kind), name: m.name, short: m.short, note: m.note ?? c.label, ctx: m.ctx ?? '', caps: m.caps,
    defaultEffort: m.defaultEffort, connection: c.label, tick: 0, think: 0
  })));
}

export async function getSettings(p: Principal): Promise<Settings> {
  const [r] = await sql<{ data: Settings }[]>`select data from settings where workspace_id = ${p.workspaceId}`;
  return r?.data ?? {};
}

export async function setSettings(p: Principal, patch: Settings) {
  const cur = await getSettings(p);
  const next = { ...cur, ...patch };
  await sql`insert into settings (workspace_id, data) values (${p.workspaceId}, ${sql.json(next as never)})
    on conflict (workspace_id) do update set data = ${sql.json(next as never)}, updated_at = now()`;
  return next;
}

export interface Resolved { conn: ConnRow; model: ModelDescriptor; ref: string }

/** resolve a model reference inside the caller's workspace; falls back to the default model */
export async function resolveModel(p: Principal, ref: string | undefined): Promise<Resolved | null> {
  const conns = await connections(p);
  const tryRef = (r: string | undefined) => {
    if (!r) return null;
    const i = r.indexOf(':');
    const conn = conns.find((c) => c.id === r.slice(0, i));
    const model = conn?.models?.find((m) => m.id === r.slice(i + 1));
    return conn && model ? { conn, model, ref: r } : null;
  };
  const s = await getSettings(p);
  const first = conns.find((c) => c.models?.length);
  return tryRef(ref) ?? tryRef(s.defaultModel) ?? (first ? { conn: first, model: first.models[0], ref: `${first.id}:${first.models[0].id}` } : null);
}

/** decrypt only at call time; never cached, never sent to the browser */
export function credentialsFor(c: ConnRow): Credentials {
  return { apiKey: c.secret_enc ? decryptSecret(Buffer.from(c.secret_enc), aad(c), c.key_version) : null, baseUrl: c.base_url };
}
