import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { body } from '$lib/server/http';
import { accept } from '$lib/server/runs';

const Send = z.object({
  requestId: z.string().regex(/^[\w-]{6,100}$/),
  text: z.string().max(100_000),
  attachmentIds: z.array(z.string().regex(/^[\w-]{3,64}$/)).max(8).optional(),
  mode: z.enum(['send', 'steer', 'queue', 'interrupt']).optional(),
  modelId: z.string().max(200).optional(),
  effort: z.enum(['low', 'medium', 'high', 'max']).optional(),
  persona: z.object({ agentId: z.string().max(64), system: z.string().max(8000) }).optional()
}).strict();

export const POST = async ({ locals, params, request }) => json(await accept(locals.p, params.id, await body(request, Send)));
