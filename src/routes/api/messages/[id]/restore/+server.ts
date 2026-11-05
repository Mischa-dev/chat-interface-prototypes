import { json, error } from '@sveltejs/kit';
import { sql } from '$lib/server/db';
import { toMsg, type MsgRow } from '$lib/server/conversations';
import { publish } from '$lib/server/bus';

export const POST = async ({ locals, params }) => {
  const [m] = await sql<MsgRow[]>`update messages set superseded_at = null where id = ${params.id} and workspace_id = ${locals.p.workspaceId} returning *`;
  if (!m) error(404, 'Message not found');
  publish(locals.p.workspaceId, { type: 'message.upsert', conversationId: m.conversation_id, message: toMsg(m) });
  return json(toMsg(m));
};
