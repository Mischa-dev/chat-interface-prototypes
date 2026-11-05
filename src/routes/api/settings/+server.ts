import { json, error } from '@sveltejs/kit';
import { z } from 'zod';
import { body } from '$lib/server/http';
import { availableModels, getSettings, setSettings } from '$lib/server/models';
import { publish } from '$lib/server/bus';

const Patch = z.object({ defaultModel: z.string().max(200).optional(), smallModel: z.string().max(200).optional() }).strict();

export const GET = async ({ locals }) => json(await getSettings(locals.p));

export const PATCH = async ({ locals, request }) => {
  const b = await body(request, Patch);
  const ids = new Set((await availableModels(locals.p)).map((m) => m.id));
  for (const v of [b.defaultModel, b.smallModel]) if (v && !ids.has(v)) error(400, `Unknown model ${v}`);
  const s = await setSettings(locals.p, b);
  publish(locals.p.workspaceId, { type: 'settings', settings: s });
  return json(s);
};
