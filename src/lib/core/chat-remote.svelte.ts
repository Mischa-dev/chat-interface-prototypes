/* Server mode for the chat engine. The UI keeps reading the same state (threads, gens, queues…);
 * here we fill it from server snapshots + live events and turn user actions into API calls.
 * Optimistic where it helps the feel (your message appears instantly), authoritative after. */
import { api, ApiError, connectEvents, requestId, whenSignedOut, type ServerEvent, type Session } from './remote';
import { models } from './models';
import { agents, agentById } from './agents.svelte';
import { toast } from './toast.svelte';
import { uid } from './util';
import type { Effort, Model, Msg, Queued, SendMode, Speed, Thread } from './types';

type ServerMsg = Msg & { error?: string; runId?: string };
type Snapshot = { thread: Thread; run: { id: string; msgId: string | null; who: string; model: string } | null; queue: Queued[] };

/** the subset of the Chat class this bridge drives */
export interface ChatState {
  threads: Thread[]; activeId: string; modelId: string; effort: Effort; speed: Speed;
  drafts: Record<string, string>; gens: Record<string, { msgId: string | null; who: string; steer: boolean; model: string }>;
  queues: Record<string, Queued[]>; pending: unknown[]; replyTo: Msg | null; active: Thread;
  thread(id: string): Thread | undefined;
}

const DRAFTS = 'nook.drafts.v1';
const personaSystem = (agentId: string) => {
  const a = agentById(agentId);
  if (!a) return undefined;
  return `You are ${a.name}${a.role ? `, ${a.role}` : ''}. ${a.bio}`.trim() + '\nReply as this persona, in a natural chat register.';
};

export class RemoteBridge {
  status = $state<'live' | 'reconnecting'>('reconnecting');
  session: Session;
  smallModel = $state<string | null>(null);
  #c: ChatState;
  #loaded = new Set<string>();
  #think: Record<string, string> = {};
  #resync = new Set<string>();
  #pendingByReq = new Map<string, string>(); // requestId → optimistic message id

  constructor(chat: ChatState, session: Session) {
    this.#c = chat;
    this.session = session;
    whenSignedOut(() => toast('Signed out: reload the page to sign in again', { label: 'Reload', run: () => location.reload() }));
  }

