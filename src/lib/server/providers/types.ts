/* Provider boundary. nook owns history and orchestration; adapters only turn a frozen request into
 * a normalized event stream and hand back the provider's native output for exact replay. */

export type Effort = 'low' | 'medium' | 'high' | 'max';
export type ConnectionKind = 'anthropic' | 'openai' | 'openai-compatible' | 'mock';

export interface ModelCaps { effort: Effort[]; fast: boolean; steer: boolean; vision: boolean; voice: boolean }

/** one model offered by a connection (stored on the connection row, editable later) */
export interface ModelDescriptor {
  id: string; // native model id, e.g. claude-sonnet-5-5
  name: string;
  short: string;
  note?: string;
  ctx?: string;
  caps: ModelCaps;
  /** default effort when the UI doesn't say */
  defaultEffort?: Effort;
}

/** a past turn as the adapter needs it: portable text, plus native content when we have it */
export interface HistoryAttachment { name: string; mime: string; kind: 'image' | 'file' | 'text'; data: string; text?: string }

export interface HistoryTurn {
  attachments?: HistoryAttachment[];
  role: 'user' | 'assistant';
  text: string;
  /** provider-native content for exact replay (e.g. Anthropic content blocks incl. thinking signatures).
   * A reply that used tools also carries its steps (each step's assistant output + tool results). */
  native?: NativeReply | null;
}

export interface NativeReply { kind: ConnectionKind; content: unknown; steps?: Step[] }

/** a tool the model may call this run (JSON Schema input) */
export interface ToolSpec { name: string; description: string; inputSchema: Record<string, unknown> }
export interface ToolCall { id: string; name: string; input: unknown }
export interface ToolOutcome { id: string; name: string; content: string; isError?: boolean }
/** one round of the tool loop: what the model produced (native) and what the tools answered */
export interface Step { native: unknown; calls: ToolCall[]; results: ToolOutcome[] }

export interface GenRequest {
  model: string;
  system?: string;
  history: HistoryTurn[];
  effort?: Effort;
  maxTokens: number;
  /** tools offered this run (frozen at acceptance) */
  tools?: ToolSpec[];
  /** earlier rounds of this same run's tool loop, replayed natively by the adapter */
  steps?: Step[];
}

export interface Usage { input?: number; output?: number; cacheRead?: number; cacheWrite?: number; reasoning?: number }

export type GenEvent =
  | { type: 'tool-start' }
  | { type: 'thinking'; delta: string }
  | { type: 'text'; delta: string }
  | { type: 'done'; stop: string; usage: Usage; native: NativeReply | null; refusal?: string; calls?: ToolCall[] };

export interface Credentials { apiKey: string | null; baseUrl: string | null }

export interface Adapter {
  kind: ConnectionKind;
  /** models this connection offers out of the box (refined by discovery where the API allows) */
  defaultModels(): ModelDescriptor[];
  discover?(cred: Credentials): Promise<ModelDescriptor[]>;
  /** cheap call to check a key works */
  verify(cred: Credentials): Promise<void>;
  generate(cred: Credentials, req: GenRequest, signal: AbortSignal): AsyncIterable<GenEvent>;
}
