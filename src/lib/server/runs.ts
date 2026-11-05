/* Server-owned runs (docs/PLAN-v3.md §2, §4).
 * - One foreground reply per conversation (row lock + unique index on running runs).
 * - Config is frozen when a message is accepted, stored on the run / pending input.
 * - Partial output is flushed every ~400ms, only while the run is still `running`, so a stopped or
 *   superseded run can never be overwritten by late chunks.
 * - Runs live in this process, independent of any HTTP request: closing the phone never stops one.
 * - Requests carry a client request id: retries return the original instead of sending twice. */
import { error } from '@sveltejs/kit';
import { sql, type Tx } from './db';
import { publish } from './bus';
import { newId } from './crypto';
import { resolveModel, credentialsFor, type ConnRow } from './models';
import { adapterFor, type ConnectionKind, type Effort, type HistoryTurn, type Usage } from './providers';
import { getConversation, toMsg, type MsgRow } from './conversations';
import type { Principal } from './auth';

export type SendMode = 'send' | 'steer' | 'queue' | 'interrupt';
export interface SendBody { requestId: string; text: string; mode?: SendMode; modelId?: string; effort?: Effort; persona?: { agentId: string; system: string } }
export interface RunConfig { modelRef: string; connectionId: string; kind: ConnectionKind; model: string; effort: Effort; system?: string; author: string; maxTokens: number }

interface Live { workspaceId: string; conversationId: string; msgId: string; ac: AbortController; text: string; thinking: string; state: 'thinking' | 'streaming' }
const live = new Map<string, Live>(); // runId → live state

const MAX_TEXT = 100_000;
const EFFORTS = new Set(['low', 'medium', 'high', 'max']);

function check(body: SendBody) {
  if (typeof body?.requestId !== 'string' || !/^[\w-]{6,100}$/.test(body.requestId)) error(400, 'requestId required');
  if (typeof body.text !== 'string' || !body.text.trim()) error(400, 'text required');
  if (body.text.length > MAX_TEXT) error(413, 'Message too long');
  if (body.effort && !EFFORTS.has(body.effort)) error(400, 'bad effort');
}

async function freeze(p: Principal, kind: string, body: Pick<SendBody, 'modelId' | 'effort' | 'persona'>): Promise<RunConfig> {
  const r = await resolveModel(p, body.modelId);
  if (!r) error(409, 'No model available yet: add an API key in Customize → Connections.');
  const effort = body.effort && r.model.caps.effort.includes(body.effort) ? body.effort : r.model.defaultEffort ?? 'medium';
  const persona = kind === 'persona' && body.persona && typeof body.persona.system === 'string' ? body.persona : null;
  return {
    modelRef: r.ref, connectionId: r.conn.id, kind: r.conn.kind, model: r.model.id, effort,
    system: persona ? persona.system.slice(0, 8000) : undefined,
    author: persona && /^[\w-]{1,64}$/.test(persona.agentId) ? persona.agentId : 'assistant',
    maxTokens: 32_000
  };
}

/** inside a transaction holding the conversation lock: create the run + the empty assistant message */
async function createRun(tx: Tx, p: Principal, convId: string, inputMsgId: string | null, cfg: RunConfig) {
  const runId = newId('run'), msgId = newId('m');
  await tx`insert into runs (id, workspace_id, conversation_id, status, config, input_message_id, output_message_id)
    values (${runId}, ${p.workspaceId}, ${convId}, 'running', ${tx.json(cfg as never)}, ${inputMsgId}, ${msgId})`;
  const [m] = await tx<MsgRow[]>`insert into messages (id, workspace_id, conversation_id, role, author, state, model_id, run_id)
    values (${msgId}, ${p.workspaceId}, ${convId}, 'assistant', ${cfg.author}, 'thinking', ${cfg.modelRef}, ${runId}) returning *`;
  return { runId, msg: m };
}

async function lockConversation(tx: Tx, p: Principal, convId: string) {
  const [c] = await tx<{ id: string; kind: string; title: string }[]>`
    select id, kind, title from conversations where id = ${convId} and workspace_id = ${p.workspaceId} and deleted_at is null for update`;
  if (!c) error(404, 'Conversation not found');
  return c;
}

