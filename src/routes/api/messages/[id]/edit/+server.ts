import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { body } from '$lib/server/http';
import { editMessage } from '$lib/server/runs';

const B = z.object({
  requestId: z.string().regex(/^[\w-]{6,100}$/),
  text: z.string().min(1).max(100_000),
  modelId: z.string().max(200).optional(),
  effort: z.enum(['low', 'medium', 'high', 'max']).optional(),
  persona: z.object({ agentId: z.string().max(64), system: z.string().max(8000) }).optional()
}).strict();

export const POST = async ({ locals, params, request }) => json(await editMessage(locals.p, params.id, await body(request, B)));
