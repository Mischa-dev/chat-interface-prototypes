/* A local "model" that streams canned replies (the prototype's). Free, deterministic enough for
 * tests, and honours abort exactly like a real stream. Enabled with NOOK_MOCK_MODELS=1. */
import { planFor } from '$lib/core/replies';
import type { Adapter, GenEvent, GenRequest } from './types';

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((res, rej) => {
    if (signal.aborted) return rej(signal.reason ?? new Error('aborted'));
    const t = setTimeout(res, ms);
    signal.addEventListener('abort', () => { clearTimeout(t); rej(signal.reason ?? new Error('aborted')); }, { once: true });
  });

export const mock: Adapter = {
  kind: 'mock',
  defaultModels: () => [
    { id: 'mock-fast', name: 'Mock (fast)', short: 'Mock', note: 'Local canned replies, no API spend', ctx: '—', caps: { effort: ['low', 'medium', 'high', 'max'], fast: false, steer: true, vision: false, voice: false }, defaultEffort: 'medium' },
    { id: 'mock-slow', name: 'Mock (slow)', short: 'Mock slow', note: 'Slow stream, for testing stop and queue', ctx: '—', caps: { effort: ['low', 'medium', 'high', 'max'], fast: false, steer: true, vision: false, voice: false }, defaultEffort: 'medium' }
  ],
  async verify() {},
  async *generate(_cred, req: GenRequest, signal: AbortSignal): AsyncIterable<GenEvent> {
    if (req.system?.startsWith('Summarize conversation data')) {
      await sleep(150,signal);
      yield {type:'text',delta:'Decisions, facts, tasks and artifacts (mock checkpoint):\n' + req.history.map(t=>t.text).join('\n').slice(-6000)};
      yield {type:'done',stop:'end_turn',usage:{},native:null}; return;
    }
    const last = [...req.history].reverse().find((t) => t.role === 'user')?.text ?? '';
    // test hook: "[[tool name {json}]]" in the user's message makes the mock call that tool once,
    // then answer with what the tool returned (exercises the real tool loop without API spend)
    const asked = [...last.matchAll(/\[\[tool ([\w.-]+)\s*(\{.*?\})?\]\]/g)].filter((m) => req.tools?.some((t) => t.name === m[1]));
    if (asked.length && !req.steps?.length) {
      yield {type:'tool-start'};
      await sleep(req.model === 'mock-slow' ? 1000 : 30, signal);
      yield { type: 'text', delta: 'Let me check. ' };
      const calls = asked.map((m, i) => ({ id: `mock_call_${i}_${Date.now().toString(36)}`, name: m[1], input: m[2] ? JSON.parse(m[2]) : {} }));
      yield { type: 'done', stop: 'tool_use', usage: {}, native: { kind: 'mock', content: [] }, calls };
      return;
    }
    if (req.steps?.length) {
      const results = req.steps.flatMap((s) => s.results);
      for (const r of results) {
        await sleep(30, signal);
        yield { type: 'text', delta: `${r.isError ? 'The tool failed' : 'The tool said'}: ${r.content.slice(0, 200)}\n\n` };
      }
      yield { type: 'done', stop: 'end_turn', usage: {}, native: null };
      return;
    }
    const plan = planFor(last);
    const tick = req.model === 'mock-slow' ? 120 : 18;
    for (const th of plan.thoughts) { await sleep(tick * 6, signal); yield { type: 'thinking', delta: (th.endsWith('.') ? th : th + '.') + ' ' }; }
    const tokens = plan.text.match(/\s+|[^\s]+/g) ?? [];
    for (const t of tokens) { await sleep(tick, signal); yield { type: 'text', delta: t }; }
    yield { type: 'done', stop: 'end_turn', usage: { input: req.history.reduce((n, t) => n + t.text.length / 4, 0) | 0, output: (plan.text.length / 4) | 0 }, native: null };
  }
};