const titleFrom = (t: string) => { const s = t.trim().replace(/\s+/g, ' '); return s.length > 40 ? s.slice(0, 38).trimEnd() + '…' : s || 'New chat'; };

/** accept a message: start a reply now, or queue it behind the running one */
export async function accept(p: Principal, convId: string, body: SendBody) {
  check(body);
  const dupe = await sql<MsgRow[]>`select * from messages where workspace_id = ${p.workspaceId} and request_id = ${body.requestId}`;
  if (dupe.length) return { status: 'duplicate' as const, message: toMsg(dupe[0]) };
  const dupeQ = await sql`select id from pending_inputs where workspace_id = ${p.workspaceId} and request_id = ${body.requestId}`;
  if (dupeQ.length) return { status: 'duplicate' as const, queuedId: dupeQ[0].id as string };

  const conv = await getConversation(p, convId);
  if (!conv) error(404, 'Conversation not found');
  const cfg = await freeze(p, conv.kind, body);
  const mode: SendMode = body.mode ?? 'send';
  if (mode === 'interrupt') await stopConversation(p, convId, { drain: false });

  const res = await sql.begin(async (tx) => {
    const c = await lockConversation(tx, p, convId);
    const busy = await tx`select id from runs where conversation_id = ${convId} and status = 'running'`;
    // busy: queue behind the running reply (steering lands in a later step; it queues for now).
    // idle: send now, even if a stop paused older queued items (they wait for "send now" or the next reply)
    if (busy.length) {
      const id = newId('q');
      await tx`insert into pending_inputs (id, workspace_id, conversation_id, request_id, text, reason, config)
        values (${id}, ${p.workspaceId}, ${convId}, ${body.requestId}, ${body.text}, 'queued', ${tx.json(cfg as never)})`;
      return { kind: 'queued' as const };
    }
    const userId = newId('m');
    const [um] = await tx<MsgRow[]>`insert into messages (id, workspace_id, conversation_id, role, author, text, request_id)
      values (${userId}, ${p.workspaceId}, ${convId}, 'user', 'me', ${body.text}, ${body.requestId}) returning *`;
    const run = await createRun(tx, p, convId, userId, cfg);
    const newTitle = c.title === 'New chat' && conv.kind === 'chat' ? titleFrom(body.text) : null;
    await tx`update conversations set updated_at = now(), title = coalesce(${newTitle}, title) where id = ${convId}`;
    return { kind: 'started' as const, user: um, run, title: newTitle };
  });

  if (res.kind === 'queued') { await publishQueue(p.workspaceId, convId); return { status: 'queued' as const }; }
  if (res.title) publish(p.workspaceId, { type: 'conversation.patch', conversationId: convId, patch: { title: res.title, updatedAt: Date.now() } });
  publish(p.workspaceId, { type: 'message.upsert', conversationId: convId, message: toMsg(res.user) });
  launch(p.workspaceId, convId, res.run.runId, res.run.msg, cfg);
  return { status: 'started' as const, message: toMsg(res.user), runId: res.run.runId };
}

function launch(workspaceId: string, convId: string, runId: string, msg: MsgRow, cfg: RunConfig) {
  publish(workspaceId, { type: 'message.upsert', conversationId: convId, message: toMsg(msg) });
  publish(workspaceId, { type: 'run.started', conversationId: convId, run: { id: runId, msgId: msg.id, who: cfg.author, model: cfg.modelRef } });
  void execute(workspaceId, convId, runId, msg.id, cfg);
}

async function history(convId: string, beforeMsgId: string): Promise<HistoryTurn[]> {
  const rows = await sql<{ role: 'user' | 'assistant'; text: string; state: string; native: HistoryTurn['native'] }[]>`
    select role, text, state, native from messages
    where conversation_id = ${convId} and superseded_at is null and role in ('user', 'assistant')
      and seq < (select seq from messages where id = ${beforeMsgId})
    order by seq`;
  // native content replays only for complete replies; a stopped reply goes back as plain text
  return rows.filter((r) => r.text || r.native).map((r) => ({ role: r.role, text: r.text, native: r.state === 'done' ? r.native : null }));
}

