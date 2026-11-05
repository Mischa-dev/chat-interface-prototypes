/* One SSE stream per signed-in device. Notifications only: on every (re)connect the client resyncs
 * from snapshots (each carries the sequence it was read at), so a dropped stream never loses saved
 * state. Slow clients are cut off (they reconnect and resync) instead of buffering without bound. */
import { json } from '@sveltejs/kit';
import { subscribe, BOOT, type BusEvent } from '$lib/server/bus';

export const GET = ({ locals, request }) => {
  const enc = new TextEncoder();
  let cleanup = () => {};
  let refused = false;
  const stream = new ReadableStream<Uint8Array>(
    {
      start(ctrl) {
        let closed = false;
        const close = () => { if (closed) return; closed = true; cleanup(); try { ctrl.close(); } catch { /* already closed */ } };
        const write = (s: string) => {
          if (closed) return;
          if ((ctrl.desiredSize ?? 0) < -256) return close(); // client fell too far behind
          try { ctrl.enqueue(enc.encode(s)); } catch { close(); }
        };
        const send = (e: BusEvent) => write(`data: ${JSON.stringify(e)}\n\n`);
        const unsub = subscribe(locals.p.workspaceId, send);
        if (!unsub) { refused = true; return; }
        write('retry: 2000\n\n');
        send({ type: 'hello', boot: BOOT, at: Date.now() });
        const hb = setInterval(() => write(': ping\n\n'), 15_000);
        // auth is checked when the stream opens, so streams don't outlive it: close at the login's
        // expiry (or after 10 min at most) and let the browser reconnect, which re-authenticates
        const life = Math.max(5_000, Math.min(10 * 60_000, (locals.p.expiresAt ?? Infinity) - Date.now()));
        const expire = setTimeout(close, life);
        cleanup = () => { unsub(); clearInterval(hb); clearTimeout(expire); };
        request.signal.addEventListener('abort', close, { once: true });
      },
      cancel() { cleanup(); }
    },
    { highWaterMark: 64 }
  );
  if (refused) return json({ message: 'Too many open connections' }, { status: 429 });
  return new Response(stream, {
    headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no' }
  });
};
