import { json } from '@sveltejs/kit';
import { stop } from '$lib/server/runs';

/** body (optional): { runId } — stop only if that run is still the running one; always pauses the queue */
export const POST = async ({ locals, params, request }) => {
  let runId: string | undefined;
  try { const b = await request.json(); if (typeof b?.runId === 'string' && /^[\w-]{3,64}$/.test(b.runId)) runId = b.runId; } catch { /* no body */ }
  return json(await stop(locals.p, params.id, runId));
};