async function execute(workspaceId: string, convId: string, runId: string, msgId: string, cfg: RunConfig) {
  const L: Live = { workspaceId, conversationId: convId, msgId, ac: new AbortController(), text: '', thinking: '', state: 'thinking' };
  live.set(runId, L);
  let dirty = false;
  const flush = async () => {
    if (!dirty) return;
    dirty = false;
    await sql`update messages m set text = ${L.text}, thinking = ${L.thinking || null}, state = ${L.state}, updated_at = now()
      from runs r where m.id = ${msgId} and r.id = ${runId} and r.status = 'running'`;
  };
  const timer = setInterval(() => { flush().catch(() => {}); }, 400);
  let outcome: 'completed' | 'failed' | 'aborted' = 'failed';
  try {
    const [conn] = await sql<ConnRow[]>`select * from connections where id = ${cfg.connectionId} and workspace_id = ${workspaceId}`;
    if (!conn) throw new Error('This model’s connection was removed.');
    const turns = await history(convId, msgId);
    const stream = adapterFor(cfg.kind).generate(credentialsFor(conn), { model: cfg.model, system: cfg.system, history: turns, effort: cfg.effort, maxTokens: cfg.maxTokens }, L.ac.signal);
    let done: { stop: string; usage: Usage; native: unknown; refusal?: string } | null = null;
    for await (const ev of stream) {
      if (L.ac.signal.aborted) break;
      if (ev.type === 'thinking') {
        L.thinking += ev.delta; dirty = true;
        publish(workspaceId, { type: 'delta', conversationId: convId, messageId: msgId, thinking: ev.delta, tlen: L.thinking.length });
      } else if (ev.type === 'text') {
        if (L.state === 'thinking') L.state = 'streaming';
        L.text += ev.delta; dirty = true;
        publish(workspaceId, { type: 'delta', conversationId: convId, messageId: msgId, text: ev.delta, len: L.text.length, state: L.state });
      } else if (ev.type === 'done') done = ev;
    }
    if (L.ac.signal.aborted) { outcome = 'aborted'; return; }
    clearInterval(timer);
    const fin = await sql.begin(async (tx) => {
      const ok = await tx`update runs set status = 'completed', usage = ${tx.json((done?.usage ?? {}) as never)}, finished_at = now() where id = ${runId} and status = 'running' returning id`;
      if (!ok.length) return null; // stopped/superseded meanwhile: leave it alone
      const [m] = await tx<MsgRow[]>`update messages set text = ${L.text}, thinking = ${L.thinking || null}, state = 'done',
        native = ${done?.native ? tx.json(done.native as never) : null}, usage = ${tx.json((done?.usage ?? {}) as never)},
        error = ${done?.refusal ?? null}, updated_at = now() where id = ${msgId} returning *`;
      await tx`update conversations set updated_at = now() where id = ${convId}`;
      return m;
    });
    if (fin) { outcome = 'completed'; publish(workspaceId, { type: 'run.finished', conversationId: convId, runId, status: 'completed', message: toMsg(fin) }); }
  } catch (e) {
    if (L.ac.signal.aborted) { outcome = 'aborted'; return; }
    const msg = errorText(e);
    console.error(`nook: run ${runId} failed:`, msg);
    const fin = await sql.begin(async (tx) => {
      const ok = await tx`update runs set status = 'failed', error = ${msg}, finished_at = now() where id = ${runId} and status = 'running' returning id`;
      if (!ok.length) return null;
      const [m] = await tx<MsgRow[]>`update messages set text = ${L.text}, thinking = ${L.thinking || null}, state = 'stopped', error = ${msg}, updated_at = now() where id = ${msgId} returning *`;
      return m;
    }).catch(() => null);
    if (fin) publish(workspaceId, { type: 'run.finished', conversationId: convId, runId, status: 'failed', message: toMsg(fin) });
  } finally {
    clearInterval(timer);
    live.delete(runId);
    // a stop pauses the queue (docs/PLAN-v3.md §4); a finished or failed reply lets it continue
    if (outcome !== 'aborted') void drain(workspaceId, convId).catch((e) => console.error('nook: drain failed', e));
  }
}

function errorText(e: unknown): string {
  const any = e as { status?: number; message?: string; error?: { error?: { message?: string } } };
  const detail = any?.error?.error?.message ?? any?.message ?? String(e);
  if (any?.status === 401) return 'The API key was rejected (401). Check it in Customize → Connections.';
  if (any?.status === 429) return 'Rate limited by the provider (429). Try again in a moment.';
  return detail.slice(0, 500);
}

