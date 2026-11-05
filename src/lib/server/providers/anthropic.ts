/* Anthropic Messages via the official SDK (beta surface for refusal fallbacks).
 * Rules we design around (docs/PLAN-v3.md §4):
 *  - adaptive thinking, summarized for the UI; depth via output_config.effort (set explicitly)
 *  - assistant turns are replayed with their native content blocks unchanged (thinking signatures)
 *  - history is append-only; a stopped (aborted) reply is replayed as plain text only */
import Anthropic from '@anthropic-ai/sdk';
import type { Adapter, Credentials, GenEvent, GenRequest, HistoryTurn, ModelDescriptor } from './types';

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

function toMessages(history: HistoryTurn[]): Msg[] {
  const out: Msg[] = [];
  for (const t of history) {
    const blocks: Block[] =
      t.role === 'assistant' && t.native?.kind === 'anthropic' && Array.isArray(t.native.content)
        ? (t.native.content as Block[])
        : t.text ? [{ type: 'text', text: t.text }] : [];
    if (!blocks.length) continue;
    const last = out[out.length - 1];
    // consecutive same-role turns (e.g. two queued messages) become one turn
    if (last && last.role === t.role) last.content = [...(last.content as Block[]), ...blocks];
    else out.push({ role: t.role, content: blocks });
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
      messages: toMessages(req.history),
      ...(req.system ? { system: req.system } : {}),
      ...(FALLBACK.has(req.model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {})
    } as Anthropic.Beta.Messages.MessageCreateParamsStreaming;
    const { stream: _s, ...body } = params;
    const stream = client(cred).beta.messages.stream(body, { signal });
    for await (const ev of stream) {
      if (ev.type === 'content_block_delta') {
        if (ev.delta.type === 'text_delta') yield { type: 'text', delta: ev.delta.text };
        else if (ev.delta.type === 'thinking_delta') yield { type: 'thinking', delta: ev.delta.thinking };
      }
    }
    const final = await stream.finalMessage();
    const u = final.usage;
    yield {
      type: 'done',
      stop: final.stop_reason ?? 'end_turn',
      refusal: final.stop_reason === 'refusal' ? (final.stop_details as { explanation?: string } | null)?.explanation ?? 'The model declined this request.' : undefined,
      usage: { input: u.input_tokens, output: u.output_tokens, cacheRead: u.cache_read_input_tokens ?? undefined, cacheWrite: u.cache_creation_input_tokens ?? undefined },
      native: { kind: 'anthropic', content: final.content }
    };
  }
};
