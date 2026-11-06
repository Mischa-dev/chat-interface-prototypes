import type { JsonRecord, McpSession, T3Config, T3Runtime } from './types.js';

export class T3Error extends Error {
  constructor(public readonly code: 'auth' | 'http' | 'network' | 'timeout' | 'protocol' | 'tool' | 'dependency' | 'closed',
    message: string, public readonly status?: number) {
    super(message); this.name = 'T3Error';
  }
}
export function endpoint(base: string, path: string): URL {
  const url = new URL(base);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash ||
    (url.pathname !== '/' && url.pathname !== '')) throw new T3Error('protocol', 'T3 baseUrl must be an HTTP(S) origin without credentials');
  return new URL(path, url);
}
export async function connectMcp(config: T3Config): Promise<McpSession> {
  // Variable imports deliberately defer resolution; no silent fallback to a hand-written MCP protocol.
  const clientModule = '@modelcontextprotocol/sdk/client/index.js';
  const transportModule = '@modelcontextprotocol/sdk/client/streamableHttp.js';
  let modules;
  try { modules = await Promise.all([import(/* @vite-ignore */ clientModule), import(/* @vite-ignore */ transportModule)]); }
  catch { throw new T3Error('dependency', 'Install @modelcontextprotocol/sdk@1.32.2 in nook to enable T3 MCP'); }
  const client = new modules[0].Client({ name: 'nook-t3-connector', version: '1.0.0' });
  const transport = new modules[1].StreamableHTTPClientTransport(endpoint(config.baseUrl, '/mcp'), {
    requestInit: { headers: { Authorization: `Bearer ${config.mcpToken}` }, redirect: 'error' },
    fetch: (url: string | URL | Request, init?: RequestInit) => fetch(url, {
      ...init, signal: init?.signal ?? AbortSignal.timeout(config.requestTimeoutMs ?? 15000)
    })
  });
  try { await client.connect(transport, { timeout: config.connectTimeoutMs ?? 10000 }); }
  catch (error) {
    await client.close().catch(() => {});
    throw safeError(error);
  }
  return {
    callTool: (input, options) => client.callTool(input, undefined, { timeout: options.timeout, signal: options.signal }),
    close: () => client.close()
  };
}
export function safeError(error: unknown): T3Error {
  if (error instanceof T3Error) return error;
  const e = error as { code?: unknown; status?: unknown; name?: unknown } | null;
  const status = typeof e?.status === 'number' ? e.status : typeof e?.code === 'number' ? e.code : undefined;
  // Never copy underlying messages/stacks: SDK/ws errors may contain bearer headers or ticket URLs.
  if (status === 401 || status === 403) return new T3Error('auth', 'T3 authentication/authorization failed', status);
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return new T3Error('timeout', 'T3 request timed out or was aborted');
  return new T3Error('network', 'T3 transport failed (details suppressed)');
}
export async function rest(config: T3Config, runtime: T3Runtime, path: string, method = 'GET', signal?: AbortSignal): Promise<unknown> {
  try {
    const response = await (runtime.fetch ?? fetch)(endpoint(config.baseUrl, path), {
      method, redirect: 'error', headers: { Authorization: `Bearer ${config.observeToken}`, 'x-t3-orchestration-protocol': '2', Accept: 'application/json' },
      signal: AbortSignal.any([AbortSignal.timeout(config.requestTimeoutMs ?? 15000), ...(signal ? [signal] : [])])
    });
    if (response.status === 401 || response.status === 403) throw new T3Error('auth', 'T3 authentication/authorization failed', response.status);
    if (!response.ok) throw new T3Error('http', 'T3 HTTP request failed', response.status);
    if (!response.headers.get('content-type')?.includes('application/json')) throw new T3Error('protocol', 'Expected T3 JSON response');
    return await response.json();
  } catch (error) { throw safeError(error); }
}

