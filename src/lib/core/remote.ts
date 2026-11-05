/* Client side of the nook server: JSON API + one SSE stream. The UI stays the same; in server mode
 * the chat engine (chat.svelte.ts) sends commands here and applies the events it gets back. */

export interface Session { email: string; workspaceId: string; role: string; authMode: string; server: true }

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** is there a nook server behind this page? (the static demo build has none) */
export async function detectServer(): Promise<Session | 'unauthorized' | null> {
  try {
    const r = await fetch('/api/session', { headers: { accept: 'application/json' }, credentials: 'same-origin' });
    if (r.status === 401) return 'unauthorized';
    if (!r.ok || !r.headers.get('content-type')?.includes('application/json')) return null;
    const j = await r.json();
    return j?.server ? (j as Session) : null;
  } catch {
    return null;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** JSON request; retries network failures (safe: mutations carry request ids or are idempotent) */
export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown; retries?: number; timeoutMs?: number } = {}): Promise<T> {
  const tries = init.retries ?? (init.method && init.method !== 'GET' ? 2 : 1);
  let last: unknown;
  for (let i = 0; i <= tries; i++) {
    try {
      const r = await fetch(path, {
        method: init.method ?? 'GET',
        credentials: 'same-origin',
        headers: init.body !== undefined ? { 'content-type': 'application/json' } : undefined,
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
        signal: init.timeoutMs ? AbortSignal.timeout(init.timeoutMs) : undefined
      });
      if (r.status === 401) { signedOut(); throw new ApiError(401, 'Signed out: reload to sign in again'); }
      if (!r.ok) {
        let msg = `${r.status}`;
        try { msg = (await r.json()).message ?? msg; } catch { /* not json */ }
        throw new ApiError(r.status, msg);
      }
      return (r.status === 204 ? undefined : await r.json()) as T;
    } catch (e) {
      if (e instanceof ApiError) throw e; // the server answered: don't retry
      last = e;
      if (i < tries) await sleep(400 * 2 ** i);
    }
  }
  throw new ApiError(0, `Can't reach the server (${(last as Error)?.message ?? 'network error'})`);
}

let onSignedOut: () => void = () => {};
export const whenSignedOut = (fn: () => void) => (onSignedOut = fn);
function signedOut() { onSignedOut(); }

export type ServerEvent = { type: string; conversationId?: string; [k: string]: unknown };

/** one SSE stream, at most one EventSource at a time. `onHello(boot)` fires on every (re)connect,
 * including the first, so the caller always resyncs from snapshots before trusting live events. */
export function connectEvents(onEvent: (e: ServerEvent) => void, onState: (s: 'live' | 'reconnecting') => void, onHello: (boot: string) => void) {
  let es: EventSource | null = null;
  let closed = false;
  let retry = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const clearTimer = () => { if (timer) { clearTimeout(timer); timer = null; } };
  const open = () => {
    clearTimer();
    if (closed || (es && es.readyState !== EventSource.CLOSED)) return;
    const src = new EventSource('/api/events', { withCredentials: true });
    es = src;
    src.onmessage = (m) => {
      if (src !== es) return; // a replaced source never delivers
      let e: ServerEvent;
      try { e = JSON.parse(m.data); } catch { return; }
      if (e.type === 'hello') { retry = 0; onState('live'); onHello(String(e.boot ?? '')); return; }
      onEvent(e);
    };
    src.onerror = () => {
      if (src !== es) return;
      onState('reconnecting');
      // EventSource retries by itself, but not after a hard failure (e.g. 401 from an expired login)
      if (src.readyState === EventSource.CLOSED) {
        es = null;
        clearTimer();
        timer = setTimeout(open, Math.min(15_000, 1000 * 2 ** retry++));
      }
    };
  };
  open();
  // phones: a backgrounded tab may hold a dead stream; reconnect right away when it comes back
  const vis = () => { if (document.visibilityState === 'visible' && (!es || es.readyState === EventSource.CLOSED)) open(); };
  document.addEventListener('visibilitychange', vis);
  return () => { closed = true; clearTimer(); es?.close(); es = null; document.removeEventListener('visibilitychange', vis); };
}

export const requestId = () => `r_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
