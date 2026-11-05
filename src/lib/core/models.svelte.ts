import type { Model, Provider, ProviderId } from './types';

/** Mock provider catalogue. Real adapters would fill the same shape. */
export const providers: Record<ProviderId, Provider> = {
  anthropic: {
    id: 'anthropic', name: 'Anthropic', mono: 'A', hue: 24,
    effortHint: (e) => `effort: "${e}"`,
    speedHint: (s) => (s === 'fast' ? 'fast mode: on' : 'fast mode: off')
  },
  openai: {
    id: 'openai', name: 'OpenAI', mono: 'O', hue: 160,
    effortHint: (e) => `reasoning_effort: "${e === 'max' ? 'xhigh' : e}"`,
    speedHint: (s) => (s === 'fast' ? 'service_tier: "priority"' : 'service_tier: "default"')
  },
  google: {
    id: 'google', name: 'Google', mono: 'G', hue: 215,
    effortHint: (e) => `thinking_budget: ${{ low: 1024, medium: 4096, high: 16384, max: 32768 }[e]}`,
    speedHint: () => 'n/a'
  },
  local: {
    id: 'local', name: 'Local', mono: 'L', hue: 280,
    effortHint: () => 'n/a',
    speedHint: () => 'n/a'
  }
};

const all = ['low', 'medium', 'high', 'max'] as const;

// The remote bridge replaces this catalogue in place after connection changes.
// Keep the shared array reactive so every picker follows those updates.
export const models: Model[] = $state([
  { id: 'opus', provider: 'anthropic', name: 'Claude Opus 5.5', short: 'Opus 5.5', note: 'Deepest reasoning', ctx: '1M', caps: { effort: [...all], fast: true, steer: true, vision: true, voice: true }, tick: 34, think: 1.2 },
  { id: 'sonnet', provider: 'anthropic', name: 'Claude Sonnet 5.5', short: 'Sonnet 5.5', note: 'Balanced daily driver', ctx: '1M', caps: { effort: [...all], fast: true, steer: true, vision: true, voice: true }, tick: 24, think: 0.9 },
  { id: 'haiku', provider: 'anthropic', name: 'Claude Haiku 5.5', short: 'Haiku 5.5', note: 'Quick and light', ctx: '200K', caps: { effort: ['low', 'medium', 'high'], fast: false, steer: true, vision: true, voice: false }, tick: 14, think: 0.5 },
  { id: 'sol61', provider: 'openai', name: 'GPT‑6.1 Sol', short: '6.1 Sol', note: 'Strong generalist', ctx: '1M', caps: { effort: [...all], fast: true, steer: true, vision: true, voice: true }, tick: 26, think: 1.1 },
  { id: 'sol6', provider: 'openai', name: 'GPT‑6 Sol', short: '6 Sol', note: 'Previous generation', ctx: '400K', caps: { effort: [...all], fast: true, steer: true, vision: true, voice: false }, tick: 22, think: 0.9 },
  { id: 'gem-pro', provider: 'google', name: 'Gemini Pro', short: 'Gemini Pro', note: 'Long context, no steering', ctx: '2M', caps: { effort: [...all], fast: false, steer: false, vision: true, voice: true }, tick: 22, think: 1 },
  { id: 'gem-flash', provider: 'google', name: 'Gemini Flash', short: 'Flash', note: 'Fast and cheap', ctx: '1M', caps: { effort: ['low', 'medium'], fast: false, steer: false, vision: true, voice: false }, tick: 12, think: 0.4 },
  { id: 'qwen', provider: 'local', name: 'Qwen (local)', short: 'Qwen local', note: 'Runs on this machine', ctx: '128K', caps: { effort: [], fast: false, steer: false, vision: false, voice: false }, tick: 30, think: 0.3 }
]);

/** shown before any model exists (server mode with no API key yet) */
const NO_MODEL: Model = { id: '', provider: 'local', name: 'No model yet', short: 'no model', note: 'Add an API key in Customize → Connections', ctx: '', caps: { effort: [], fast: false, steer: false, vision: false, voice: false }, tick: 0, think: 0 };
export const modelById = (id: string) => models.find((m) => m.id === id) ?? models[0] ?? NO_MODEL;

export const effortLabel: Record<string, string> = { low: 'Low', medium: 'Medium', high: 'High', max: 'Max' };

export const voiceProviders = [
  { id: 'system', name: 'System dictation', note: 'On-device, free' },
  { id: 'whisper', name: 'OpenAI Whisper', note: 'Accurate, cloud' },
  { id: 'deepgram', name: 'Deepgram', note: 'Low-latency streaming' },
  { id: 'eleven', name: 'ElevenLabs', note: 'Voices for calls' },
  { id: 'local', name: 'whisper.cpp', note: 'Local, private' }
];