  // ---- boot / resync ------------------------------------------------------------
  async boot() {
    try { Object.assign(this.#c.drafts, JSON.parse(localStorage.getItem(DRAFTS) ?? '{}')); } catch { /* none */ }
    $effect.root(() => {
      $effect(() => {
        const d = $state.snapshot(this.#c.drafts);
        try { localStorage.setItem(DRAFTS, JSON.stringify(d)); } catch { /* quota */ }
      });
    });
    await this.loadModels();
    await this.loadList();
    await this.ensurePersonas();
    const c = this.#c;
    const blank = c.threads.find((t) => t.kind === 'chat' && !t.messages.length);
    if (blank) c.activeId = blank.id;
    else this.newChat();
    await this.load(c.activeId);
    connectEvents((e) => this.apply(e), (s) => (this.status = s), (again) => { if (again) void this.resyncAll(); });
  }

  async loadModels() {
    const r = await api<{ models: (Model & { defaultEffort?: Effort })[]; settings: { defaultModel?: string; smallModel?: string } }>('/api/models');
    models.splice(0, models.length, ...r.models.map((m) => ({ ...m, tick: 0, think: 0 })));
    const c = this.#c;
    if (!models.some((m) => m.id === c.modelId)) c.modelId = r.settings.defaultModel && models.some((m) => m.id === r.settings.defaultModel) ? r.settings.defaultModel : models[0]?.id ?? '';
    this.smallModel = r.settings.smallModel ?? null;
    const m = models.find((x) => x.id === c.modelId) as (Model & { defaultEffort?: Effort }) | undefined;
    if (m && m.caps.effort.length && !m.caps.effort.includes(c.effort)) c.effort = m.defaultEffort ?? m.caps.effort[0];
    if (!models.length) toast('No models yet: add an API key in Customize → Connections');
  }

  async loadList() {
    const list = await api<Thread[]>('/api/conversations');
    const c = this.#c;
    // keep loaded threads' messages; everything else shows its preview until opened
    const keep = new Map(c.threads.filter((t) => this.#loaded.has(t.id)).map((t) => [t.id, t.messages]));
    c.threads = list.map((t) => ({ ...t, messages: keep.get(t.id) ?? t.messages }));
  }

  async ensurePersonas() {
    const c = this.#c;
    for (const a of agents) {
      const id = `p-${a.id}`;
      if (c.threads.some((t) => t.id === id)) continue;
      try {
        const t = await api<Thread>('/api/conversations', { method: 'POST', body: { id, kind: 'persona', title: a.name, members: [a.id] } });
        if (!c.thread(t.id)) c.threads.push({ ...t, messages: [] });
      } catch { /* not fatal */ }
    }
  }

  /** authoritative state for one conversation */
  async load(id: string) {
    let s: Snapshot;
    try { s = await api<Snapshot>(`/api/conversations/${encodeURIComponent(id)}`); } catch (e) {
      if (e instanceof ApiError && e.status === 404) return;
      throw e;
    }
    const c = this.#c;
    const t = c.thread(id);
    // optimistic messages still waiting for the server survive a snapshot
    const pending = t ? t.messages.filter((m) => m.id.startsWith('tmp_')) : [];
    const msgs = [...s.thread.messages, ...pending.filter((p) => !s.thread.messages.some((m) => m.text === p.text && m.author === 'me'))];
    for (const m of msgs) if (m.thoughts) this.#think[m.id] = m.thoughts.join('\n\n');
    if (t) Object.assign(t, { ...s.thread, unread: t.unread, messages: msgs });
    else c.threads.unshift({ ...s.thread, messages: msgs });
    if (s.run) c.gens[id] = { msgId: s.run.msgId, who: s.run.who, steer: false, model: s.run.model };
    else if (!pending.length) delete c.gens[id];
    c.queues[id] = s.queue;
    this.#loaded.add(id);
  }

  async resyncAll() {
    try {
      await this.loadList();
      await Promise.all([...this.#loaded].filter((id) => this.#c.thread(id)).map((id) => this.load(id)));
    } catch { /* next reconnect tries again */ }
  }

  // ---- events --------------------------------------------------------------------
  apply(e: ServerEvent) {
    const c = this.#c;
    const cid = e.conversationId as string | undefined;
    const t = cid ? c.thread(cid) : undefined;
    switch (e.type) {
      case 'conversation.upsert': {
        const th = e.thread as Thread;
        if (t) Object.assign(t, { ...th, messages: t.messages, unread: t.unread });
        else c.threads.unshift({ ...th, messages: [] });
        break;
      }
      case 'conversation.patch': if (t) Object.assign(t, e.patch as Partial<Thread>); break;
      case 'conversation.deleted': {
        if (!t) break;
        c.threads.splice(c.threads.indexOf(t), 1);
        delete c.gens[t.id];
        if (c.activeId === t.id) this.newChat();
        break;
      }
      case 'message.upsert': {
        if (!t) break;
        const m = e.message as ServerMsg;
        if (!this.#loaded.has(t.id)) { t.messages = [m]; if (t.id !== c.activeId && m.author !== 'me') t.unread++; t.updatedAt = Date.now(); break; }
        this.#upsert(t, m);
        t.updatedAt = Date.now();
        break;
      }
      case 'message.removed': {
        if (!t) break;
        const i = t.messages.findIndex((m) => m.id === e.messageId);
        if (i >= 0) t.messages.splice(i, 1);
        break;
      }
      case 'run.started': {
        if (!t) break;
        const r = e.run as { id: string; msgId: string; who: string; model: string };
        c.gens[t.id] = { msgId: r.msgId, who: r.who, steer: false, model: r.model };
        break;
      }
      case 'delta': {
        if (!t || !this.#loaded.has(t.id)) break;
        const m = t.messages.find((x) => x.id === e.messageId);
        if (!m) { this.#scheduleResync(t.id); break; }
        if (typeof e.thinking === 'string') {
          const s = (this.#think[m.id] ?? '') + e.thinking;
          this.#think[m.id] = s;
          if (s.length !== e.tlen) { this.#scheduleResync(t.id); break; }
          m.thoughts = s.split(/\n{2,}/).map((x) => x.trim()).filter(Boolean);
        }
        if (typeof e.text === 'string') {
          // a gap (missed event) means our copy is wrong: resync instead of showing garbled text
          if (m.text.length + e.text.length !== e.len) { this.#scheduleResync(t.id); break; }
          m.text += e.text;
          if (e.state) m.state = e.state as Msg['state'];
        }
        break;
      }
      case 'run.finished': {
        if (!t) break;
        delete c.gens[t.id];
        const m = e.message as ServerMsg | undefined;
        if (m && this.#loaded.has(t.id)) this.#upsert(t, m);
        if (m && t.id !== c.activeId && e.status === 'completed') t.unread++;
        if (e.status === 'failed' && m?.error && t.id === c.activeId) toast(m.error);
        break;
      }
      case 'queue': if (cid) c.queues[cid] = e.queue as Queued[]; break;
      case 'models.changed': case 'settings': void this.loadModels(); break;
    }
  }

  #upsert(t: Thread, m: ServerMsg) {
    if (m.thoughts) this.#think[m.id] = m.thoughts.join('\n\n');
    const i = t.messages.findIndex((x) => x.id === m.id);
    if (i >= 0) { Object.assign(t.messages[i], m); return; }
    // our own message coming back: replace the optimistic copy instead of duplicating it
    const tmp = m.author === 'me' ? t.messages.findIndex((x) => x.id.startsWith('tmp_') && x.text === m.text) : -1;
    if (tmp >= 0) { t.messages[tmp] = m; return; }
    t.messages.push(m);
  }

  #scheduleResync(id: string) {
    if (this.#resync.has(id)) return;
    this.#resync.add(id);
    setTimeout(() => { this.#resync.delete(id); void this.load(id); }, 250);
  }

  // ---- commands ------------------------------------------------------------------
  #config(t: Thread) {
    const c = this.#c;
    const persona = t.kind === 'persona' && t.members[0] ? { agentId: t.members[0], system: personaSystem(t.members[0]) ?? '' } : undefined;
    const agentModel = t.kind === 'persona' ? agentById(t.members[0])?.modelId : undefined;
    const modelId = agentModel && models.some((m) => m.id === agentModel) ? agentModel : c.modelId;
    return { modelId, effort: c.effort, ...(persona?.system ? { persona } : {}) };
  }

  send(text: string, mode: SendMode, over?: { effort?: Effort; speed?: Speed }): boolean {
    const c = this.#c;
    const t = text.trim();
    if (!t) return false;
    if (c.pending.length) { toast('Attachments arrive in a later step: send the text on its own for now'); return false; }
    const th = c.active;
    const reply = c.replyTo;
    const body = reply ? `> ${reply.text.split('\n')[0].slice(0, 90)}\n\n${t}` : t;
    c.replyTo = null; c.drafts[th.id] = '';
    const busy = !!c.gens[th.id];
    const rid = requestId();
    let tmpId: string | null = null;
    if (!busy || mode === 'interrupt') {
      tmpId = `tmp_${rid}`;
      th.messages.push({ id: tmpId, author: 'me', text: body, at: Date.now(), state: 'done' });
      this.#pendingByReq.set(rid, tmpId);
      if (!busy) c.gens[th.id] = { msgId: null, who: th.kind === 'persona' ? th.members[0] : 'assistant', steer: false, model: c.modelId };
    }
    const cfg = this.#config(th);
    void api(`/api/conversations/${encodeURIComponent(th.id)}/messages`, {
      method: 'POST',
      body: { requestId: rid, text: body, mode: mode === 'interrupt' ? 'interrupt' : busy ? 'queue' : 'send', ...cfg, ...(over?.effort ? { effort: over.effort } : {}) }
    }).then((r) => {
      const res = r as { status: string; message?: ServerMsg };
      if (res.status === 'queued' && tmpId) {
        // the server was busy after all: it's a queue card now, not a message
        const i = th.messages.findIndex((m) => m.id === tmpId);
        if (i >= 0) th.messages.splice(i, 1);
        return;
      }
      if (res.message && tmpId) {
        const i = th.messages.findIndex((m) => m.id === tmpId);
        if (i >= 0) { if (th.messages.some((m) => m.id === res.message!.id)) th.messages.splice(i, 1); else th.messages[i] = res.message; }
      }
    }).catch((e: Error) => {
      if (tmpId) { const i = th.messages.findIndex((m) => m.id === tmpId); if (i >= 0) th.messages.splice(i, 1); }
      if (!busy) delete c.gens[th.id];
      if (!c.drafts[th.id]) c.drafts[th.id] = t;
      toast(e.message || 'Could not send');
    }).finally(() => this.#pendingByReq.delete(rid));
    return true;
  }

  stop() { void api(`/api/conversations/${encodeURIComponent(this.#c.activeId)}/stop`, { method: 'POST' }).catch((e) => toast(e.message)); }

  select(id: string) { if (!this.#loaded.has(id)) void this.load(id).catch((e) => toast(e.message)); }

  newChat() {
    const c = this.#c;
    const blank = c.threads.find((t) => t.kind === 'chat' && t.messages.length === 0);
    if (blank) { c.activeId = blank.id; return; }
    const id = uid('c');
    c.threads.unshift({ id, kind: 'chat', title: 'New chat', members: [], messages: [], pinned: false, updatedAt: Date.now(), unread: 0 });
    c.activeId = id;
    this.#loaded.add(id);
    void api('/api/conversations', { method: 'POST', body: { id, kind: 'chat' } }).catch((e) => toast(e.message));
  }

  removeThread(id: string) {
    const c = this.#c;
    const t = c.thread(id);
    if (!t) return;
    const i = c.threads.indexOf(t);
    c.threads.splice(i, 1);
    if (c.activeId === id) this.newChat();
    void api(`/api/conversations/${encodeURIComponent(id)}`, { method: 'DELETE' })
      .then(() => toast(`Deleted “${t.title}”`, { label: 'Undo', run: () => void api(`/api/conversations/${encodeURIComponent(id)}/restore`, { method: 'POST' }).then(() => this.load(id)).catch((e) => toast(e.message)) }))
      .catch((e) => { c.threads.splice(Math.min(i, c.threads.length), 0, t); toast(e.message); });
  }

  togglePin(id: string) {
    const t = this.#c.thread(id);
    if (!t) return;
    t.pinned = !t.pinned;
    void api(`/api/conversations/${encodeURIComponent(id)}`, { method: 'PATCH', body: { pinned: t.pinned } }).catch((e) => { t.pinned = !t.pinned; toast(e.message); });
  }

  unqueue(id: string) {
    const c = this.#c;
    const list = c.queues[c.activeId] ?? [];
    const q = list.find((x) => x.id === id);
    c.queues[c.activeId] = list.filter((x) => x.id !== id);
    void api(`/api/queue/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => { /* already delivered */ });
    return q;
  }

  sendQueuedNow(id: string) { void api(`/api/queue/${encodeURIComponent(id)}/send-now`, { method: 'POST' }).catch((e) => toast(e.message)); }

  regenerate(id: string) {
    const t = this.#c.active;
    void api(`/api/messages/${encodeURIComponent(id)}/regenerate`, { method: 'POST', body: this.#config(t) }).catch((e) => toast(e.message));
  }

  remove(id: string) {
    const t = this.#c.active;
    const i = t.messages.findIndex((m) => m.id === id);
    if (i < 0) return;
    const [gone] = t.messages.splice(i, 1);
    void api(`/api/messages/${encodeURIComponent(id)}`, { method: 'DELETE' })
      .then(() => toast('Message deleted', { label: 'Undo', run: () => void api(`/api/messages/${encodeURIComponent(id)}/restore`, { method: 'POST' }).then(() => this.load(t.id)).catch((e) => toast(e.message)) }))
      .catch((e) => { t.messages.splice(i, 0, gone); toast(e.message); });
  }

  react(id: string, emoji: string) {
    const m = this.#c.active.messages.find((x) => x.id === id);
    if (!m) return;
    const before = m.reactions ?? [];
    m.reactions = before.includes(emoji) ? before.filter((x) => x !== emoji) : [...before, emoji];
    void api(`/api/messages/${encodeURIComponent(id)}`, { method: 'PATCH', body: { reactions: m.reactions } }).catch((e) => { m.reactions = before; toast(e.message); });
  }

  editMessage(id: string, text: string) {
    const t = this.#c.active;
    if (!text.trim() || !t.messages.some((m) => m.id === id)) return false;
    void api(`/api/messages/${encodeURIComponent(id)}/edit`, { method: 'POST', body: { requestId: requestId(), text: text.trim(), ...this.#config(t) } }).catch((e) => toast(e.message));
    return true;
  }

  notYet(what: string) { toast(`${what} isn't in the server version yet`); }
}
