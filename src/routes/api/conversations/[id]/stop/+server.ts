import { json } from '@sveltejs/kit';
import { stopConversation } from '$lib/server/runs';

export const POST = async ({ locals, params }) => {
  await stopConversation(locals.p, params.id, { drain: false });
  return json({ ok: true });
};
