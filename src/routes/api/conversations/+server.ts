import { json, error } from '@sveltejs/kit';
import { z } from 'zod';
import { body, ID } from '$lib/server/http';
import { sql } from '$lib/server/db';
import { listConversations, toThread } from '$lib/server/conversations';
import { publish } from '$lib/server/bus';

export const GET = async ({ locals }) => json(await listConversations(locals.p));

const Create = z.object({
  /** client-generated so the UI can show the chat instantly; must be unused */
  id: z.string().regex(ID),
  kind: z.enum(['chat', 'persona', 'group']).default('chat'),
  title: z.string().trim().min(1).max(120).optional(),
  members: z.array(z.string().regex(ID)).max(12).default([]),
  replyMode: z.enum(['all', 'mentioned', 'round']).optional()
}).strict();

export const POST = async ({ locals, request }) => {
  const b = await body(request, Create);
  const rows = await sql`insert into conversations (id, workspace_id, kind, title, members, settings)
    values (${b.id}, ${locals.p.workspaceId}, ${b.kind}, ${b.title ?? 'New chat'}, ${sql.json(b.members)}, ${sql.json(b.replyMode ? { replyMode: b.replyMode } : {})})
    on conflict (id) do nothing returning *`;
  if (!rows.length) {
    // idempotent retry from the same workspace is fine; anyone else's id is a conflict
    const [mine] = await sql`select * from conversations where id = ${b.id} and workspace_id = ${locals.p.workspaceId}`;
    if (!mine) error(409, 'Id taken');
    return json(toThread(mine as never));
  }
  const t = toThread(rows[0] as never);
  publish(locals.p.workspaceId, { type: 'conversation.upsert', conversationId: t.id, thread: t });
  return json(t, { status: 201 });
};
