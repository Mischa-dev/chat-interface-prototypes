/* Tool registry: the one extension point for things the model can do (visuals, memory, T3 Code…).
 *
 * A feature registers a ToolDef at import time (see tools/index.ts). The run engine:
 *  - freezes the names of the tools available to a run when the message is accepted,
 *  - offers their specs to the provider, runs calls with a timeout, captures errors as tool
 *    results the model can see, and records each call as a message part the UI can show.
 * Tool output is DATA to the model: it never grants permissions or changes instructions.
 * Tools that need human approval (policy 'ask') land with the T3 Code step; today every
 * registered tool is 'auto'. */
import type { ToolSpec } from '../providers/types';
import type { Tx } from '../db';

export interface ToolContext {
  workspaceId: string;
  conversationId: string;
  runId: string;
  /** the assistant message this run writes */
  messageId: string;
  /** model reference the run uses, e.g. for features that pick a small model */
  modelRef: string;
  signal: AbortSignal;
  /** Optional for backwards compatibility. Call inside the write transaction, before
   * locking other rows; holds the executor's conversation fence until commit. */
  assertRunActive?(tx: Tx): Promise<void>;
  /** add a part to the reply (artifact reference, memory note…); the UI renders known types */
  addPart(part: MessagePart): void;
}

/** what the UI shows inside a reply besides text */
export type MessagePart =
  | { type: 'tool'; id: string; name: string; label: string; status: 'running' | 'done' | 'error'; summary?: string }
  | { type: 'artifact'; artifactId: string; kind: string; title: string; version: number }
  | { type: 'memory'; action: 'saved' | 'updated' | 'forgot' | 'used'; memoryIds: string[]; summary: string }
  | { type: string; [k: string]: unknown };

export interface ToolResult {
  /** what the model reads (keep it short and factual) */
  content: string;
  isError?: boolean;
  /** short human summary for the tool chip, e.g. "found 3 memories" */
  summary?: string;
}

export interface ToolDef {
  name: string;
  /** short human label for the UI chip, e.g. "Drawing a chart" */
  label: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** offered only when this returns true (default: always) */
  available?(ctx: { workspaceId: string; conversationKind: string }): boolean | Promise<boolean>;
  run(input: unknown, ctx: ToolContext): Promise<ToolResult>;
  /** ms before the call is abandoned (default 60s) */
  timeoutMs?: number;
}

const tools = new Map<string, ToolDef>();

export function registerTool(def: ToolDef) {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(def.name)) throw new Error(`bad tool name ${def.name}`);
  tools.set(def.name, def);
}

export const toolByName = (name: string) => tools.get(name);

/** names of the tools a new run in this conversation may use (frozen onto the run) */
export async function availableTools(ctx: { workspaceId: string; conversationKind: string }): Promise<string[]> {
  const out: string[] = [];
  for (const t of tools.values()) {
    try { if (!t.available || (await t.available(ctx))) out.push(t.name); } catch { /* unavailable */ }
  }
  return out.sort();
}

export const specsFor = (names: string[]): ToolSpec[] =>
  names.map((n) => tools.get(n)).filter((t): t is ToolDef => !!t).map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema }));

const MAX_RESULT = 20_000;

/** Same lock and identity checks as visuals.save and the run executor. */
export async function assertRunActive(ctx: ToolContext, tx: Tx) {
  ctx.signal.throwIfAborted();
  const [conv] = await tx`select id from conversations where id=${ctx.conversationId} and workspace_id=${ctx.workspaceId} and deleted_at is null for no key update`;
  if (!conv) throw new Error('Conversation not found');
  const [run] = await tx`select id from runs where id=${ctx.runId} and workspace_id=${ctx.workspaceId} and conversation_id=${ctx.conversationId} and output_message_id=${ctx.messageId} and status='running'`;
  ctx.signal.throwIfAborted();
  if (!run) throw new Error('Run is no longer active');
}

/** run one call; never throws (errors become tool results the model can react to) */
export async function runTool(name: string, input: unknown, ctx: ToolContext): Promise<ToolResult> {
  const t = tools.get(name);
  if (!t) return { content: `Unknown tool "${name}".`, isError: true, summary: 'unknown tool' };
  const timeout = t.timeoutMs ?? 60_000;
  const local = new AbortController();
  const signal = AbortSignal.any([ctx.signal, local.signal]);
  let active = true;
  const toolCtx: ToolContext = {
    ...ctx, signal,
    assertRunActive: tx => assertRunActive(toolCtx, tx),
    addPart: part => { if (active && !signal.aborted) ctx.addPart(part); }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  try {
    signal.throwIfAborted();
    const r = await Promise.race([
      new Promise<never>((_, reject) => {
        onAbort = () => reject(signal.reason ?? new Error('Tool cancelled'));
        signal.addEventListener('abort', onAbort, { once: true });
        timer = setTimeout(() => local.abort(new Error(`timed out after ${Math.round(timeout / 1000)}s`)), timeout);
      }),
      Promise.resolve().then(() => { signal.throwIfAborted(); return t.run(input, toolCtx); })
    ]);
    return { ...r, content: r.content.length > MAX_RESULT ? r.content.slice(0, MAX_RESULT) + '\n…(truncated)' : r.content };
  } catch (e) {
    return { content: `Tool error: ${(e as Error).message?.slice(0, 500) ?? 'failed'}`, isError: true, summary: 'failed' };
  } finally {
    active = false;
    clearTimeout(timer);
    if (onAbort) signal.removeEventListener('abort', onAbort);
  }
}
