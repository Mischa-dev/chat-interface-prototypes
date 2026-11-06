/** Pinned to the T3 0.1.6 orchestration protocol 2 spike. */
export type RunStatus = 'preparing' | 'queued' | 'starting' | 'running' | 'waiting' |
  'completed' | 'failed' | 'interrupted' | 'cancelled' | 'rolled_back';
export type ThreadStatus = Exclude<RunStatus, 'queued' | 'cancelled' | 'rolled_back'> | 'idle';
export type ConnectorStatus = 'live' | 'reconnecting' | 'stale' | 'auth_failed';
export type JsonRecord = Record<string, unknown>;
export interface Question {
  id: string;
  question: string;
  header?: string;
  options?: { label: string; description?: string }[];
  multiSelect?: boolean;
}
export interface PendingRequest {
  requestId: string;
  runId: string | null;
  kind: 'question' | 'approval';
  questions?: Question[];
  prompt?: string;
  responseCapability?: { type: string; [key: string]: unknown };
  raw: JsonRecord;
}
export interface ThreadState {
  threadId: string;
  runId: string | null;
  status: ThreadStatus;
  /** Preserve statuses outside the deliberately small normalized vocabulary. */
  rawStatus: string;
  pending: PendingRequest[];
  lastSequence: number | null;
  lastSyncAt: string | null;
  connector: ConnectorStatus;
}
export interface Snapshot {
  snapshotSequence: number;
  projection: {
    thread: JsonRecord & { id: string };
    runs: (JsonRecord & { id: string; ordinal: number; status: RunStatus })[];
    runtimeRequests: (JsonRecord & { id: string; kind: string; status: string })[];
    turnItems: JsonRecord[];
    [key: string]: unknown;
  };
  hasMoreHistory?: boolean;
  historyCursor?: string | null;
  [key: string]: unknown;
}
export interface ModelSelection {
  provider: string;
  model: string;
  options?: { id: string; value: string | boolean }[];
}
export interface LaunchInput {
  projectId: string;
  title: string;
  message?: string;
  modelSelection: ModelSelection;
  clientRequestId: string;
  runtimeMode: 'approval-required';
  interactionMode?: 'default' | 'plan';
  workspaceStrategy: { type: 'root' };
}
export interface LaunchResult {
  threadId: string;
  projectId: string;
  link?: string | null;
  runId: string | null;
  status: RunStatus | null;
  modelSelection: ModelSelection;
  clientRequestId: string;
}
export interface SendInput {
  threadId: string;
  message: string;
  clientRequestId: string;
  mode?: 'auto' | 'queue' | 'steer' | 'restart';
}
export interface SendResult {
  threadId: string;
  runId: string;
  link?: string | null;
  messageId: string;
  status: RunStatus;
  delivery: 'started' | 'queued' | 'steered' | 'restarted';
}
export interface WaitInput {
  threadId: string;
  runId?: string;
  timeoutMs: number;
  untilDelegatedWorkSettled?: boolean;
}
export interface WaitResult {
  threadId: string;
  runId: string | null;
  status: RunStatus | 'idle';
  timedOut: boolean;
  resultRun?: { runId: string; status: RunStatus } | null;
}
export interface McpSession {
  callTool(input: { name: string; arguments: JsonRecord }, options: { timeout: number; signal?: AbortSignal }): Promise<unknown>;
  close(): Promise<void>;
}
export interface T3Config {
  baseUrl: string;
  mcpToken: string;
  observeToken: string;
  requestTimeoutMs?: number;
  connectTimeoutMs?: number;
  heartbeatMs?: number;
  staleAfterMs?: number;
  reconnectMinMs?: number;
  reconnectMaxMs?: number;
  refreshDebounceMs?: number;
}
export interface T3Runtime {
  /** Optional seam for tests/hosts; default uses the official MCP SDK. */
  connectMcp?: (config: T3Config) => Promise<McpSession>;
  fetch?: typeof fetch;
  webSocket?: (url: URL) => WebSocket;
}
export type Observation =
  | { type: 'state'; state: ThreadState; snapshot?: Snapshot }
  | { type: 'event'; sequence: number; event: JsonRecord }
  | { type: 'synchronized'; threadId: string; lastSequence: number | null };
export interface ObserveOptions {
  afterSequence?: number;
  /** A cursor alone is safe: replay is reconciled with a bounded snapshot before live. */
  state?: ThreadState;
  signal?: AbortSignal;
}
