import { sql, type Tx } from '../db';
import { setTimeout as delay } from 'node:timers/promises';
import { newId } from '../crypto';
import { assertSafe, hasSecret, fingerprints, overlaps } from './policy';
import { rankMemories } from './ranking';
import type { Memory, MemoryStore, MemoryWriteGuard, WriteMemory } from './types';
export async function memoryLock(tx: Tx, ws: string) { await tx`select pg_advisory_xact_lock(hashtextextended(${ws}, 6306))`; }
class MemoryLockBusy extends Error {}
async function writeTransaction<T>(ws: string, guard: MemoryWriteGuard | undefined, write: (tx: Tx) => Promise<T>): Promise<T> {
  for (;;) {
    guard?.signal.throwIfAborted();
    try {
      const wrapped = await sql.begin(async tx => {
        if (guard) {
          // Conversation first, matching Stop/visuals. Never block on memory while
          // holding that row: roll back and let Stop acquire it between retries.
          await guard.assertRunActive(tx);
          const [lock] = await tx<{ locked: boolean }[]>`select pg_try_advisory_xact_lock(hashtextextended(${ws},6306)) as locked`;
          if (!lock.locked) throw new MemoryLockBusy();
        } else await memoryLock(tx, ws);
        const result = await write(tx);
        guard?.signal.throwIfAborted();
        return { result };
      });
      return wrapped.result;
    } catch (e) {
      if (!(e instanceof MemoryLockBusy)) throw e;
      await delay(20, undefined, { signal: guard?.signal });
    }
  }
}
export async function invalidate(tx: Tx, ws: string) { await tx`select memory_invalidate(${ws})`; }
export async function conversation(tx: Tx | typeof sql, ws: string, id: string) {
  const [c] = await tx<{ settings: { memoryExcluded?: boolean; projectKey?: string; memoryExcludedIds?: string[] }; members: string[] }[]>`select settings,members from conversations where workspace_id=${ws} and id=${id} and deleted_at is null for share`;
  if (!c) throw new Error('Conversation not found');
  return c;
}
export async function blocked(tx: Tx | typeof sql, ws: string, text: string, sources: string[]) {
  const markers = await tx<{ fingerprints: string[]; sources: string[] }[]>`select fingerprints,sources from memory_forget_markers where workspace_id=${ws}`;
  return markers.some(m => sources.some(s => m.sources.includes(s)) || overlaps(fingerprints(text), m.fingerprints));
}
async function validate(tx: Tx, ws: string, input: WriteMemory) {
  assertSafe(input.text, input.explicit);
  const sources = [...new Set(input.sources ?? [])];
  if (sources.length > 20) throw new Error('Too many sources');
  let projectKey = input.projectKey ?? null;
  if (input.conversationId) {
    const c = await conversation(tx, ws, input.conversationId);
    if (c.settings.memoryExcluded) throw new Error('Memory is disabled for this conversation');
    projectKey = c.settings.projectKey ?? null;
  }
  if (sources.length) {
    const found = await tx`select m.id from messages m join conversations c on c.id=m.conversation_id where m.workspace_id=${ws} and m.id in ${tx(sources)}
      and m.role='user' and m.superseded_at is null and c.deleted_at is null and c.settings->>'memoryExcluded' is distinct from 'true'
      and (${input.conversationId ?? null}::text is null or c.id=${input.conversationId ?? null}) for share of m,c`;
    if (found.length !== sources.length) throw new Error('Sources must be current user messages from an included chat in this workspace');
  }
  if (await blocked(tx, ws, input.text, sources)) throw new Error('This fact or source was forgotten; automatic re-learning is blocked');
  const scope = input.scope ?? (projectKey ? 'project' : 'personal');
  if (scope === 'project' && !projectKey) throw new Error('Set a project key before saving project memories');
  if (scope === 'conversation' && !input.conversationId) throw new Error('Conversation scope needs a chat');
  return { sources, scope, projectKey: scope === 'project' ? projectKey : null };
}
async function insert(tx: Tx, ws: string, input: WriteMemory, meta: Awaited<ReturnType<typeof validate>>) {
  const [m] = await tx<Memory[]>`insert into memories(id,workspace_id,scope,project_key,conversation_id,kind,text,explicit,pinned,sources)
    values(${newId('mem')},${ws},${meta.scope},${meta.projectKey},${input.conversationId ?? null},${input.kind ?? 'fact'},${input.text.trim()},${input.explicit ?? false},${input.pinned ?? false},${tx.json(meta.sources)}) returning *`;
  return m;
}
async function log(tx: Tx, ws: string, action: string, after: Memory, before: Memory | null = null) {
  await tx`insert into memory_log(id,workspace_id,action,memory_id,conversation_id,summary,before_data,after_data,undoable)
    values(${newId('ml')},${ws},${action},${after.id},${after.conversation_id},${after.text},${before ? tx.json(before as never) : null},${tx.json(after as never)},true)`;
}
export const store: MemoryStore = {
  async list(ws, r = {}) {
    const rows = await sql<Memory[]>`select m.* from memories m where m.workspace_id=${ws} and m.deleted_at is null
      and not exists(select 1 from jsonb_array_elements_text(m.sources) s(id) left join messages msg on msg.id=s.id
        left join conversations c on c.id=msg.conversation_id where msg.id is null or msg.superseded_at is not null or c.deleted_at is not null or c.settings->>'memoryExcluded'='true')
      order by m.updated_at desc limit 2000`;
    let excluded: string[] = [];
    if(r.conversationId) { const c=await conversation(sql,ws,r.conversationId);if(c.settings.memoryExcluded)return [];excluded=c.settings.memoryExcludedIds??[]; }
    return rankMemories(rows.filter(m=>!excluded.includes(m.id) && !hasSecret(m.text)), r);
  },
  async remember(ws, input, guard) {
    return writeTransaction(ws, guard, async tx => {
      const meta = await validate(tx, ws, input);
      const [existing] = await tx<Memory[]>`select * from memories where workspace_id=${ws} and lower(text)=lower(${input.text.trim()}) and scope=${meta.scope}
        and project_key is not distinct from ${meta.projectKey} and (scope<>'conversation' or conversation_id=${input.conversationId ?? null}) and valid_until is null and deleted_at is null limit 1`;
      if (existing) return existing;
      const m = await insert(tx, ws, input, meta);
      await log(tx, ws, 'learned', m);
      return m;
    });
  },
  async revise(ws, id, input, guard) {
    return writeTransaction(ws, guard, async tx => {
      const [old] = await tx<Memory[]>`select * from memories where workspace_id=${ws} and id=${id} and deleted_at is null and valid_until is null for update`;
      if (!old) throw new Error('Current memory not found');
      const next = { ...input, scope: input.scope ?? old.scope, projectKey: input.projectKey ?? old.project_key, pinned: input.pinned ?? old.pinned,
        kind: input.kind ?? old.kind, sources: input.sources ?? old.sources, conversationId: input.conversationId ?? old.conversation_id ?? undefined };
      const meta = await validate(tx, ws, next);
      const m = await insert(tx, ws, next, meta);
      await tx`update memories set valid_until=now(),superseded_by=${m.id},updated_at=now() where id=${id}`;
      await log(tx, ws, 'updated', m, old);
      await invalidate(tx, ws);
      return m;
    });
  },
  async forget(ws, id, guard) {
    await writeTransaction(ws, guard, async tx => {
      const [m] = await tx<Memory[]>`select * from memories where workspace_id=${ws} and id=${id}`;
      if (!m) throw new Error('Memory not found');
      // Mark every revision, including old wording, before deleting the family.
      const family = await tx<Memory[]>`with recursive f as (select * from memories where id=${id} and workspace_id=${ws}
        union select m.* from memories m join f on m.superseded_by=f.id or m.id=f.superseded_by where m.workspace_id=${ws}) select * from f`;
      for (const item of family) await tx`insert into memory_forget_markers(id,workspace_id,fingerprints,sources) values(${newId('mf')},${ws},${tx.json(fingerprints(item.text))},${tx.json(item.sources)})`;
      await tx`select memory_purge(${ws},${id})`;
      await tx`insert into memory_log(id,workspace_id,action,summary,conversation_id) values(${newId('ml')},${ws},'forgotten','Removed saved memory and its revisions',${m.conversation_id})`;
      await invalidate(tx, ws);
    });
  }
};
export async function undo(ws: string, id: string) {
  return sql.begin(async tx => {
    await memoryLock(tx, ws);
    const [entry] = await tx<{ before_data: Memory | null; after_data: Memory; memory_id: string; action: string }[]>`select * from memory_log where workspace_id=${ws} and id=${id} and undoable and undone_at is null for update`;
    if (!entry) throw new Error('This entry cannot be undone');
    const [current] = await tx<Memory[]>`select * from memories where workspace_id=${ws} and id=${entry.memory_id} and (valid_until is null or ${entry.action} = 'retired') and superseded_by is null`;
    if (!current || current.text !== entry.after_data.text) throw new Error('Memory changed since this entry; edit the current memory instead');
    const later = await tx`select 1 from memory_log where workspace_id=${ws} and before_data->>'id'=${current.id} and id<>${id} and undone_at is null`;
    if (later.length) throw new Error('Undo the newer revision first');
    await tx`insert into memory_forget_markers(id,workspace_id,fingerprints,sources) values(${newId('mf')},${ws},${tx.json(fingerprints(current.text))},${tx.json(current.sources)})`;
    if (entry.before_data) {
      assertSafe(entry.before_data.text, entry.before_data.explicit);
      await tx`update memories set valid_until=null,superseded_by=null,updated_at=now() where id=${entry.before_data.id} and workspace_id=${ws}`;
    }
    if (entry.action !== 'retired') await tx`delete from memories where id=${current.id} and workspace_id=${ws}`;
    await tx`update memory_log set undone_at=now(),undoable=false,before_data=null,after_data=null,summary='Undone memory change' where id=${id}`;
    await invalidate(tx, ws);
    return { ok: true };
  });
}
export async function searchPastChats(ws: string, query: string) {
  return sql`select m.id,m.conversation_id,c.title,left(m.text,1200) as text, m.created_at,
    ts_rank_cd(to_tsvector('english',m.text),websearch_to_tsquery('english',${query})) as rank
    from messages m join conversations c on c.id=m.conversation_id where m.workspace_id=${ws} and c.workspace_id=${ws}
    and m.superseded_at is null and c.deleted_at is null and c.settings->>'memoryExcluded' is distinct from 'true'
    and not exists(select 1 from memory_forget_markers f where f.workspace_id=${ws} and f.sources ? m.id)
    and to_tsvector('english',m.text) @@ websearch_to_tsquery('english',${query}) order by rank desc,m.created_at desc limit 20`;
}
export async function setExclusion(ws: string, id: string, excluded: boolean) {
  const r = await sql`update conversations set settings=settings || jsonb_build_object('memoryExcluded',${excluded}::boolean)
    where workspace_id=${ws} and id=${id} and deleted_at is null returning id`;
  if (!r.length) throw new Error('Conversation not found');
}
