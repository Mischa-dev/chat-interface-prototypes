import { json, error } from '@sveltejs/kit';
import { sql } from '$lib/server/db';
import { toMsg, type MsgRow } from '$lib/server/conversations';
import { publish } from '$lib/server/bus';

export const POST = async ({ locals, params }) => {
  const m = await sql.begin(async tx => {
    const [source] = await tx<{conversation_id:string}[]>`select conversation_id from messages where id=${params.id} and workspace_id=${locals.p.workspaceId}`;
    if (!source) error(404,'Message not found');
    await tx`select 1 from conversations where id=${source.conversation_id} and workspace_id=${locals.p.workspaceId} for no key update`;
    const [restored] = await tx<MsgRow[]>`update messages set superseded_at = null where id = ${params.id} and workspace_id = ${locals.p.workspaceId} returning *`;
    return restored;
  });
  if (!m) error(404, 'Message not found');
  publish(locals.p.workspaceId, { type: 'message.upsert', conversationId: m.conversation_id, message: toMsg(m) });
  return json(toMsg(m));
};
