/* Derived numbers for status/inspector/usage widgets (mock but consistent). */
import { chat } from '../core/chat.svelte';
import { agents } from '../core/agents.svelte';

const ctxSize = (s: string) => { const n = parseFloat(s); return Number.isFinite(n) && n > 0 ? (s.endsWith('M') ? n * 1_000_000 : n * 1000) : 200_000; };
class Metrics {
  tokens = $derived(Math.round(chat.active.messages.reduce((n, m) => n + m.text.length + (m.thoughts?.join(' ').length ?? 0), 0) / 4) + 2400);
  ctxPct = $derived(Math.min(99, Math.max(1, Math.round((this.tokens / ctxSize(chat.model.ctx)) * 100 * 40))));
  rate = $derived(Math.round((1000 / chat.model.tick) * 2 * (chat.speed === 'fast' ? 1.8 : 1)));
  live = $derived(agents.filter((a) => a.status !== 'idle').length);
  perMsg = $derived(chat.active.messages.filter((m) => m.author !== 'me' && m.author !== 'system').map((m) => Math.round(m.text.length / 4)));
}
export const metrics = new Metrics();
