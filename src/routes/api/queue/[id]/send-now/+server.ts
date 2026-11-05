import { json } from '@sveltejs/kit';
import { deliverNow } from '$lib/server/runs';

/** deliver this queued message now: interrupts the running reply if there is one */
export const POST = async ({ locals, params }) => json(await deliverNow(locals.p, params.id));
