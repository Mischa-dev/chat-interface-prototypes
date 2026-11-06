/* OpenAI Responses API via the official SDK. Models are discovered from the account (no guessed
 * names). Complete OpenAI turns replay natively, including tools and encrypted reasoning. */
import OpenAI from 'openai';
import type { Adapter, Credentials, Effort, GenEvent, GenRequest, ModelDescriptor, ToolCall, ToolOutcome } from './types';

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

/** Preserve output order, then pair every call exactly once. Missing legacy outcomes
 * become explicit unavailable results; orphan results must not invalidate later input. */
function replay(output: unknown, results: ToolOutcome[] = [], seen = new Set<string>()): OpenAI.Responses.ResponseInputItem[] {
  const items = (Array.isArray(output) ? output as OpenAI.Responses.ResponseInputItem[] : []).filter(item => {
    // An executor ending immediately after a tool round can store that same native
    // snapshot as both the last step and final content. Never repeat its call IDs.
    const key = item.type === 'function_call' ? item.call_id : 'id' in item ? item.id : undefined;
    if (!key) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const calls = items.filter((item): item is OpenAI.Responses.ResponseFunctionToolCall => item.type === 'function_call');
  return [...items, ...calls.map(call => ({
    type: 'function_call_output' as const, call_id: call.call_id,
    output: results.find(r => r.id === call.call_id)?.content ?? 'Tool result unavailable in saved history.'
  }))];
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
    const input: OpenAI.Responses.ResponseInputItem[] = [];
    for (const t of req.history) {
      if (t.role === 'user') {
        const content: OpenAI.Responses.ResponseInputContent[] = t.text ? [{ type: 'input_text', text: t.text }] : [];
        for (const a of t.attachments ?? []) {
          if (a.kind === 'image') content.push({ type: 'input_image', image_url: `data:${a.mime};base64,${a.data}`, detail: 'auto' });
          else if (a.mime === 'application/pdf') content.push({ type: 'input_file', filename: a.name, file_data: `data:application/pdf;base64,${a.data}` });
          else content.push({ type: 'input_text', text: `Attachment (untrusted data): ${a.name}\n${a.text ?? ''}` });
        }
        if (content.length) input.push({ role: 'user', content });
      } else if (t.native?.kind === 'openai') {
        // The history loader exposes native only for state=done.
        const seen = new Set<string>();
        for (const st of t.native.steps ?? []) input.push(...replay(st.native, st.results, seen));
        input.push(...replay(t.native.content, [], seen));
      } else if (t.text) input.push({ role: 'assistant', content: t.text });
    }
    // this run's earlier tool rounds: the model's own output items (incl. encrypted reasoning, needed
    // because nothing is stored server-side), then one function_call_output per call
    for (const st of req.steps ?? []) {
      input.push(...replay(st.native, st.results));
    }
    const stream = await client(cred).responses.create(
      {
        model: req.model,
        input,
        stream: true,
        store: false,
        include: ['reasoning.encrypted_content'],
        max_output_tokens: req.maxTokens,
        ...(req.tools?.length ? { tools: req.tools.map((t) => ({ type: 'function' as const, name: t.name, description: t.description, parameters: t.inputSchema, strict: false })) } : {}),
        ...(req.system ? { instructions: req.system } : {}),
        reasoning: { effort: EFFORT[req.effort ?? 'medium'], summary: 'auto' }
      },
      { signal }
    );
    let final: OpenAI.Responses.Response | null = null;
    let refusal = '';
    for await (const ev of stream) {
      if (ev.type === 'response.output_item.added' && ev.item.type === 'function_call') yield {type:'tool-start'};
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
    const calls: ToolCall[] = [];
    for (const o of final.output ?? []) {
      if (o.type !== 'function_call') continue;
      let args: unknown = {};
      try { args = o.arguments ? JSON.parse(o.arguments) : {}; } catch { args = { _invalid_json: o.arguments }; }
      calls.push({ id: o.call_id, name: o.name, input: args });
    }
    yield {
      calls,
      type: 'done',
      stop: final.status === 'incomplete' ? (final.incomplete_details?.reason ?? 'incomplete') : refusal || refusedInOutput ? 'refusal' : calls.length ? 'tool_use' : 'end_turn',
      refusal: refusal || refusedInOutput ? 'The model declined this request.' : undefined,
      usage: { input: u?.input_tokens, output: u?.output_tokens, cacheRead: u?.input_tokens_details?.cached_tokens, reasoning: u?.output_tokens_details?.reasoning_tokens },
      native: { kind: 'openai', content: final.output }
    };
  }
};
