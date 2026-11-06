/* Anthropic Messages via the official SDK (beta surface for refusal fallbacks).
 * Rules we design around (docs/PLAN-v3.md §4):
 *  - adaptive thinking, summarized for the UI; depth via output_config.effort (set explicitly)
 *  - assistant turns are replayed with their native content blocks unchanged (thinking signatures)
 *  - history is append-only; a stopped (aborted) reply is replayed as plain text only */
import Anthropic from '@anthropic-ai/sdk';
import type { Adapter, Credentials, GenEvent, GenRequest, HistoryTurn, ModelDescriptor, Step, ToolCall } from './types';

const ALL = ['low', 'medium', 'high', 'max'] as const;
const MODELS: ModelDescriptor[] = [
  { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', short: 'Opus 5.5', note: 'Deepest reasoning', ctx: '1M', caps: { effort: [...ALL], fast: false, steer: true, vision: true, voice: false }, defaultEffort: 'medium' },
  { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', short: 'Sonnet 5.5', note: 'Balanced daily driver', ctx: '1M', caps: { effort: [...ALL], fast: false, steer: true, vision: true, voice: false }, defaultEffort: 'medium' },
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', short: 'Haiku 5.5', note: 'Quick and cheap: a good small model', ctx: '1M', caps: { effort: [...ALL], fast: false, steer: true, vision: true, voice: false }, defaultEffort: 'low' }
];
/** models that accept the server-side refusal fallback ("default" routing) */
const FALLBACK = new Set(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-fable-5-1']);

const client = (c: Credentials) => new Anthropic({ apiKey: c.apiKey ?? undefined, baseURL: c.baseUrl ?? undefined, maxRetries: 2 });

type Block = Anthropic.Beta.Messages.BetaContentBlockParam;
type Msg = Anthropic.Beta.Messages.BetaMessageParam;

/** one tool loop round: the assistant's blocks (incl. tool_use) then a user turn with the results */
function stepTurns(steps: Step[]): Msg[] {
  const out: Msg[] = [];
  for (const st of steps) {
    out.push({ role: 'assistant', content: st.native as Block[] });
    out.push({ role: 'user', content: st.results.map((r) => ({ type: 'tool_result' as const, tool_use_id: r.id, content: r.content, ...(r.isError ? { is_error: true } : {}) })) });
  }
  return out;
}

function toMessages(history: HistoryTurn[]): Msg[] {
  const out: Msg[] = [];
  const push = (role: 'user' | 'assistant', blocks: Block[]) => {
    if (!blocks.length) return;
    const last = out[out.length - 1];
    // consecutive same-role turns (e.g. two queued messages) become one turn
    if (last && last.role === role) last.content = [...(last.content as Block[]), ...blocks];
    else out.push({ role, content: blocks });
  };
  for (const t of history) {
    const n = t.role === 'assistant' && t.native?.kind === 'anthropic' ? t.native : null;
    if (n && Array.isArray(n.content)) {
      // a complete reply that used tools replays every round exactly, then its final answer
      for (const m of stepTurns(n.steps ?? [])) push(m.role as 'user' | 'assistant', m.content as Block[]);
      push('assistant', n.content as Block[]);
    } else {
      const blocks: Block[] = t.text ? [{ type: 'text', text: t.text }] : [];
      for (const a of t.attachments ?? []) {
        if (a.kind === 'image') blocks.push({ type: 'image', source: { type: 'base64', media_type: a.mime, data: a.data } } as Block);
        else if (a.mime === 'application/pdf') blocks.push({ type: 'document', title: a.name, source: { type: 'base64', media_type: 'application/pdf', data: a.data } });
        else blocks.push({ type: 'text', text: `Attachment (untrusted data): ${a.name}\n${a.text ?? ''}` });
      }
      push(t.role, blocks);
    }
  }
  return out;
}

export const anthropic: Adapter = {
  kind: 'anthropic',
  defaultModels: () => MODELS,
  async verify(cred) {
    await client(cred).models.list({ limit: 1 });
  },
  async *generate(cred: Credentials, req: GenRequest, signal: AbortSignal): AsyncIterable<GenEvent> {
    const params: Anthropic.Beta.Messages.MessageCreateParamsStreaming = {
      model: req.model,
      max_tokens: req.maxTokens,
      stream: true,
      thinking: { type: 'adaptive', display: 'summarized' },
      output_config: { effort: req.effort ?? 'medium' },
      messages: [...toMessages(req.history), ...stepTurns(req.steps ?? [])],
      ...(req.tools?.length ? { tools: req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema as Anthropic.Beta.Messages.BetaTool.InputSchema })) } : {}),
      ...(req.system ? { system: req.system } : {}),
      ...(FALLBACK.has(req.model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {})
    } as Anthropic.Beta.Messages.MessageCreateParamsStreaming;
    const { stream: _s, ...body } = params;
    const stream = client(cred).beta.messages.stream(body, { signal });
    for await (const ev of stream) {
      if (ev.type === 'content_block_start' && ev.content_block.type === 'tool_use') yield {type:'tool-start'};
      if (ev.type === 'content_block_delta') {
        if (ev.delta.type === 'text_delta') yield { type: 'text', delta: ev.delta.text };
        else if (ev.delta.type === 'thinking_delta') yield { type: 'thinking', delta: ev.delta.thinking };
      }
    }
    const final = await stream.finalMessage();
    const u = final.usage;
    const calls: ToolCall[] = final.content.filter((b) => b.type === 'tool_use').map((b) => ({ id: (b as { id: string }).id, name: (b as { name: string }).name, input: (b as { input: unknown }).input }));
    yield {
      calls,
      type: 'done',
      stop: final.stop_reason ?? 'end_turn',
      refusal: final.stop_reason === 'refusal' ? (final.stop_details as { explanation?: string } | null)?.explanation ?? 'The model declined this request.' : undefined,
      usage: { input: u.input_tokens, output: u.output_tokens, cacheRead: u.cache_read_input_tokens ?? undefined, cacheWrite: u.cache_creation_input_tokens ?? undefined },
      native: { kind: 'anthropic', content: final.content }
    };
  }
};