/** deliver the oldest queued input if the conversation is idle */
export async function drain(workspaceId: string, convId: string, onlyId?: string) {
  const p = { workspaceId } as Principal;
  const res = await sql.begin(async (tx) => {
    const [c] = await tx`select id from conversations where id = ${convId} and workspace_id = ${workspaceId} and deleted_at is null for update`;
    if (!c) return null;
    const busy = await tx`select 1 from runs where conversation_id = ${convId} and status = 'running'`;
    if (busy.length) return null;
    const [q] = onlyId
      ? await tx<{ id: string; text: string; request_id: string; config: RunConfig }[]>`select * from pending_inputs where id = ${onlyId} and conversation_id = ${convId}`
      : await tx<{ id: string; text: string; request_id: string; config: RunConfig }[]>`select * from pending_inputs where conversation_id = ${convId} order by created_at limit 1`;
    if (!q) return null;
    await tx`delete from pending_inputs where id = ${q.id}`;
    const userId = newId('m');
    const [um] = await tx<MsgRow[]>`insert into messages (id, workspace_id, conversation_id, role, author, text, request_id, delivery)
      values (${userId}, ${workspaceId}, ${convId}, 'user', 'me', ${q.text}, ${q.request_id}, 'queued') returning *`;
    const run = await createRun(tx, p, convId, userId, q.config);
    await tx`update conversations set updated_at = now() where id = ${convId}`;
    return { um, run, cfg: q.config };
  });
  if (!res) return false;
  await publishQueue(workspaceId, convId);
  publish(workspaceId, { type: 'message.upsert', conversationId: convId, message: toMsg(res.um) });
  launch(workspaceId, convId, res.run.runId, res.run.msg, res.cfg);
  return true;
}

export async function publishQueue(workspaceId: string, convId: string) {
  const q = await sql<{ id: string; text: string; reason: string; config: RunConfig }[]>`
    select id, text, reason, config from pending_inputs where conversation_id = ${convId} and workspace_id = ${workspaceId} order by created_at`;
  publish(workspaceId, { type: 'queue', conversationId: convId, queue: q.map((x) => ({ id: x.id, text: x.text, attachments: [], reason: x.reason, over: { effort: x.config.effort } })) });
}

/** stop a run: abort the stream, keep partial text marked stopped (an empty reply is hidden) */
export async function stopRun(p: Principal, runId: string) {
  const L = live.get(runId);
  const text = L?.text, thinking = L?.thinking;
  const fin = await sql.begin(async (tx) => {
    const [r] = await tx<{ conversation_id: string; output_message_id: string }[]>`
      update runs set status = 'cancelled', finished_at = now() where id = ${runId} and workspace_id = ${p.workspaceId} and status = 'running'
      returning conversation_id, output_message_id`;
    if (!r) return null;
    const [m] = await tx<MsgRow[]>`update messages set
        text = coalesce(${text ?? null}, text), thinking = coalesce(${thinking || null}, thinking), state = 'stopped', updated_at = now(),
        superseded_at = case when coalesce(${text ?? null}, text) = '' and coalesce(${thinking || null}, thinking) is null then now() else null end
      where id = ${r.output_message_id} returning *`;
    return { convId: r.conversation_id, m };
  });
  if (!fin) return false;
  // abort after the cancel is committed: any chunk arriving in between fails the status check
  L?.ac.abort();
  live.delete(runId);
  if (fin.m.superseded_at) publish(p.workspaceId, { type: 'message.removed', conversationId: fin.convId, messageId: fin.m.id });
  else publish(p.workspaceId, { type: 'message.upsert', conversationId: fin.convId, message: toMsg(fin.m) });
  publish(p.workspaceId, { type: 'run.finished', conversationId: fin.convId, runId, status: 'cancelled' });
  return true;
}

export async function stopConversation(p: Principal, convId: string, o: { drain: boolean } = { drain: false }) {
  const runs = await sql<{ id: string }[]>`select id from runs where conversation_id = ${convId} and workspace_id = ${p.workspaceId} and status = 'running'`;
  for (const r of runs) await stopRun(p, r.id);
  if (o.drain) await drain(p.workspaceId, convId);
}

