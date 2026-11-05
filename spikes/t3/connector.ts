/** Proposed nook boundary, grounded in this spike; not an implemented connector. */
export type RunStatus = 'preparing' | 'queued' | 'starting' | 'running' | 'waiting'
  | 'completed' | 'interrupted' | 'failed' | 'cancelled' | 'rolled_back';
export type ModelSelection = {
  provider: string;
  model: string;
  options?: {id: string; value: string | boolean}[];
};
export type ThreadRef = {
  environmentId: string;
  threadId: string;
  link: string;
  projectId: string;
};
export type RunRef = ThreadRef & {runId: string | null; status: RunStatus | null};
export type PendingRequest = {
  requestId: string;
  kind: 'question' | 'approval';
  responseCapability: 'live' | 'message' | 'not_resumable';
  raw: unknown; // Preserve questions, approval command, provider refs, arguments.
};
export type ThreadSnapshot = {
  ref: ThreadRef;
  snapshotSequence?: number; // REST/websocket; MCP read has position instead.
  status: RunStatus | 'idle';
  activeRunId: string | null;
  recentRuns: {runId: string; status: RunStatus}[];
  requests: PendingRequest[];
  raw: unknown;
};
export type Observation =
  | {type: 'snapshot'; snapshotSequence: number; raw: unknown}
  | {type: 'event'; sequence: number; event: unknown}
  | {type: 'synchronized'} // Caught up with feed, NOT task complete.
  | {type: 'connection'; status: 'connected' | 'disconnected' | 'stale' | 'auth_required'; at: string};
export interface T3Connector {
  launch(input: {
    clientRequestId: string; // Persist BEFORE issuing; bound to credential session.
    projectId: string;
    title: string;
    message?: string;
    modelSelection: ModelSelection;
    runtimeMode: 'approval-required'; // Only CLI-created MCP ceiling proved here.
    interactionMode?: 'default' | 'plan';
    workspaceStrategy: {type: 'root'}; // Other strategies advertised, untested.
  }): Promise<RunRef>;
  send(input: ThreadRef & {
    clientRequestId: string;
    message: string;
    mode?: 'auto' | 'queue' | 'steer' | 'restart';
  }): Promise<RunRef & {messageId: string; delivery: string}>;
  read(ref: ThreadRef): Promise<ThreadSnapshot>;
  observe(ref: ThreadRef, options?: {
    afterSequence?: number;
    signal?: AbortSignal;
  }): AsyncIterable<Observation>; // New ticket each connection; snapshot may replace replay.
  cancel(ref: ThreadRef, options: {
    clientRequestId: string;
    runId?: string; // Prefer exact run to avoid interrupting a newer turn.
    reason?: string;
  }): Promise<{runId: string | null; status: string}>; // Request acceptance != stop complete.
  respond(ref: ThreadRef, input:
    | {kind: 'question'; requestId: string; answers: Record<string, unknown>}
    | {kind: 'approval'; commandId: string; requestId: string; decision: 'accept' | 'decline'}
  ): Promise<{sequence: number}>; // Question: MCP; approval: ordinary-token websocket.
  wait(ref: ThreadRef, input: {
    runId?: string;
    timeoutMs: number;
    untilDelegatedWorkSettled?: boolean; // Advertised/source-backed; live child case unverified.
  }): Promise<{
    runId: string | null;
    status: RunStatus | 'idle';
    timedOut: boolean;
    resultRun?: {runId: string; status: RunStatus};
  }>;
}
