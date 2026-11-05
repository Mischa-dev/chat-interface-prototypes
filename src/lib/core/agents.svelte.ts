/* Reactive, persisted agent registry (profiles are editable, so they live in state). */
import { seedAgents } from './seed';
import type { Agent } from './types';
import { models } from './models';
import { persist } from './persist.svelte';

const KEY = 'nook.agents.v1';
const str = (v: unknown): v is string => typeof v === 'string';
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
function okAvatar(a: unknown): a is Agent['avatar'] {
  const v = a as Record<string, unknown>;
  if (!v || typeof v !== 'object') return false;
  if (v.kind === 'glyph') return str(v.ch) && num(v.hue);
  if (v.kind === 'pixel') return num(v.seed) && num(v.hue);
  if (v.kind === 'image') return str(v.src) && /^data:image\//.test(v.src);
  return false;
}
/** saved agents override seeds field-by-field, but only with well-formed values */
function load(): Agent[] {
  const seeds = seedAgents();
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    const v = raw ? JSON.parse(raw) : null;
    if (!Array.isArray(v)) return seeds;
    return seeds.map((s) => {
      const a = v.find((x: Partial<Agent>) => x && x.id === s.id) as Partial<Agent> | undefined;
      if (!a) return s;
      const out = { ...s };
      if (str(a.name) && a.name.trim()) out.name = a.name.slice(0, 40);
      if (str(a.role)) out.role = a.role.slice(0, 80);
      if (str(a.bio)) out.bio = a.bio.slice(0, 500);
      if (str(a.modelId) && models.some((m) => m.id === a.modelId)) out.modelId = a.modelId;
      if (typeof a.canCall === 'boolean') out.canCall = a.canCall;
      if (okAvatar(a.avatar)) out.avatar = a.avatar;
      if (a.prefs && typeof a.prefs === 'object') out.prefs = { proactive: !!a.prefs.proactive, memory: !!a.prefs.memory, notify: !!a.prefs.notify };
      return out;
    });
  } catch { return seeds; }
}

export const agents = $state<Agent[]>(load());
export const agentById = (id: string) => agents.find((a) => a.id === id);

// strip blob: avatars (they die with the page) before persisting
persist(KEY, () => $state.snapshot(agents).map((a) => (a.avatar.kind === 'image' && a.avatar.src.startsWith('blob:') ? { ...a, avatar: { kind: 'glyph' as const, ch: a.name.slice(0, 1).toUpperCase(), hue: a.hue } } : a)), 400);
