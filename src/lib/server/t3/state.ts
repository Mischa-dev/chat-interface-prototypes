import type { ConnectorStatus, JsonRecord, PendingRequest, Snapshot, ThreadState, ThreadStatus } from './types.js';
import { T3Error } from './transport.js';

export function isRecord(value: unknown): value is JsonRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
export function parseSnapshot(value: unknown, threadId: string): Snapshot {
  if (!isRecord(value) || !Number.isSafeInteger(value.snapshotSequence) || Number(value.snapshotSequence) < 0 ||
    !isRecord(value.projection) || !isRecord(value.projection.thread) || value.projection.thread.id !== threadId ||
    !['runs', 'runtimeRequests', 'turnItems'].every(k => Array.isArray(value.projection && (value.projection as JsonRecord)[k]))) {
    throw new T3Error('protocol', 'Invalid T3 bounded snapshot');
  }
  return value as unknown as Snapshot;
}
export function emptyState(threadId: string): ThreadState {
  return { threadId, runId: null, status: 'idle', rawStatus: 'idle', pending: [], lastSequence: null,
    lastSyncAt: null, connector: 'reconnecting' };
}
export function normalizeSnapshot(snapshot: Snapshot, connector: ConnectorStatus = 'live'): ThreadState {
  const p = snapshot.projection;
  const run = [...p.runs].sort((a, b) => b.ordinal - a.ordinal)[0];
  const rawStatus = run?.status ?? 'idle';
  // These mappings retain rawStatus; cancellation is NOT a completed run.
  const mapped = rawStatus === 'queued' ? 'preparing' :
    rawStatus === 'cancelled' ? 'interrupted' : rawStatus === 'rolled_back' ? 'failed' : rawStatus;
  const allowed = ['idle', 'preparing', 'starting', 'running', 'waiting', 'completed', 'failed', 'interrupted'];
  if (!allowed.includes(mapped)) throw new T3Error('protocol', 'Unsupported T3 run status');
  const pending: PendingRequest[] = p.runtimeRequests.filter(r => r.status === 'pending').map(r => {
    const item = p.turnItems.find(i => i.requestId === r.id);
    return {
      requestId: r.id, runId: typeof item?.runId === 'string' ? item.runId : run?.id ?? null,
      kind: r.kind === 'user_input' ? 'question' : 'approval',
      ...(Array.isArray(item?.questions) ? { questions: item.questions as PendingRequest['questions'] } : {}),
      ...(typeof item?.prompt === 'string' ? { prompt: item.prompt } : {}),
      ...(isRecord(r.responseCapability) ? { responseCapability: r.responseCapability as PendingRequest['responseCapability'] } : {}),
      raw: r
    };
  });
  return { threadId: p.thread.id, runId: run?.id ?? null, status: mapped as ThreadStatus, rawStatus, pending,
    lastSequence: snapshot.snapshotSequence, lastSyncAt: new Date().toISOString(), connector };
}
