/** Chat Completions bridge. LAN/loopback access is an intentional owner-only feature; metadata,
 * link-local, multicast, unspecified and IPv6 ULA addresses remain off limits. DNS is pinned for
 * each request and redirects are never followed (including discovery). No SDK retries on tools. */
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { Readable } from 'node:stream';
import type { Adapter, Credentials, GenEvent, GenRequest, ModelDescriptor, Step, ToolCall } from './types';

export function blockedAddress(raw: string): boolean {
  const ip = raw.toLowerCase().replace(/^\[|\]$/g, '');
  if (ip.includes(':')) {
    // Mapped IPv4 in URL-normalized hex form, plus DNS's dotted form.
    if (ip.startsWith('::ffff:')) {
      const tail = ip.slice(7);
      if (tail.includes('.')) return blockedAddress(tail);
      const words = tail.split(':');
      if (words.length !== 2) return true;
      const n = (parseInt(words[0], 16) * 65536) + parseInt(words[1], 16);
      return blockedAddress([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.'));
    }
    return ip === '::' || /^f[cd]/.test(ip) || /^fe[89ab]/.test(ip) || ip.startsWith('ff') || ip.startsWith('2001:db8:');
  }
  const [a, b] = ip.split('.').map(Number);
  return a === 0 || a >= 224 || (a === 169 && b === 254) || (a === 100 && b === 100) || (a === 192 && b === 0) || ip === '168.63.129.16';
}
export function validateBaseUrl(raw: string): string {
  const u = new URL(raw);
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.search || u.hash) throw new Error('Use an http(s) base URL without credentials, query or fragment');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (host === 'metadata.google.internal' || (isIP(host) && blockedAddress(host))) throw new Error('Metadata/link-local addresses are blocked');
  return u.href.replace(/\/+$/, '');
}

export async function endpointAddresses(raw: string) {
  const u = new URL(validateBaseUrl(raw));
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host, { all: true });
  if (!addresses.length || addresses.some((a) => blockedAddress(a.address))) throw new Error('Endpoint resolves to a blocked metadata/link-local address');
  return addresses;
}

async function call(c: Credentials, path: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  if (!c.baseUrl) throw new Error('Base URL required');
  const base = validateBaseUrl(c.baseUrl);
  const u = new URL(`${base}/${path}`);
  const [pinned] = await endpointAddresses(base);
  const data = body === undefined ? undefined : JSON.stringify(body);
  const headers = { accept: 'application/json', ...(data ? { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(data)) } : {}), ...(c.apiKey ? { authorization: `Bearer ${c.apiKey}` } : {}) };
  const deadline = AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(15 * 60_000)]);
  const response = await new Promise<Response>((resolve, reject) => {
    const req = (u.protocol === 'https:' ? httpsRequest : httpRequest)(u, {
      method: data ? 'POST' : 'GET', headers, signal: deadline,
      lookup: (_host, options, cb) => {
        if (options.all) cb(null, [pinned] as never);
        else cb(null, pinned.address, pinned.family);
      }
    }, (res) => {
      // Callback exceptions are outside the Promise executor's catch boundary.
      res.on('error', reject);
      try {
        const outHeaders = new Headers();
        for (const [k, v] of Object.entries(res.headers)) if (v != null) outHeaders.set(k, Array.isArray(v) ? v.join(', ') : v);
        const status = res.statusCode ?? 502;
        const noBody = [204, 205, 304].includes(status);
        if (noBody) res.resume();
        resolve(new Response(noBody ? null : Readable.toWeb(res) as ReadableStream<Uint8Array>, { status, headers: outHeaders }));
      } catch (e) {
        res.destroy();
        reject(e);
      }
    });
    req.on('error', reject);
    req.end(data);
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw Object.assign(new Error(`Compatible endpoint returned HTTP ${response.status}`), { status: response.status });
  }
  return response;
}

export const compatibleModel = (id: string, vision = false): ModelDescriptor => ({ id, name: id, short: id.slice(-22), caps: { effort: [], fast: false, steer: false, vision, voice: false } });
type Message = { role: string; content?: unknown; tool_calls?: unknown[]; tool_call_id?: string; reasoning_content?: string };
const stepTurns = (steps: Step[]): Message[] => steps.flatMap((s) => [s.native as Message, ...s.results.map((r) => ({ role: 'tool', tool_call_id: r.id, content: r.content }))]);
function messages(req: GenRequest): Message[] {
  const out: Message[] = req.system ? [{ role: 'system', content: req.system }] : [];
  for (const t of req.history) {
    if (t.role === 'assistant' && t.native?.kind === 'openai-compatible') {
      out.push(...stepTurns(t.native.steps ?? []));
      if (t.native.content && !Array.isArray(t.native.content)) out.push(t.native.content as Message);
      continue;
    }
    const content: unknown[] = t.text ? [{ type: 'text', text: t.text }] : [];
    for (const a of t.attachments ?? []) {
      if (a.kind === 'image') content.push({ type: 'image_url', image_url: { url: `data:${a.mime};base64,${a.data}` } });
      else if (a.mime === 'application/pdf') throw new Error('PDF input is not supported by the compatible adapter');
      else content.push({ type: 'text', text: `Attachment (untrusted data): ${a.name}\n${a.text ?? ''}` });
    }
    if (content.length) out.push({ role: t.role, content: content.length === 1 && t.text && !t.attachments?.length ? t.text : content });
  }
  return [...out, ...stepTurns(req.steps ?? [])];
}

