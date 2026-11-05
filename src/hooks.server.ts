import { json, type Handle, type ServerInit } from '@sveltejs/kit';
import { assertConfig, config } from '$lib/server/config';
import { migrate, waitForDb } from '$lib/server/db';
import { checkMasterKey } from '$lib/server/crypto';
import { authenticate, bootstrapOwner, sameOrigin } from '$lib/server/auth';
import { recoverInterrupted, shutdown } from '$lib/server/runs';

export const init: ServerInit = async () => {
  assertConfig();
  checkMasterKey();
  await waitForDb();
  await migrate();
  await bootstrapOwner();
  await recoverInterrupted();
  // adapter-node emits this on SIGTERM/SIGINT once in-flight requests drain
  process.once('sveltekit:shutdown' as never, () => { void shutdown(); });
  if (config.authMode === 'dev') console.warn('nook: DEV AUTH: every request is treated as the owner. Never expose this publicly.');
};

export const handle: Handle = async ({ event, resolve }) => {
  if (event.url.pathname.startsWith('/api/')) {
    const p = await authenticate(event.request);
    if (!p) return harden(json({ message: 'Not signed in' }, { status: 401 }), true);
    if (!sameOrigin(event.request, event.url)) return harden(json({ message: 'Cross-site request blocked' }, { status: 403 }), true);
    event.locals.p = p;
  }
  return harden(await resolve(event), event.url.pathname.startsWith('/api/'));
};

function harden(res: Response, api: boolean) {
  res.headers.set('x-content-type-options', 'nosniff');
  res.headers.set('referrer-policy', 'same-origin');
  res.headers.set('x-frame-options', 'DENY');
  res.headers.set('permissions-policy', 'camera=(self), microphone=(self), geolocation=()');
  if (api && !res.headers.get('content-type')?.includes('text/event-stream')) res.headers.set('cache-control', 'no-store');
  return res;
}
