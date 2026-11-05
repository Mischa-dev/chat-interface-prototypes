/* OpenAI Responses API via the official SDK. Models are discovered from the account (no guessed
 * names). Assistant turns replay as portable text; the native output items are stored for audit. */
import OpenAI from 'openai';
import type { Adapter, Credentials, Effort, GenEvent, GenRequest, ModelDescriptor } from './types';

const client = (c: Credentials) => new OpenAI({ apiKey: c.apiKey ?? undefined, baseURL: c.baseUrl ?? undefined, maxRetries: 2 });
const EFFORT: Record<Effort, 'low' | 'medium' | 'high' | 'xhigh'> = { low: 'low', medium: 'medium', high: 'high', max: 'xhigh' };

/** chat-capable model ids only (skip embeddings, audio, image, moderation…) */
const CHAT = /^(gpt-|o\d|chatgpt-)/i;
const NOT_CHAT = /(embed|audio|realtime|transcribe|tts|image|dall-e|moderation|search|whisper|codex-mini)/i;

function describe(id: string): ModelDescriptor {
  const pretty = id.replace(/^gpt-/i, 'GPT‑').replace(/-/g, ' ');
  return {
    id, name: pretty, short: pretty.length > 14 ? pretty.slice(0, 14) : pretty,
    caps: { effort: ['low', 'medium', 'high', 'max'], fast: false, steer: true, vision: true, voice: false },
    defaultEffort: 'medium'
  };
}

export const openai: Adapter = {
  kind: 'openai',
  defaultModels: () => [],
  async discover(cred) {
    const ids: string[] = [];
    for await (const m of client(cred).models.list()) if (CHAT.test(m.id) && !NOT_CHAT.test(m.id)) ids.push(m.id);
    return ids.sort().reverse().map(describe);
  },
  async verify(cred) {
    await client(cred).models.list();
  },
  async *generate(cred: Credentials, req: GenRequest, signal: AbortSignal): AsyncIterable<GenEvent> {
    const input = req.history
      .filter((t) => t.text)
      .map((t) => ({ role: t.role, content: t.text }) as OpenAI.Responses.EasyInputMessage);
    const stream = await client(cred).responses.create(
      {
        model: req.model,
        input,
        stream: true,
        store: false,
        max_output_tokens: req.maxTokens,
        ...(req.system ? { instructions: req.system } : {}),
        reasoning: { effort: EFFORT[req.effort ?? 'medium'], summary: 'auto' }
      },
      { signal }
    );
    let final: OpenAI.Responses.Response | null = null;
    let refusal = '';
    for await (const ev of stream) {
      if (ev.type === 'response.output_text.delta') yield { type: 'text', delta: ev.delta };
      else if (ev.type === 'response.refusal.delta') { refusal += ev.delta; yield { type: 'text', delta: ev.delta }; }
      else if (ev.type === 'response.reasoning_summary_text.delta') yield { type: 'thinking', delta: ev.delta };
      else if (ev.type === 'response.completed' || ev.type === 'response.incomplete') final = ev.response;
      else if (ev.type === 'response.failed') throw new Error(ev.response.error?.message ?? 'OpenAI response failed');
    }
    // a stream that just stops without a terminal response is a failure, not a finished answer
    if (!final) throw new Error('OpenAI stream ended before the response completed');
    const u = final.usage;
    const refusedInOutput = final.output?.some((o) => o.type === 'message' && o.content?.some((c) => c.type === 'refusal'));
    yield {
      type: 'done',
      stop: final.status === 'incomplete' ? (final.incomplete_details?.reason ?? 'incomplete') : refusal || refusedInOutput ? 'refusal' : 'end_turn',
      refusal: refusal || refusedInOutput ? 'The model declined this request.' : undefined,
      usage: { input: u?.input_tokens, output: u?.output_tokens, cacheRead: u?.input_tokens_details?.cached_tokens, reasoning: u?.output_tokens_details?.reasoning_tokens },
      native: { kind: 'openai', content: final.output }
    };
  }
};
