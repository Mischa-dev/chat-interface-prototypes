import { json, error } from '@sveltejs/kit';
import { sql } from '$lib/server/db';
import { drain, stopConversation } from '$lib/server/runs';

/** deliver this queued message now: stops the running reply if there is one */
export const POST = async ({ locals, params }) => {
  const [q] = await sql<{ conversation_id: string }[]>`select conversation_id from pending_inputs where id = ${params.id} and workspace_id = ${locals.p.workspaceId}`;
  if (!q) error(404, 'Queued message not found');
  await stopConversation(locals.p, q.conversation_id);
  const ok = await drain(locals.p.workspaceId, q.conversation_id, params.id);
  return json({ ok });
};
