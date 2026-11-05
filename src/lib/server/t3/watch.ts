import type { Observation, ThreadState } from './types.js';

export type WatchEventType = 'started' | 'question' | 'approval' | 'completed' | 'failed' | 'interrupted' | 'stale' | 'auth_failed';
export interface WatchEvent {
  type: WatchEventType;
  key: string;
  threadId: string;
  runId: string | null;
  requestId?: string;
  state: ThreadState;
}
export interface WatchCheckpoint {
  threadId: string;
  lastSequence?: number;
  state?: ThreadState;
  /** Persist with wait set/outbox; bounded to the most recent dedupe keys. */
  seenKeys?: string[];
}
export interface WatchOptions {
  debounceMs?: number;
  onChange: (events: WatchEvent[]) => Promise<void> | void;
  /** Called after state has been applied; persist state + cursor together. */
  checkpoint: (checkpoint: WatchCheckpoint) => Promise<void> | void;
  onError?: (threadId: string, error: Error) => void;
}
export interface ThreadObserver {
  observe(threadId: string, options: { afterSequence?: number; state?: ThreadState; signal: AbortSignal }): AsyncIterable<Observation>;
}
export function watchEvents(state: ThreadState): WatchEvent[] {
  const result: WatchEvent[] = [];
  const add = (type: WatchEventType, requestId?: string, runId = state.runId) => result.push({ type,
    key: JSON.stringify([state.threadId, runId, requestId ?? null, type]), threadId: state.threadId, runId, requestId, state });
  if (state.connector === 'stale' || state.connector === 'auth_failed') { add(state.connector); return result; }
  // Replay/snapshot reconciliation MUST finish before wake decisions.
  if (state.connector !== 'live') return result;
  if (['preparing', 'starting', 'running', 'waiting'].includes(state.status) && state.runId) add('started');
  if (['completed', 'failed', 'interrupted'].includes(state.status)) add(state.status as 'completed' | 'failed' | 'interrupted');
  for (const request of state.pending) add(request.kind, request.requestId, request.runId);
  return result;
}
/** No model calls. Engine owns wait policy, durable storage, and an idempotent notification outbox. */
export class WatchManager {
  private watches = new Map<string, { abort: AbortController; done: Promise<void> }>();
  constructor(private client: ThreadObserver, private options: WatchOptions) {}
  async setWatched(checkpoints: WatchCheckpoint[]): Promise<void> {
    const ids = new Set(checkpoints.map(c => c.threadId));
    await Promise.all([...this.watches.keys()].filter(id => !ids.has(id)).map(id => this.unwatch(id)));
    for (const checkpoint of checkpoints) {
      if (this.watches.has(checkpoint.threadId)) continue;
      const abort = new AbortController();
      const done = this.run(checkpoint, abort.signal).catch(() => {
        // Errors are surfaced without leaking provider/transport text.
        this.options.onError?.(checkpoint.threadId, new Error('T3 watch delivery/checkpoint failed; resume from last durable checkpoint'));
      }).finally(() => this.watches.delete(checkpoint.threadId));
      this.watches.set(checkpoint.threadId, { abort, done });
    }
  }
  private async run(checkpoint: WatchCheckpoint, signal: AbortSignal): Promise<void> {
    const failed = new AbortController();
    const observerSignal = AbortSignal.any([signal, failed.signal]);
    const seen = new Set(checkpoint.seenKeys ?? []);
    let current = checkpoint.state;
    const queued = new Map<string, WatchEvent>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delivery = Promise.resolve();
    let deliveryError: unknown;
    const flush = () => {
      clearTimeout(timer); timer = undefined;
      delivery = delivery.then(async () => {
        if (!current || signal.aborted) return;
        const state = current;
        const events = [...queued.values()].filter(e => !seen.has(e.key) &&
          ((e.type !== 'question' && e.type !== 'approval') || state.pending.some(p => p.requestId === e.requestId)) &&
          ((e.type !== 'stale' && e.type !== 'auth_failed') || state.connector === e.type));
        queued.clear();
        if (events.length) await this.options.onChange(events);
        for (const e of events) seen.add(e.key);
        while (seen.size > 2048) seen.delete(seen.values().next().value!);
        await this.options.checkpoint({ threadId: state.threadId, state,
          ...(state.lastSequence === null ? {} : { lastSequence: state.lastSequence }), seenKeys: [...seen] });
      }).catch(error => {
        deliveryError = error;
        failed.abort();
      });
    };
    try {
      for await (const observation of this.client.observe(checkpoint.threadId, {
        afterSequence: checkpoint.lastSequence, state: checkpoint.state, signal: observerSignal
      })) {
        if (deliveryError) throw deliveryError;
        if (observation.type !== 'state') continue;
        current = observation.state;
        for (const event of watchEvents(current)) if (!seen.has(event.key)) queued.set(event.key, event);
        // Fixed coalescing window (not continuously reset by progress traffic).
        if (!timer) timer = setTimeout(flush, this.options.debounceMs ?? 150);
      }
      if (!signal.aborted && !deliveryError) flush();
    } finally {
      clearTimeout(timer); await delivery;
    }
    if (deliveryError) throw deliveryError;
  }
  async unwatch(threadId: string): Promise<void> {
    const watch = this.watches.get(threadId);
    watch?.abort.abort(); await watch?.done;
  }
  async close(): Promise<void> { await Promise.all([...this.watches.keys()].map(id => this.unwatch(id))); }
}
