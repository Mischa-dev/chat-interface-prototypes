import { json, error } from '@sveltejs/kit';
import { sql } from '$lib/server/db';
import { publish } from '$lib/server/bus';

export const DELETE = async ({ locals, params }) => {
  if (locals.p.role !== 'owner') error(403, 'Only the owner can remove connections');
  const r = await sql`delete from connections where id = ${params.id} and workspace_id = ${locals.p.workspaceId} and kind <> 'mock' returning id`;
  if (!r.length) error(404, 'Connection not found');
  publish(locals.p.workspaceId, { type: 'models.changed' });
  return json({ ok: true });
};
