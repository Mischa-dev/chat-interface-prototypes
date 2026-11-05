/* In-process event fan-out per workspace → SSE. Every event gets a per-workspace sequence number;
 * snapshots record the sequence they were read at, so a client can drop events already contained
 * in a snapshot and apply only newer ones (docs/PLAN-v3.md §8). The database stays the source of
 * truth: after any reconnect the client resyncs from snapshots. */
import { randomUUID } from 'node:crypto';

export type BusEvent = { type: string; conversationId?: string; seq?: number; [k: string]: unknown };
type Listener = (e: BusEvent) => void;

/** identifies this server process: sequences restart when it does */
export const BOOT = randomUUID().slice(0, 8);
const MAX_STREAMS_PER_WORKSPACE = 24;

const subs = new Map<string, Set<Listener>>();
const seqs = new Map<string, number>();

export const currentSeq = (workspaceId: string) => seqs.get(workspaceId) ?? 0;

/** open SSE streams' close functions: shutdown ends them so the adapter can finish draining */
const streams = new Set<() => void>();
export const trackStream = (close: () => void) => { streams.add(close); return () => streams.delete(close); };
export const closeAllStreams = () => { for (const c of [...streams]) c(); };

/** returns null when the workspace already has too many open streams */
export function subscribe(workspaceId: string, fn: Listener) {
  let s = subs.get(workspaceId);
  if (!s) subs.set(workspaceId, (s = new Set()));
  if (s.size >= MAX_STREAMS_PER_WORKSPACE) return null;
  s.add(fn);
  return () => { s!.delete(fn); if (!s!.size) subs.delete(workspaceId); };
}

export function publish(workspaceId: string, e: BusEvent) {
  const seq = currentSeq(workspaceId) + 1;
  seqs.set(workspaceId, seq);
  const ev = { ...e, seq };
  for (const fn of subs.get(workspaceId) ?? []) {
    try { fn(ev); } catch { /* a broken listener never breaks a run */ }
  }
}
