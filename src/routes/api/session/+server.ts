import { json } from '@sveltejs/kit';
import { config } from '$lib/server/config';

export const GET = ({ locals }) =>
  json({ email: locals.p.email, workspaceId: locals.p.workspaceId, role: locals.p.role, authMode: config.authMode, server: true });
