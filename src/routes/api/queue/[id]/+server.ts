import { json } from '@sveltejs/kit';
import { unqueue } from '$lib/server/runs';

/** take an item out of the queue (the UI may put it back in the composer to edit) */
export const DELETE = async ({ locals, params }) => json(await unqueue(locals.p, params.id));
