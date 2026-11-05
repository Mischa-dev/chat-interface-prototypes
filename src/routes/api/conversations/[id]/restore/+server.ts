import { json, error } from '@sveltejs/kit';
import { sql } from '$lib/server/db';
import { toThread } from '$lib/server/conversations';
import { publish } from '$lib/server/bus';

export const POST = async ({ locals, params }) => {
  const [r] = await sql`update conversations set deleted_at = null where id = ${params.id} and workspace_id = ${locals.p.workspaceId} returning *`;
  if (!r) error(404, 'Conversation not found');
  const t = toThread(r as never);
  publish(locals.p.workspaceId, { type: 'conversation.upsert', conversationId: t.id, thread: t });
  return json(t);
};
