/* In-process event fan-out per workspace → SSE. Events are notifications; the database stays the
 * source of truth (clients resync from a snapshot after reconnecting). */
export type BusEvent = { type: string; conversationId?: string; [k: string]: unknown };
type Listener = (e: BusEvent) => void;

const subs = new Map<string, Set<Listener>>();

export function subscribe(workspaceId: string, fn: Listener) {
  let s = subs.get(workspaceId);
  if (!s) subs.set(workspaceId, (s = new Set()));
  s.add(fn);
  return () => { s!.delete(fn); if (!s!.size) subs.delete(workspaceId); };
}

export function publish(workspaceId: string, e: BusEvent) {
  for (const fn of subs.get(workspaceId) ?? []) {
    try { fn(e); } catch { /* a broken listener never breaks a run */ }
  }
}
