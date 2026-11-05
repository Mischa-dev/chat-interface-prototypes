/** Features observe successful runs without importing the run engine. Failures never fail a run. */
export interface FinishedRun { workspaceId: string; conversationId: string; runId: string; messageId: string }
const listeners = new Map<string, (run: FinishedRun) => Promise<void>>();
export function onRunFinished(key: string, listener: (run: FinishedRun) => Promise<void>) { listeners.set(key, listener); }
export function notifyRunFinished(run: FinishedRun) {
  for (const [key, fn] of listeners) void fn(run).catch(() => console.error(`nook: ${key} completion hook failed`));
}
