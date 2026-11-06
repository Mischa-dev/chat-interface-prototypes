import type { JsonRecord, LaunchInput, LaunchResult, McpSession, ObserveOptions, PendingRequest, SendInput, SendResult, Snapshot, T3Config, T3Runtime, WaitInput, WaitResult } from './types.js';
import { connectMcp, endpoint, rest, RpcSocket, safeError, T3Error } from './transport.js';
import { isRecord, normalizeSnapshot, parseSnapshot } from './state.js';
import { observeThread } from './observer.js';

export class T3Client {
  private session?: Promise<McpSession>;
  private closed = false;
  private observers = new AbortController();
  readonly config: T3Config;
  readonly runtime: T3Runtime;
  constructor(config: T3Config, runtime: T3Runtime = {}) {
    endpoint(config.baseUrl, '/mcp');
    for (const value of Object.values(config)) if (typeof value === 'number' && (!Number.isFinite(value) || value <= 0)) throw new T3Error('protocol', 'T3 timeouts must be positive finite numbers');
    if (!config.mcpToken.trim() || !config.observeToken.trim()) throw new T3Error('auth', 'Both T3 credential audiences are required');
    if ((config.staleAfterMs ?? 45000) <= (config.heartbeatMs ?? 15000)) throw new T3Error('protocol', 'staleAfterMs must exceed heartbeatMs');
    this.config = { ...config }; this.runtime = runtime;
  }
  private async call<T>(name: string, args: object, timeout = this.config.requestTimeoutMs ?? 15000, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted();
    if (this.closed) throw new T3Error('closed', 'T3 client closed');
    const session = this.session ??= (this.runtime.connectMcp ?? connectMcp)(this.config);
    try {
      const c = await session;
      signal?.throwIfAborted();
      const value = await c.callTool({ name, arguments: args as JsonRecord }, { timeout, signal });
      if (!isRecord(value) || value.isError) throw new T3Error('tool', 'T3 MCP tool rejected the operation');
      let data = value.structuredContent;
      if (data === undefined && Array.isArray(value.content)) {
        const part = value.content.find(p => isRecord(p) && p.type === 'text');
        if (isRecord(part) && typeof part.text === 'string') {
          try { data = JSON.parse(part.text); } catch { throw new T3Error('protocol', 'T3 MCP returned invalid JSON'); }
        }
      }
      if (!isRecord(data)) throw new T3Error('protocol', 'T3 MCP returned no structured result');
      return data as T;
    } catch (error) {
      // Mutations are never implicitly retried. Caller reconciles an ambiguous outcome.
      const safe = safeError(error);
      if (safe.code !== 'tool' && safe.code !== 'protocol') {
        if (this.session === session) this.session = undefined;
        void session.then(c => c.close()).catch(() => {});
      }
      throw safe;
    }
  }
  async launch(input: LaunchInput): Promise<LaunchResult> {
    if (!input.clientRequestId) throw new T3Error('protocol', 'Persist clientRequestId and credential identity before launch');
    const result = await this.call<Omit<LaunchResult, 'clientRequestId'>>('t3_thread_launch', input);
    return { ...result, clientRequestId: input.clientRequestId };
  }
  send(input: SendInput): Promise<SendResult> {
    if (!input.clientRequestId) throw new T3Error('protocol', 'A persisted clientRequestId is required');
    return this.call('t3_thread_send', input);
  }
  /** Bounded metadata/text only; these positions are NOT revision cursors. */
  read(threadId: string, options: { limit?: number; runLimit?: number; maxCharsPerItem?: number; afterPosition?: number; view?: 'messages' | 'activity' } = {}): Promise<{
    thread: JsonRecord & { threadId: string; activeRunId: string | null; latestRunId: string | null; status: string };
    recentRuns: JsonRecord[]; items: JsonRecord[]; nextPosition: number | null; hasMore: boolean;
  }> {
    const bound = (v: number | undefined, fallback: number, max: number) => Math.min(max, Math.max(1, Math.floor(v ?? fallback)));
    return this.call('t3_thread_read', { ...options, threadId, limit: bound(options.limit, 10, 100),
      runLimit: bound(options.runLimit, 5, 50), maxCharsPerItem: bound(options.maxCharsPerItem, 2000, 50000) });
  }
  async snapshot(threadId: string, signal?: AbortSignal): Promise<Snapshot> {
    return parseSnapshot(await rest(this.config, this.runtime, `/api/orchestration/threads/${encodeURIComponent(threadId)}/bounded`, 'GET', signal), threadId);
  }
  async state(threadId: string, signal?: AbortSignal) { return normalizeSnapshot(await this.snapshot(threadId, signal)); }
  wait(input: WaitInput): Promise<WaitResult> {
    if (!Number.isFinite(input.timeoutMs) || input.timeoutMs < 0 || input.timeoutMs > 60000) throw new T3Error('protocol', 'Use a bounded wait timeout from 0 to 60000 ms');
    return this.call('t3_thread_wait', input, Math.max(this.config.requestTimeoutMs ?? 15000, input.timeoutMs + 5000));
  }
  interrupt(input: { threadId: string; runId: string; clientRequestId: string; reason?: string }): Promise<{ threadId: string; runId: string | null; status: string }> {
    if (!input.runId || !input.clientRequestId) throw new T3Error('protocol', 'Exact runId and persisted clientRequestId are required');
    return this.call('t3_thread_interrupt', input);
  }
  /** Includes approvals, unlike the MCP question-only list. */
  async listPendingRequests(threadId: string, signal?: AbortSignal): Promise<PendingRequest[]> { return (await this.state(threadId, signal)).pending; }
  readQuestion(threadId: string, requestId: string, signal?: AbortSignal): Promise<{ requestId: string; questions: import('./types.js').Question[]; [key: string]: unknown }> {
    return this.call('t3_pending_request', { action: 'read', threadId, requestId }, undefined, signal);
  }
  respondQuestion(input: { threadId: string; requestId: string; answers: Record<string, unknown> }, signal?: AbortSignal): Promise<{ sequence: number }> {
    return this.call('t3_pending_request', { action: 'respond', ...input }, undefined, signal);
  }
  async respondApproval(input: { threadId: string; requestId: string; commandId: string; decision: 'accept' | 'decline' }): Promise<{ sequence: number }> {
    if (!input.commandId) throw new T3Error('protocol', 'A persisted approval commandId is required');
    const rpc = await RpcSocket.open(this.config, this.runtime);
    try {
      const result = await rpc.command({ type: 'runtime-request.respond', ...input }, this.config.requestTimeoutMs ?? 15000);
      if (!isRecord(result) || !Number.isSafeInteger(result.sequence)) throw new T3Error('protocol', 'Invalid T3 approval response');
      return { sequence: Number(result.sequence) };
    } finally { rpc.close(); }
  }
  observe(threadId: string, options: ObserveOptions = {}) {
    if (this.closed) throw new T3Error('closed', 'T3 client closed');
    return observeThread(this, threadId, { ...options, signal: AbortSignal.any([this.observers.signal, ...(options.signal ? [options.signal] : [])]) });
  }
  async close(): Promise<void> {
    this.closed = true; this.observers.abort();
    const session = this.session; this.session = undefined;
    await session?.then(c => c.close()).catch(() => {});
  }
}
