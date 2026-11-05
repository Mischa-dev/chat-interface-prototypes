import { json, error } from '@sveltejs/kit';
import { z } from 'zod';
import { body } from '$lib/server/http';
import { sql } from '$lib/server/db';
import { stopRun } from '$lib/server/runs';
import { toMsg, type MsgRow } from '$lib/server/conversations';
import { publish } from '$lib/server/bus';

const Patch = z.object({ reactions: z.array(z.string().max(16)).max(12) }).strict();

export const PATCH = async ({ locals, params, request }) => {
  const b = await body(request, Patch);
  const [m] = await sql<MsgRow[]>`update messages set reactions = ${sql.json([...new Set(b.reactions)])}, updated_at = now()
    where id = ${params.id} and workspace_id = ${locals.p.workspaceId} returning *`;
  if (!m) error(404, 'Message not found');
  publish(locals.p.workspaceId, { type: 'message.upsert', conversationId: m.conversation_id, message: toMsg(m) });
  return json(toMsg(m));
};

/** hide a message (undo = POST …/restore); deleting the reply that is running stops it first */
export const DELETE = async ({ locals, params }) => {
  const [m] = await sql<MsgRow[]>`select * from messages where id = ${params.id} and workspace_id = ${locals.p.workspaceId}`;
  if (!m) error(404, 'Message not found');
  if (m.run_id) await stopRun(locals.p, m.run_id);
  await sql`update messages set superseded_at = coalesce(superseded_at, now()) where id = ${m.id}`;
  publish(locals.p.workspaceId, { type: 'message.removed', conversationId: m.conversation_id, messageId: m.id });
  return json({ ok: true });
};