/** Minimal Effect RPC JSON connection; a new one-use ticket for every connection. */
export class RpcSocket {
  private socket: WebSocket;
  private counter = 0;
  private inbox: JsonRecord[] = [];
  private wake?: () => void;
  private ended = false;
  private pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: T3Error) => void; timer: ReturnType<typeof setTimeout> }>();
  lastResponseAt = Date.now();
  private constructor(socket: WebSocket) {
    this.socket = socket;
    socket.addEventListener('message', e => {
      try {
        if (typeof e.data !== 'string') throw new Error();
        const data: unknown = JSON.parse(e.data);
        for (const value of Array.isArray(data) ? data : [data]) {
          if (!value || typeof value !== 'object') throw new Error();
          const frame = value as JsonRecord;
          this.lastResponseAt = Date.now();
          if (frame._tag === 'Ping') { this.send({ _tag: 'Pong' }); continue; }
          if (frame._tag === 'Pong') continue;
          if (frame._tag === 'Chunk') this.send({ _tag: 'Ack', requestId: frame.requestId });
          const pending = this.pending.get(String(frame.requestId));
          if (frame._tag === 'Exit' && pending) {
            clearTimeout(pending.timer); this.pending.delete(String(frame.requestId));
            const exit = frame.exit as JsonRecord;
            if (exit?._tag === 'Success') pending.resolve(exit.value);
            else pending.reject(new T3Error('tool', 'T3 websocket command rejected'));
          } else {
            if (this.inbox.length >= 4096) throw new Error(); // Resync instead of unbounded buffering.
            this.inbox.push(frame); this.wake?.();
          }
        }
      } catch { this.close(); }
    });
    socket.addEventListener('close', () => this.finish());
    socket.addEventListener('error', () => this.finish());
  }
  static async open(config: T3Config, runtime: T3Runtime, signal?: AbortSignal): Promise<RpcSocket> {
    const data = await rest(config, runtime, '/api/auth/websocket-ticket/rpc', 'POST', signal) as { ticket?: unknown };
    if (typeof data?.ticket !== 'string') throw new T3Error('protocol', 'T3 websocket ticket missing');
    const url = endpoint(config.baseUrl, '/ws'); url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.searchParams.set('orchestrationProtocol', '2'); url.searchParams.set('wsTicket', data.ticket);
    let socket: WebSocket;
    try { socket = runtime.webSocket ? runtime.webSocket(url) : new WebSocket(url); }
    catch { throw new T3Error('network', 'T3 websocket construction failed'); }
    const rpc = new RpcSocket(socket);
    try {
      await new Promise<void>((resolve, reject) => {
        const cleanup = () => { clearTimeout(timer); socket.removeEventListener('open', open); socket.removeEventListener('error', fail); socket.removeEventListener('close', fail); signal?.removeEventListener('abort', fail); };
        const open = () => { cleanup(); resolve(); };
        const fail = () => { cleanup(); reject(new T3Error('network', 'T3 websocket connection failed')); };
        const timer = setTimeout(fail, config.connectTimeoutMs ?? 10000);
        socket.addEventListener('open', open); socket.addEventListener('error', fail); socket.addEventListener('close', fail);
        signal?.addEventListener('abort', fail, { once: true });
        if (signal?.aborted) fail();
      });
      return rpc;
    } catch (error) { rpc.close(); throw safeError(error); }
  }
  private send(frame: JsonRecord): void {
    try { this.socket.send(JSON.stringify(frame)); } catch { throw new T3Error('network', 'T3 websocket send failed'); }
  }
  request(tag: string, payload: unknown): string {
    const id = String(++this.counter);
    this.send({ _tag: 'Request', id, tag, payload, headers: [] }); return id;
  }
  command(payload: JsonRecord, timeoutMs: number): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const id = String(this.counter + 1);
      const timer = setTimeout(() => { this.pending.delete(id); reject(new T3Error('timeout', 'T3 websocket command timed out; outcome ambiguous')); }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try { this.request('orchestration.dispatchCommand', payload); }
      catch (error) { clearTimeout(timer); this.pending.delete(id); reject(safeError(error)); }
    });
  }
  ping(): void { this.send({ _tag: 'Ping' }); }
  async next(timeoutMs: number, signal?: AbortSignal): Promise<JsonRecord | null> {
    if (!this.inbox.length && !this.ended && !signal?.aborted) {
      await new Promise<void>(resolve => {
        const done = () => { clearTimeout(timer); signal?.removeEventListener('abort', done); this.wake = undefined; resolve(); };
        const timer = setTimeout(done, timeoutMs); this.wake = done;
        signal?.addEventListener('abort', done, { once: true });
      });
    }
    if (this.inbox.length) return this.inbox.shift()!;
    if (this.ended) throw new T3Error('network', 'T3 websocket disconnected');
    return null;
  }
  private finish(): void {
    this.ended = true; this.wake?.();
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new T3Error('network', 'T3 websocket closed; command outcome ambiguous')); }
    this.pending.clear();
  }
  close(): void { this.finish(); try { this.socket.close(); } catch { /* Never expose ticket URLs. */ } }
}
