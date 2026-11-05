import { json, type Handle, type ServerInit } from '@sveltejs/kit';
import { assertConfig, config } from '$lib/server/config';
import { migrate } from '$lib/server/db';
import { authenticate, bootstrapOwner, sameOrigin } from '$lib/server/auth';
import { recoverInterrupted } from '$lib/server/runs';

export const init: ServerInit = async () => {
  assertConfig();
  await migrate();
  await bootstrapOwner();
  await recoverInterrupted();
  if (config.authMode === 'dev') console.warn('nook: DEV AUTH: every request is treated as the owner. Never expose this publicly.');
};

export const handle: Handle = async ({ event, resolve }) => {
  if (event.url.pathname.startsWith('/api/')) {
    const p = await authenticate(event.request);
    if (!p) return json({ message: 'Not signed in' }, { status: 401 });
    if (!sameOrigin(event.request, event.url)) return json({ message: 'Cross-site request blocked' }, { status: 403 });
    event.locals.p = p;
  }
  const res = await resolve(event);
  res.headers.set('x-content-type-options', 'nosniff');
  res.headers.set('referrer-policy', 'same-origin');
  res.headers.set('x-frame-options', 'DENY');
  res.headers.set('permissions-policy', 'camera=(self), microphone=(self), geolocation=()');
  if (event.url.pathname.startsWith('/api/')) res.headers.set('cache-control', 'no-store');
  return res;
};
