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
export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown; retries?: number } = {}): Promise<T> {
  const tries = init.retries ?? (init.method && init.method !== 'GET' ? 2 : 1);
  let last: unknown;
  for (let i = 0; i <= tries; i++) {
    try {
      const r = await fetch(path, {
        method: init.method ?? 'GET',
        credentials: 'same-origin',
        headers: init.body !== undefined ? { 'content-type': 'application/json' } : undefined,
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined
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

/** one SSE stream; `onOpen(reconnected)` lets the caller resync from a snapshot */
export function connectEvents(onEvent: (e: ServerEvent) => void, onState: (s: 'live' | 'reconnecting') => void, onOpen: (reconnected: boolean) => void) {
  let es: EventSource | null = null;
  let opened = false;
  let closed = false;
  let retry = 0;
  const open = () => {
    if (closed) return;
    es = new EventSource('/api/events', { withCredentials: true });
    es.onmessage = (m) => {
      let e: ServerEvent;
      try { e = JSON.parse(m.data); } catch { return; }
      if (e.type === 'hello') { retry = 0; onState('live'); onOpen(opened); opened = true; return; }
      onEvent(e);
    };
    es.onerror = () => {
      onState('reconnecting');
      // EventSource retries by itself, but not after a hard failure (e.g. 401 from an expired login)
      if (es?.readyState === EventSource.CLOSED) {
        es = null;
        setTimeout(open, Math.min(15_000, 1000 * 2 ** retry++));
      }
    };
  };
  open();
  // phones: a backgrounded tab may hold a dead stream; reconnect when it comes back
  const vis = () => { if (document.visibilityState === 'visible' && (!es || es.readyState === EventSource.CLOSED)) open(); };
  document.addEventListener('visibilitychange', vis);
  return () => { closed = true; es?.close(); document.removeEventListener('visibilitychange', vis); };
}

export const requestId = () => `r_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
