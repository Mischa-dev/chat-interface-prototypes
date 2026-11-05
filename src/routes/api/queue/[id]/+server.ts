import { json, error } from '@sveltejs/kit';
import { sql } from '$lib/server/db';
import { publishQueue } from '$lib/server/runs';

/** take an item out of the queue (the UI may put it back in the composer to edit) */
export const DELETE = async ({ locals, params }) => {
  const [q] = await sql<{ conversation_id: string; text: string }[]>`
    delete from pending_inputs where id = ${params.id} and workspace_id = ${locals.p.workspaceId} returning conversation_id, text`;
  if (!q) error(404, 'Queued message not found');
  await publishQueue(locals.p.workspaceId, q.conversation_id);
  return json({ text: q.text });
};