/** retry / regenerate an assistant reply: hide it and answer the same input again with the same frozen config */
export async function regenerate(p: Principal, messageId: string, body: { modelId?: string; effort?: Effort; persona?: SendBody['persona'] }) {
  const [m] = await sql<(MsgRow & { kind: string })[]>`select m.*, c.kind from messages m join conversations c on c.id = m.conversation_id
    where m.id = ${messageId} and m.workspace_id = ${p.workspaceId} and m.role = 'assistant'`;
  if (!m) error(404, 'Message not found');
  await stopConversation(p, m.conversation_id);
  const [old] = m.run_id ? await sql<{ config: RunConfig }[]>`select config from runs where id = ${m.run_id}` : [];
  const cfg = body.modelId ? await freeze(p, m.kind, body) : old?.config ?? (await freeze(p, m.kind, body));
  const res = await sql.begin(async (tx) => {
    await lockConversation(tx, p, m.conversation_id);
    if ((await tx`select 1 from runs where conversation_id = ${m.conversation_id} and status = 'running'`).length) error(409, 'A reply is already running');
    // hide this reply and anything after it (append-only: nothing is rewritten)
    const gone = await tx<{ id: string }[]>`update messages set superseded_at = now() where conversation_id = ${m.conversation_id} and seq >= ${m.seq} and superseded_at is null returning id`;
    const [input] = await tx<{ id: string }[]>`select id from messages where conversation_id = ${m.conversation_id} and role = 'user' and seq < ${m.seq} and superseded_at is null order by seq desc limit 1`;
    const run = await createRun(tx, p, m.conversation_id, input?.id ?? null, cfg);
    return { gone, run };
  });
  for (const g of res.gone) publish(p.workspaceId, { type: 'message.removed', conversationId: m.conversation_id, messageId: g.id });
  launch(p.workspaceId, m.conversation_id, res.run.runId, res.run.msg, cfg);
  return { runId: res.run.runId };
}

/** edit a user message: hide it and everything after, then send the edited text */
export async function editMessage(p: Principal, messageId: string, body: SendBody) {
  check(body);
  const [m] = await sql<(MsgRow & { kind: string })[]>`select m.*, c.kind from messages m join conversations c on c.id = m.conversation_id
    where m.id = ${messageId} and m.workspace_id = ${p.workspaceId} and m.role = 'user' and m.superseded_at is null`;
  if (!m) error(404, 'Message not found');
  await stopConversation(p, m.conversation_id);
  const cfg = await freeze(p, m.kind, body);
  const res = await sql.begin(async (tx) => {
    await lockConversation(tx, p, m.conversation_id);
    const gone = await tx<{ id: string }[]>`update messages set superseded_at = now() where conversation_id = ${m.conversation_id} and seq >= ${m.seq} and superseded_at is null returning id`;
    const [um] = await tx<MsgRow[]>`insert into messages (id, workspace_id, conversation_id, role, author, text, request_id, edited)
      values (${newId('m')}, ${p.workspaceId}, ${m.conversation_id}, 'user', 'me', ${body.text}, ${body.requestId}, true) returning *`;
    const run = await createRun(tx, p, m.conversation_id, um.id, cfg);
    return { gone, um, run };
  });
  for (const g of res.gone) publish(p.workspaceId, { type: 'message.removed', conversationId: m.conversation_id, messageId: g.id });
  publish(p.workspaceId, { type: 'message.upsert', conversationId: m.conversation_id, message: toMsg(res.um) });
  launch(p.workspaceId, m.conversation_id, res.run.runId, res.run.msg, cfg);
  return { message: toMsg(res.um), runId: res.run.runId };
}

/** boot: anything that was running died with the old process; keep its partial text, mark it interrupted */
export async function recoverInterrupted() {
  const rows = await sql<{ output_message_id: string }[]>`
    update runs set status = 'interrupted', error = 'Interrupted by a server restart', finished_at = now() where status = 'running' returning output_message_id`;
  if (rows.length) {
    await sql`update messages set state = 'stopped', error = 'Interrupted by a server restart. Retry to answer again.', updated_at = now()
      where id in ${sql(rows.map((r) => r.output_message_id))}`;
    console.log(`nook: marked ${rows.length} interrupted run(s)`);
  }
}

export const isLive = (runId: string) => live.has(runId);
