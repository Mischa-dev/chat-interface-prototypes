import { json } from '@sveltejs/kit';
import { compactContext } from '$lib/server/checkpoints';
import { drain, drainWakes } from '$lib/server/runs';
export const POST = async ({locals,params}) => {
  try { return json(await compactContext(locals.p.workspaceId,params.id,{manual:true})); }
  finally { await drain(locals.p.workspaceId,params.id); await drainWakes(locals.p.workspaceId,params.id); }
};
