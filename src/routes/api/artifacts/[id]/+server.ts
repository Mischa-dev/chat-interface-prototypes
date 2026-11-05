import { error, json } from '@sveltejs/kit';
import { sql } from '$lib/server/db';
import { ID } from '$lib/server/http';

export const GET = async ({ locals, params, url }) => {
  if (!ID.test(params.id)) error(404, 'Artifact not found');
  const version = url.searchParams.get('version');
  if (version !== null && (!/^[1-9]\d{0,8}$/.test(version))) error(400, 'Invalid artifact version');
  const rows = version === null
    ? await sql`select a.* from artifacts a join conversations c on c.id = a.conversation_id and c.workspace_id = a.workspace_id
        where a.id = ${params.id} and a.workspace_id = ${locals.p.workspaceId} and c.deleted_at is null`
    : await sql`select v.artifact_id as id, v.workspace_id, v.conversation_id, v.message_id, v.kind, v.title, v.text_alt, v.spec, v.version, v.created_at, v.created_at as updated_at
        from artifact_versions v join conversations c on c.id = v.conversation_id and c.workspace_id = v.workspace_id
        where v.artifact_id = ${params.id} and v.workspace_id = ${locals.p.workspaceId} and v.version = ${Number(version)} and c.deleted_at is null`;
  if (!rows.length) error(404, 'Artifact not found');
  return json(rows[0]);
};