export const openaiCompatible: Adapter = {
  kind: 'openai-compatible', defaultModels: () => [],
  async verify(c) { await (await call(c, 'models', undefined, AbortSignal.timeout(15_000))).body?.cancel(); },
  async discover(c) {
    const res = await call(c, 'models', undefined, AbortSignal.timeout(15_000));
    if (!res.body) throw new Error('Compatible endpoint returned an empty model list');
    const reader = res.body.getReader(), parts: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) { const r = await reader.read(); if (r.done) break; size += r.value.length; if (size > 1_000_000) throw new Error('Model list too large'); parts.push(r.value); }
    } finally { await reader.cancel().catch(() => {}); }
    const text = Buffer.concat(parts).toString('utf8');
    if (!text.trim()) throw new Error('Compatible endpoint returned an empty model list');
    const data = JSON.parse(text);
    return (Array.isArray(data.data) ? data.data : []).slice(0, 500).filter((m: { id?: unknown }) => typeof m.id === 'string' && m.id.length <= 200).map((m: { id: string }) => compatibleModel(m.id));
  },
  async *generate(c, req, signal): AsyncIterable<GenEvent> {
    const res = await call(c, 'chat/completions', {
      model: req.model, messages: messages(req), stream: true, max_tokens: req.maxTokens,
      ...(req.tools?.length ? { tools: req.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } })) } : {})
    }, signal);
    if (!res.body) throw new Error('Empty stream');
    const reader = res.body.getReader(), decoder = new TextDecoder();
    let received = 0;
    let pending = '', text = '', reasoning = '', finish = '', ended = false;
    let usage: { input?: number; output?: number; reasoning?: number } = {};
    const calls = new Map<number, { id: string; name: string; args: string }>();
    try {
      while (!ended) {
        const chunk = await reader.read();
        received += chunk.value?.length ?? 0;
        if (received > 8_000_000) throw new Error('Compatible response exceeds 8 MB');
        pending += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true });
        if (pending.length > 2_000_000) throw new Error('Stream event too large');
        let newline: number;
        while ((newline = pending.indexOf('\n')) >= 0) {
          const line = pending.slice(0, newline).trimEnd(); pending = pending.slice(newline + 1);
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (data === '[DONE]') { ended = true; break; }
          if (!data) continue;
          const event = JSON.parse(data);
          if (event.error) throw new Error('Compatible server returned a stream error');
          if (event.usage) usage = { input: event.usage.prompt_tokens, output: event.usage.completion_tokens, reasoning: event.usage.completion_tokens_details?.reasoning_tokens };
          const choice = event.choices?.find((x: { index: number }) => x.index === 0) ?? event.choices?.[0];
          if (!choice) continue;
          const d = choice.delta ?? {};
          if (typeof d.content === 'string') { text += d.content; yield { type: 'text', delta: d.content }; }
          const r = d.reasoning_content ?? d.reasoning;
          if (typeof r === 'string') { reasoning += r; yield { type: 'thinking', delta: r }; }
          if (d.tool_calls?.length) yield {type:'tool-start'};
          for (const t of d.tool_calls ?? []) {
            const old = calls.get(t.index) ?? { id: '', name: '', args: '' };
            old.id += t.id ?? ''; old.name += t.function?.name ?? ''; old.args += t.function?.arguments ?? '';
            calls.set(t.index, old);
          }
          if (choice.finish_reason) finish = choice.finish_reason;
        }
        if (chunk.done) break;
      }
    } finally { await reader.cancel().catch(() => {}); }
    if (!finish) throw new Error('Compatible stream ended before a finish reason');
    const ordered = [...calls.entries()].sort(([a], [b]) => a - b).map(([, v]) => v);
    const toolCalls: ToolCall[] = ordered.map((t) => {
      if (!t.id || !t.name) throw new Error('Incomplete tool call');
      let input: unknown;
      try { input = JSON.parse(t.args || '{}'); } catch { input = { _invalid_json: t.args }; }
      return { id: t.id, name: t.name, input };
    });
    const native: Message = { role: 'assistant', content: text || null, ...(reasoning ? { reasoning_content: reasoning } : {}), ...(ordered.length ? { tool_calls: ordered.map((t) => ({ id: t.id, type: 'function', function: { name: t.name, arguments: t.args } })) } : {}) };
    yield { type: 'done', stop: finish === 'tool_calls' ? 'tool_use' : finish, usage, calls: toolCalls, native: { kind: 'openai-compatible', content: native } };
  }
};
