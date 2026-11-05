import { json, error } from '@sveltejs/kit';
import { z } from 'zod';
import { body } from '$lib/server/http';
import { sql } from '$lib/server/db';
import { snapshot } from '$lib/server/conversations';
import { stop } from '$lib/server/runs';
import { publish } from '$lib/server/bus';

export const GET = async ({ locals, params }) => {
  const s = await snapshot(locals.p, params.id);
  if (!s) error(404, 'Conversation not found');
  return json(s);
};

const Patch = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  pinned: z.boolean().optional(),
  memoryExcluded: z.boolean().optional(),
  replyMode: z.enum(['all', 'mentioned', 'round']).optional()
}).strict();

export const PATCH = async ({ locals, params, request }) => {
  const b = await body(request, Patch);
  const r = await sql`update conversations set
      title = coalesce(${b.title ?? null}, title),
      pinned = coalesce(${b.pinned ?? null}, pinned),
      settings = case when ${b.replyMode ?? null}::text is null then settings else settings || jsonb_build_object('replyMode', ${b.replyMode ?? null}::text) end
      || case when ${b.memoryExcluded ?? null}::boolean is null then '{}'::jsonb else jsonb_build_object('memoryExcluded', ${b.memoryExcluded ?? null}::boolean) end
    where id = ${params.id} and workspace_id = ${locals.p.workspaceId} and deleted_at is null returning id`;
  if (!r.length) error(404, 'Conversation not found');
  publish(locals.p.workspaceId, { type: 'conversation.patch', conversationId: params.id, patch: b });
  return json({ ok: true });
};

/** soft delete (undo = POST …/restore); stops its reply and drops its queue */
export const DELETE = async ({ locals, params }) => {
  await stop(locals.p, params.id);
  const r = await sql`update conversations set deleted_at = now() where id = ${params.id} and workspace_id = ${locals.p.workspaceId} and deleted_at is null returning id`;
  if (!r.length) error(404, 'Conversation not found');
  await sql`delete from pending_inputs where conversation_id = ${params.id} and workspace_id = ${locals.p.workspaceId}`;
  publish(locals.p.workspaceId, { type: 'conversation.deleted', conversationId: params.id });
  return json({ ok: true });
};
