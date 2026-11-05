/* Conversation reads, mapped to the UI's existing shapes (core/types.ts: Thread, Msg, Queued).
 * Every query is scoped by the caller's workspace. */
import { sql } from './db';
import type { Principal } from './auth';
import { currentSeq, BOOT } from './bus';

const SNAPSHOT_LIMIT = 400;

export interface MsgRow {
  id: string; conversation_id: string; role: 'user' | 'assistant' | 'system'; author: string; text: string; thinking: string | null;
  state: 'thinking' | 'streaming' | 'done' | 'stopped'; model_id: string | null; run_id: string | null; delivery: 'queued' | 'steered' | null;
  error: string | null; reactions: string[]; edited: boolean; created_at: Date; native: unknown; seq: string; superseded_at: Date | null; parts: unknown[]; attachments?: unknown[];
}
interface ConvRow { id: string; kind: 'chat' | 'persona' | 'group'; title: string; members: string[]; pinned: boolean; settings: Record<string, unknown>; updated_at: Date }

export const toMsg = (m: MsgRow) => ({
  id: m.id,
  author: m.role === 'user' ? 'me' : m.author,
  text: m.text,
  at: new Date(m.created_at).getTime(),
  state: m.state,
  thoughts: m.thinking ? m.thinking.split(/\n{2,}/).map((s) => s.trim()).filter(Boolean) : undefined,
  /** raw thinking text: the exact buffer streamed deltas append to */
  think: m.thinking ?? undefined,
  modelId: m.model_id ?? undefined,
  delivery: m.delivery ?? undefined,
  reactions: m.reactions?.length ? m.reactions : undefined,
  edited: m.edited || undefined,
  error: m.error ?? undefined,
  runId: m.run_id ?? undefined,
  attachments: m.attachments?.length ? m.attachments : undefined,
  parts: m.parts?.length ? m.parts : undefined
});

export const toThread = (c: ConvRow, messages: ReturnType<typeof toMsg>[] = []) => ({
  id: c.id, kind: c.kind, title: c.title, members: c.members, pinned: c.pinned,
  updatedAt: new Date(c.updated_at).getTime(), unread: 0, messages,
  replyMode: (c.settings?.replyMode as 'all' | 'mentioned' | 'round' | undefined) ?? undefined
});

export async function listConversations(p: Principal) {
  const rows = await sql<(ConvRow & { last_text: string | null; last_author: string | null; last_at: Date | null })[]>`
    select c.*, l.text as last_text, l.author as last_author, l.created_at as last_at
    from conversations c
    left join lateral (
      select text, case when role = 'user' then 'me' else author end as author, created_at from messages
      where conversation_id = c.id and superseded_at is null order by seq desc limit 1
    ) l on true
    where c.workspace_id = ${p.workspaceId} and c.deleted_at is null
    order by c.updated_at desc limit 500`;
  // the list carries only the last message (for previews); full history comes with the snapshot
  return rows.map((r) => toThread(r, r.last_text != null ? [{ id: `preview_${r.id}`, author: r.last_author ?? 'me', text: r.last_text, at: new Date(r.last_at ?? r.updated_at).getTime(), state: 'done' as const }] as never : []));
}

export async function getConversation(p: Principal, id: string) {
  const [c] = await sql<ConvRow[]>`select * from conversations where id = ${id} and workspace_id = ${p.workspaceId} and deleted_at is null`;
  return c ?? null;
}

/** full state of one conversation: messages, the active run, and its queue. `cursor` is the event
 * sequence read *before* the queries, so every later event is newer than (or already in) this state */
export async function snapshot(p: Principal, id: string) {
  const cursor = currentSeq(p.workspaceId);
  const c = await getConversation(p, id);
  if (!c) return null;
  const recent = await sql<MsgRow[]>`select * from messages where conversation_id = ${id} and workspace_id = ${p.workspaceId} and superseded_at is null order by seq desc limit ${SNAPSHOT_LIMIT + 1}`;
  const hasMore = recent.length > SNAPSHOT_LIMIT;
  const msgs = recent.slice(0, SNAPSHOT_LIMIT).reverse();
  const [run] = await sql<{ id: string; output_message_id: string | null; config: { author?: string; modelRef?: string } }[]>`
    select id, output_message_id, config from runs where conversation_id = ${id} and status = 'running'`;
  const queue = await sql<{ id: string; text: string; reason: string; config: Record<string, unknown> }[]>`
    select id, text, reason, config from pending_inputs where conversation_id = ${id} and workspace_id = ${p.workspaceId} order by created_at`;
  return {
    cursor, boot: BOOT, hasMore,
    thread: toThread(c, msgs.map(toMsg)),
    run: run ? { id: run.id, msgId: run.output_message_id, who: run.config.author ?? 'assistant', model: run.config.modelRef ?? '' } : null,
    queue: queue.map((q) => ({ id: q.id, text: q.text, attachments: [], reason: q.reason, over: { effort: q.config.effort } }))
  };
}
