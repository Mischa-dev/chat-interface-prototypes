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
    const last = [...req.history].reverse().find((t) => t.role === 'user')?.text ?? '';
    const plan = planFor(last);
    const tick = req.model === 'mock-slow' ? 120 : 18;
    for (const th of plan.thoughts) { await sleep(tick * 6, signal); yield { type: 'thinking', delta: (th.endsWith('.') ? th : th + '.') + ' ' }; }
    const tokens = plan.text.match(/\s+|[^\s]+/g) ?? [];
    for (const t of tokens) { await sleep(tick, signal); yield { type: 'text', delta: t }; }
    yield { type: 'done', stop: 'end_turn', usage: { input: req.history.reduce((n, t) => n + t.text.length / 4, 0) | 0, output: (plan.text.length / 4) | 0 }, native: null };
  }
};
