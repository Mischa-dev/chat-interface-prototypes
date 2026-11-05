import { json } from '@sveltejs/kit';
import { availableModels, getSettings } from '$lib/server/models';

export const GET = async ({ locals }) => {
  const [models, settings] = await Promise.all([availableModels(locals.p), getSettings(locals.p)]);
  return json({ models, settings });
};
