import { json, type Handle, type ServerInit } from '@sveltejs/kit';
import { dev } from '$app/environment';
import { assertConfig, config } from '$lib/server/config';
import { migrate, waitForDb } from '$lib/server/db';
import { checkMasterKey } from '$lib/server/crypto';
import { authenticate, bootstrapOwner, sameOrigin } from '$lib/server/auth';
import { recoverInterrupted, interruptAll, shutdown } from '$lib/server/runs';
import { startCodingService, stopCodingService } from '$lib/server/t3service/watch';
import { closeAllStreams } from '$lib/server/bus';

export const init: ServerInit = async () => {
  assertConfig();
  checkMasterKey();
  await waitForDb();
  await migrate();
  await bootstrapOwner();
  await recoverInterrupted();
  await startCodingService();
  // SIGTERM: save running replies as interrupted and end SSE streams right away (they'd otherwise
  // hold adapter-node's request drain open); adapter-node then emits sveltekit:shutdown and we
  // close the pool. Keep SHUTDOWN_TIMEOUT below the container's StopTimeout.
  // (production only: in dev, a SIGTERM listener would keep the Vite server from exiting)
  if (!dev) for (const sig of ['SIGTERM', 'SIGINT'] as const) process.once(sig, () => { closeAllStreams(); void interruptAll(); });
  process.once('sveltekit:shutdown' as never, () => { void stopCodingService().then(() => shutdown()); });
  if (config.authMode === 'dev') console.warn('nook: DEV AUTH: every request is treated as the owner. Never expose this publicly.');
};

export const handle: Handle = async ({ event, resolve }) => {
  if (event.url.pathname.startsWith('/api/')) {
    const p = await authenticate(event.request);
    if (!p) return harden(json({ message: 'Not signed in' }, { status: 401 }), true);
    if (!sameOrigin(event.request, event.url)) return harden(json({ message: 'Cross-site request blocked' }, { status: 403 }), true);
    event.locals.p = p;
  }
  const response = await resolve(event);
  if (['/push-sw.js', '/manifest.webmanifest'].includes(event.url.pathname)) response.headers.set('cache-control', 'no-cache');
  return harden(response, event.url.pathname.startsWith('/api/'));
};

function harden(res: Response, api: boolean) {
  res.headers.set('x-content-type-options', 'nosniff');
  res.headers.set('referrer-policy', 'same-origin');
  res.headers.set('x-frame-options', 'DENY');
  res.headers.set('permissions-policy', 'camera=(self), microphone=(self), geolocation=()');
  if (api && !res.headers.get('content-type')?.includes('text/event-stream')) res.headers.set('cache-control', 'no-store');
  return res;
}
