/* ------------------------------------------------------------------------
 * nook core types. These are the "framework" contracts: a real backend
 * (agent OS, MCP, any provider) only has to produce these shapes.
 * --------------------------------------------------------------------- */

export type ProviderId = 'anthropic' | 'openai' | 'google' | 'local';
export type Effort = 'low' | 'medium' | 'high' | 'max';
export type Speed = 'standard' | 'fast';

export interface Provider {
  id: ProviderId;
  name: string;
  /** one-letter monogram shown in the provider chip */
  mono: string;
  hue: number;
  /** how a normalized effort maps to this provider's native knob (shown as a hint) */
  effortHint: (e: Effort) => string;
  speedHint: (s: Speed) => string;
}

/** Normalized capabilities. UI never branches on provider, only on these. */
export interface ModelCaps {
  effort: Effort[]; // [] = no reasoning knob
  fast: boolean;
  steer: boolean; // can accept a message mid-reply
  vision: boolean;
  voice: boolean;
}

export interface Model {
  id: string;
  provider: ProviderId;
  name: string;
  short: string;
  note: string;
  ctx: string;
  caps: ModelCaps;
  /** mock timing */
  tick: number;
  think: number;
}

export type AvatarSpec =
  | { kind: 'pixel'; seed: number; hue: number }
  | { kind: 'image'; src: string }
  | { kind: 'glyph'; ch: string; hue: number };

export interface Agent {
  id: string;
  name: string;
  handle: string;
  avatar: AvatarSpec;
  hue: number;
  role: string;
  bio: string;
  modelId: string;
  canCall: boolean;
  status: 'online' | 'idle' | 'busy';
  /** voice line used by the mock generator */
  voice: string;
  tools: string[];
  prefs?: { proactive: boolean; memory: boolean; notify: boolean };
}

export interface Attachment {
  id: string;
  kind: 'image' | 'file' | 'text' | 'link';
  name: string;
  meta: string;
  url?: string;
  uploadProgress?: number;
  uploadError?: string;
  /** css background for thumbnails (gradient or url()) */
  thumb?: string;
}

export interface Artifact {
  id: string;
  kind: 'palette' | 'timer' | 'checklist';
  title: string;
  /** 0..1 while the model is "building" it */
  progress: number;
}

/** a structured piece of a reply; `type` picks the renderer in ui/parts/registry.ts */
export type MsgPart = { type: string; [k: string]: unknown };

export type MsgState = 'done' | 'thinking' | 'streaming' | 'stopped';

export interface Msg {
  id: string;
  /** 'me' or an agent id (assistant chats use 'assistant') */
  author: string;
  text: string;
  at: number;
  state: MsgState;
  thoughts?: string[];
  thinkingMs?: number;
  modelId?: string;
  attachments?: Attachment[];
  artifact?: Artifact;
  /** how a user message was delivered while the model was busy */
  delivery?: 'steered' | 'queued';
  reactions?: string[];
  /** a steer note was folded into this reply */
  steeredAt?: number;
  edited?: boolean;
  /** server mode: why a reply stopped (provider error, restart, refusal) */
  error?: string;
  /** server mode: structured pieces of a reply (tool calls, artifacts, memory notes…), see ui/parts */
  parts?: MsgPart[];
}

export type ThreadKind = 'chat' | 'persona' | 'group';

export interface Thread {
  id: string;
  kind: ThreadKind;
  title: string;
  /** agent ids (persona: one, group: many, chat: none) */
  members: string[];
  messages: Msg[];
  pinned: boolean;
  updatedAt: number;
  unread: number;
  /** groups: who answers a message */
  replyMode?: 'all' | 'mentioned' | 'round';
}

export interface Queued {
  id: string;
  text: string;
  attachments: Attachment[];
  reason: 'queued' | 'compacting' | 'no-steer' | 'steering';
  over?: { effort?: Effort; speed?: Speed };
}

export type SendMode = 'steer' | 'queue' | 'interrupt';
