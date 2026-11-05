import type { T3Client } from './client.js';
import type { Observation, ObserveOptions } from './types.js';
import { emptyState, isRecord, normalizeSnapshot, parseSnapshot } from './state.js';
import { RpcSocket, safeError, T3Error } from './transport.js';

async function pause(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return;
  await new Promise<void>(resolve => {
    const done = () => { clearTimeout(timer); signal?.removeEventListener('abort', done); resolve(); };
    const timer = setTimeout(done, ms); signal?.addEventListener('abort', done, { once: true });
  });
}
/** Snapshot invalidation strategy: never apply a guessed projection reducer. */
export async function* observeThread(client: T3Client, threadId: string, options: ObserveOptions): AsyncGenerator<Observation> {
  const { config, runtime } = client;
  const heartbeat = config.heartbeatMs ?? 15000;
  const staleAfter = config.staleAfterMs ?? 45000;
  const minBackoff = config.reconnectMinMs ?? 500;
  const maxBackoff = config.reconnectMaxMs ?? 30000;
  if (options.afterSequence !== undefined && (!Number.isSafeInteger(options.afterSequence) || options.afterSequence < 0)) throw new T3Error('protocol', 'Invalid T3 sequence cursor');
  let state = options.state ?? emptyState(threadId);
  if (state.threadId !== threadId) throw new T3Error('protocol', 'Observer state belongs to another thread');
  let cursor = options.afterSequence ?? state.lastSequence ?? undefined;
  let backoff = minBackoff;
  const signal = options.signal;
  while (!signal?.aborted) {
    let rpc: RpcSocket | undefined;
    try {
      state = { ...state, connector: 'reconnecting' };
      yield { type: 'state', state };
      rpc = await RpcSocket.open(config, runtime, signal);
      const subscription = rpc.request('orchestration.subscribeThread', { threadId, ...(cursor === undefined ? {} : { afterSequence: cursor }), requestCompletionMarker: true, acceptBoundedSnapshot: true });
      let synchronized = false;
      let dirty = false;
      let nextRefresh = Infinity;
      let nextPing = Date.now() + heartbeat;
      const connectedAt = Date.now();
      while (!signal?.aborted) {
        const frame = await rpc.next(Math.max(1, Math.min(nextPing, nextRefresh) - Date.now()), signal);
        if (signal?.aborted) return;
        if (frame?._tag === 'Exit' && frame.requestId === subscription) throw new T3Error('protocol', 'T3 subscription ended; resynchronization required');
        if (frame?._tag === 'Chunk' && frame.requestId === subscription) {
          if (!Array.isArray(frame.values)) throw new T3Error('protocol', 'Invalid T3 stream chunk');
          for (const value of frame.values) {
            if (!isRecord(value)) throw new T3Error('protocol', 'Invalid T3 stream value');
            if (value.kind === 'snapshot') {
              const snapshot = parseSnapshot(value, threadId);
              // A fallback snapshot replaces even an impossible future cursor.
              state = normalizeSnapshot(snapshot, synchronized ? 'live' : 'reconnecting');
              cursor = snapshot.snapshotSequence;
              yield { type: 'state', state, snapshot };
            } else if (value.kind === 'event') {
              if (!Number.isSafeInteger(value.sequence) || !isRecord(value.event)) throw new T3Error('protocol', 'Invalid sequenced T3 event');
              if (value.event.threadId !== threadId) throw new T3Error('protocol', 'T3 event belongs to another thread');
              // Sequence gaps are normal. Events <= applied snapshot cursor were already reconciled.
              if (cursor !== undefined && Number(value.sequence) <= cursor) continue;
              yield { type: 'event', sequence: Number(value.sequence), event: value.event };
              dirty = true;
              const urgent = ['runtime-request.updated', 'run.updated'].includes(String(value.event.type));
              nextRefresh = Math.min(nextRefresh, Date.now() + (urgent ? 0 : config.refreshDebounceMs ?? 100));
            } else if (value.kind === 'synchronized') {
              synchronized = true; dirty = true; nextRefresh = 0;
            } else {
              // Future event kinds invalidate the projection too.
              dirty = true; nextRefresh = 0;
            }
          }
        }
        if (dirty && Date.now() >= nextRefresh) {
          const snapshot = await client.snapshot(threadId, signal);
          if (cursor !== undefined && snapshot.snapshotSequence < cursor) throw new T3Error('protocol', 'T3 snapshot regressed behind applied cursor');
          state = normalizeSnapshot(snapshot, synchronized ? 'live' : 'reconnecting');
          cursor = snapshot.snapshotSequence; dirty = false; nextRefresh = Infinity;
          yield { type: 'state', state, snapshot };
          if (synchronized) { backoff = minBackoff; yield { type: 'synchronized', threadId, lastSequence: state.lastSequence }; }
        }
        if (Date.now() >= nextPing) {
          if (Date.now() - rpc.lastResponseAt >= staleAfter || (!synchronized && Date.now() - connectedAt >= staleAfter)) {
            state = { ...state, connector: 'stale' }; yield { type: 'state', state };
            throw new T3Error('timeout', 'T3 observer heartbeat/synchronization deadline exceeded');
          }
          rpc.ping(); nextPing = Date.now() + heartbeat;
        }
      }
    } catch (error) {
      if (signal?.aborted) return;
      const e = safeError(error);
      if (e.code === 'auth') {
        state = { ...state, connector: 'auth_failed' }; yield { type: 'state', state }; return;
      }
      const expired = !state.lastSyncAt || Date.now() - Date.parse(state.lastSyncAt) >= staleAfter;
      state = { ...state, connector: expired ? 'stale' : 'reconnecting' };
      yield { type: 'state', state };
    } finally { rpc?.close(); }
    await pause(Math.min(maxBackoff, backoff) * (0.8 + Math.random() * 0.4), signal);
    backoff = Math.min(maxBackoff, backoff * 2);
  }
}
