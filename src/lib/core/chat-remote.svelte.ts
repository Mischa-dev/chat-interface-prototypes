import { invalidateCoding } from '../ui/t3/state.svelte';
/* Server mode for the chat engine. The UI keeps reading the same state (threads, gens, queues…);
 * here we fill it from server snapshots + live events and turn user actions into API calls.
 *
 * Sync contract (docs/PLAN-v3.md §8):
 *  - every (re)connect, including the first, resyncs the loaded conversations from snapshots;
 *  - while a conversation's snapshot loads, its live events are buffered; afterwards only events
 *    newer than the snapshot's cursor are applied (older ones are already in the snapshot);
 *  - text deltas carry their end offset, so applying one twice or out of order can't garble text;
 *  - generations are tracked by run id, so an old "finished" can't clear a newer reply.
 * Optimistic where it helps the feel (your message appears instantly), authoritative after. */
import { api, ApiError, connectEvents, requestId, whenSignedOut, type ServerEvent, type Session } from './remote';
import { models } from './models';
import { agents, agentById } from './agents.svelte';
import { toast } from './toast.svelte';
import { uid } from './util';
import type { Attachment, Effort, Model, Msg, Queued, SendMode, Speed, Thread } from './types';

type ServerMsg = Msg & { error?: string; runId?: string; think?: string };
type Snapshot = { cursor: number; boot: string; thread: Thread; run: { id: string; msgId: string | null; who: string; model: string } | null; queue: Queued[] };
type Gen = { msgId: string | null; who: string; steer: boolean; model: string; runId?: string };

/** the subset of the Chat class this bridge drives */
export interface ChatState {
  threads: Thread[]; activeId: string; modelId: string; effort: Effort; speed: Speed;
  compactingIds: Record<string, true>;
  drafts: Record<string, string>; gens: Record<string, Gen>;
  queues: Record<string, Queued[]>; pendings: Record<string, Attachment[]>; pending: Attachment[]; replyTo: Msg | null; active: Thread;
  thread(id: string): Thread | undefined;
}

const DRAFTS = 'nook.drafts.v1';
const personaSystem = (agentId: string) => {
  const a = agentById(agentId);
  if (!a) return undefined;
  return `You are ${a.name}${a.role ? `, ${a.role}` : ''}. ${a.bio}`.trim() + '\nReply as this persona, in a natural chat register.';
};
const MAX_BUFFERED = 2000; // live events held while a snapshot loads; beyond this, start over
const SNAPSHOT_TIMEOUT = 15_000;
const splitThoughts = (raw: string) => raw.split(/\n{2,}/).map((x) => x.trim()).filter(Boolean);

export class RemoteBridge {
  status = $state<'live' | 'reconnecting'>('reconnecting');
  session: Session;
  smallModel = $state<string | null>(null);
  #c: ChatState;
  #loaded = new Set<string>();
  /** raw thinking text per message: the exact buffer thinking deltas append to */
  #think: Record<string, string> = {};
  #resync = new Set<string>();
  /** conversations whose snapshot is loading → their buffered live events */
  #buffer = new Map<string, ServerEvent[]>();
  /** load generation per conversation: an older snapshot response never overwrites a newer one */
  #loadGen = new Map<string, number>();
  #boot = '';
  /** chats created on this device whose POST hasn't landed yet: sends wait for it */
  #creating = new Map<string, Promise<unknown>>();
  #disconnect: (() => void) | null = null;
  /** consecutive failed snapshot loads per conversation (backoff) */
  #fails = new Map<string, number>();
  #retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
  #disposed = false;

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
    const linked = new URL(location.href).searchParams.get('conversation');
    if (linked && c.threads.some(t => t.id === linked)) c.activeId = linked;
    // connect first; the first hello triggers the initial snapshot load (so nothing slips between)
    let first: () => void = () => {};
    const ready = new Promise<void>((r) => (first = r));
    this.#disconnect = connectEvents(
      (e) => this.apply(e),
      (s) => (this.status = s),
      (boot) => {
        const restarted = !!this.#boot && boot !== this.#boot;
        this.#boot = boot;
        void this.resyncAll(restarted).finally(first);
      }
    );
    // if the stream is slow to open, still show the active chat
    await Promise.race([ready, new Promise((r) => setTimeout(r, 4000))]);
    if (!this.#loaded.has(c.activeId)) await this.load(c.activeId).catch(() => {});
  }

  dispose() {
    this.#disposed = true;
    this.#disconnect?.(); this.#disconnect = null;
    for (const t of this.#retryTimers.values()) clearTimeout(t);
    this.#retryTimers.clear();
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
    // keep loaded threads' messages and local-only new chats; everything else shows its preview
    const keep = new Map(c.threads.filter((t) => this.#loaded.has(t.id)).map((t) => [t.id, t]));
    const next = list.map((t) => { const k = keep.get(t.id); return k ? { ...t, messages: k.messages, unread: k.unread } : t; });
    for (const [id, t] of keep) if (!next.some((x) => x.id === id) && this.#creating.has(id)) next.unshift(t);
    c.threads = next;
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

  /** authoritative state for one conversation; live events for it are buffered meanwhile */
  async load(id: string) {
    if (this.#disposed) return;
    const g = (this.#loadGen.get(id) ?? 0) + 1;
    this.#loadGen.set(id, g);
    if (!this.#buffer.has(id)) this.#buffer.set(id, []);
    let s: Snapshot;
    try {
      s = await api<Snapshot>(`/api/conversations/${encodeURIComponent(id)}`, { timeoutMs: SNAPSHOT_TIMEOUT });
    } catch (e) {
      if (this.#loadGen.get(id) !== g) return;
      this.#buffer.delete(id);
      // terminal answers (gone, signed out, forbidden): no automatic retry
      if (e instanceof ApiError && [400, 401, 403, 404].includes(e.status)) throw e;
      // transient: the buffered events are gone, so the only safe state is a fresh snapshot
      const n = (this.#fails.get(id) ?? 0) + 1;
      this.#fails.set(id, n);
      clearTimeout(this.#retryTimers.get(id));
      this.#retryTimers.set(id, setTimeout(() => {
        this.#retryTimers.delete(id);
        if (!this.#disposed && this.#c.thread(id) && this.#loadGen.get(id) === g) void this.load(id).catch(() => {});
      }, Math.min(15_000, 300 * 2 ** (n - 1))));
      throw e;
    }
    this.#fails.delete(id);
    if (this.#loadGen.get(id) !== g) return; // a newer load owns this conversation now
    const c = this.#c;
    const t = c.thread(id);
    // optimistic messages still waiting for the server survive a snapshot
    const pending = t ? t.messages.filter((m) => m.id.startsWith('tmp_')) : [];
    const msgs: ServerMsg[] = [...(s.thread.messages as ServerMsg[]), ...pending.filter((p) => !s.thread.messages.some((m) => m.text === p.text && m.author === 'me'))];
    for (const m of msgs) if (m.think != null) this.#think[m.id] = m.think;
    if (t) Object.assign(t, { ...s.thread, unread: t.unread, messages: msgs });
    else c.threads.unshift({ ...s.thread, messages: msgs });
    if (s.run) c.gens[id] = { msgId: s.run.msgId, who: s.run.who, steer: false, model: s.run.model, runId: s.run.id };
    else if (!pending.length) delete c.gens[id];
    c.queues[id] = s.queue;
    this.#loaded.add(id);
    // replay what arrived while loading, skipping what the snapshot already contains
    const buf = this.#buffer.get(id) ?? [];
    this.#buffer.delete(id);
    if (s.boot === this.#boot) for (const e of buf) if ((e.seq as number) > s.cursor) this.#applyNow(e);
  }

  async resyncAll(restarted = false) {
    try {
      invalidateCoding();
      if (restarted) this.#buffer.clear();
      await this.loadList();
      const c = this.#c;
      const ids = new Set([...this.#loaded].filter((id) => c.thread(id)));
      ids.add(c.activeId);
      await Promise.all([...ids].filter((id) => !this.#creating.has(id)).map((id) => this.load(id)));
    } catch { /* the next reconnect tries again */ }
  }

  // ---- events --------------------------------------------------------------------
  apply(e: ServerEvent) {
    const cid = e.conversationId as string | undefined;
    // conversation-level list events apply now; per-conversation ones wait for a loading snapshot
    if (cid && this.#buffer.has(cid) && !e.type.startsWith('conversation.')) {
      const buf = this.#buffer.get(cid)!;
      buf.push(e);
      if (buf.length > MAX_BUFFERED) {
        // the snapshot is taking too long: drop this load and its buffer, take a fresh one
        this.#loadGen.set(cid, (this.#loadGen.get(cid) ?? 0) + 1);
        this.#buffer.delete(cid);
        this.#scheduleResync(cid);
      }
      return;
    }
    this.#applyNow(e);
  }

  #applyNow(e: ServerEvent) {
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
        this.#loaded.delete(t.id);
        this.#buffer.delete(t.id);
        this.#fails.delete(t.id);
        clearTimeout(this.#retryTimers.get(t.id));
        this.#retryTimers.delete(t.id);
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
        c.gens[t.id] = { msgId: r.msgId, who: r.who, steer: false, model: r.model, runId: r.id };
        break;
      }
      case 'delta': {
        if (!t || !this.#loaded.has(t.id)) break;
        const m = t.messages.find((x) => x.id === e.messageId);
        if (!m) { this.#scheduleResync(t.id); break; }
        if (typeof e.thinking === 'string') {
          const have = this.#think[m.id] ?? '';
          const end = e.tlen as number, start = end - e.thinking.length;
          if (have.length === start) { this.#think[m.id] = have + e.thinking; m.thoughts = splitThoughts(this.#think[m.id]); }
          else if (have.length < start) this.#scheduleResync(t.id); // missed something
          // have.length >= end: already applied (e.g. contained in the snapshot)
        }
        if (typeof e.text === 'string') {
          const end = e.len as number, start = end - e.text.length;
          if (m.text.length === start) m.text += e.text;
          else if (m.text.length < start) { this.#scheduleResync(t.id); break; }
          if (e.state) m.state = e.state as Msg['state'];
        }
        break;
      }
      case 'run.finished': {
        if (!t) break;
        const g = c.gens[t.id];
        // only clear the generation this event is about (never a newer one)
        if (g && (g.runId === e.runId || (!g.runId && g.msgId && g.msgId === (e.message as ServerMsg | undefined)?.id))) delete c.gens[t.id];
        const m = e.message as ServerMsg | undefined;
        if (m && this.#loaded.has(t.id)) this.#upsert(t, m);
        if (m && t.id !== c.activeId && e.status === 'completed') t.unread++;
        if (e.status === 'failed' && m?.error && t.id === c.activeId) toast(m.error);
        break;
      }
      case 'parts': {
        // tool chips / artifact references while a reply runs (the final message carries them too)
        if (!t || !this.#loaded.has(t.id)) break;
        const m = t.messages.find((x) => x.id === e.messageId);
        if (m) m.parts = e.parts as Msg['parts'];
        break;
      }
      case 't3.changed': invalidateCoding(); break;
      case 'queue': if (cid) c.queues[cid] = e.queue as Queued[]; break;
      case 'models.changed': case 'settings': void this.loadModels(); break;
    }
  }

  #upsert(t: Thread, m: ServerMsg) {
    if (m.think != null) this.#think[m.id] = m.think;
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
    setTimeout(() => { this.#resync.delete(id); void this.load(id).catch(() => {}); }, 250);
  }

  // ---- commands ------------------------------------------------------------------
  #config(t: Thread) {
    const c = this.#c;
    const persona = t.kind === 'persona' && t.members[0] ? { agentId: t.members[0], system: personaSystem(t.members[0]) ?? '' } : undefined;
    const agentModel = t.kind === 'persona' ? agentById(t.members[0])?.modelId : undefined;
    const modelId = agentModel && models.some((m) => m.id === agentModel) ? agentModel : c.modelId;
    return { modelId, effort: c.effort, ...(persona?.system ? { persona } : {}) };
  }

  #uploads = new Map<string, XMLHttpRequest>();
  upload(files: File[]) {
    const c = this.#c, tid = c.activeId;
    for (const file of files) {
      const pending = c.pendings[tid] ?? [];
      if (pending.length >= 8) { toast('Up to 8 attachments per message'); break; }
      if (!file.size || file.size > 20 * 1024 * 1024) { toast('Files must be between 1 byte and 20 MB'); continue; }
      const id = uid('upload');
      const local = file.type.startsWith('image/') ? URL.createObjectURL(file) : null;
      c.pendings[tid] = [...pending, { id, kind: local ? 'image' : 'file', name: file.name, meta: 'Uploading 0%', uploadProgress: 0, ...(local ? { thumb: `url(${local})` } : {}) }];
      const xhr = new XMLHttpRequest();
      this.#uploads.set(id, xhr);
      const current = () => c.pendings[tid]?.find((a) => a.id === id);
      const fail = (message: string) => { const a = current(); if (a) { a.uploadError = message; a.meta = message; a.uploadProgress = undefined; } this.#uploads.delete(id); };
      xhr.open('POST', `/api/uploads?name=${encodeURIComponent(file.name)}`);
      xhr.timeout = 120_000;
      xhr.setRequestHeader('content-type', 'application/octet-stream');
      xhr.upload.onprogress = (e) => { const a = current(); if (a && e.lengthComputable) { a.uploadProgress = Math.round(e.loaded / e.total * 100); a.meta = a.uploadProgress === 100 ? 'Validating…' : `Uploading ${a.uploadProgress}%`; } };
      xhr.onerror = () => fail('Upload failed; remove and retry');
      xhr.ontimeout = () => fail('Upload timed out; remove and retry');
      xhr.onabort = () => { this.#uploads.delete(id); if (local) URL.revokeObjectURL(local); };
      xhr.onload = () => {
        this.#uploads.delete(id);
        let result: Attachment & { message?: string };
        try { result = JSON.parse(xhr.responseText); } catch { fail('Upload failed'); return; }
        if (xhr.status !== 201) { fail(result.message ?? 'Upload rejected'); return; }
        const a = current();
        if (a) Object.assign(a, result, { uploadProgress: undefined, uploadError: undefined });
        else void api(`/api/attachments/${result.id}`, { method: 'DELETE' }).catch(() => {});
        if (local) URL.revokeObjectURL(local);
      };
      xhr.send(file);
    }
  }
  removeUpload(id: string) {
    const xhr = this.#uploads.get(id);
    if (xhr) xhr.abort();
    else if (id.startsWith('att_')) void api(`/api/attachments/${id}`, { method: 'DELETE' }).catch((e) => toast(e.message));
  }

  send(text: string, mode: SendMode, over?: { effort?: Effort; speed?: Speed }): boolean {
    const c = this.#c;
    const t = text.trim();
    if (!t && !c.pending.length) return false;
    if (c.pending.some((a) => a.uploadProgress != null || a.uploadError || !a.id.startsWith('att_'))) { toast('Wait for uploads to finish; remove any failed or demo attachments'); return false; }
    const attachments = [...c.pending];
    c.pending = [];
    const th = c.active;
    const reply = c.replyTo;
    const body = reply ? `> ${reply.text.split('\n')[0].slice(0, 90)}\n\n${t}` : t;
    c.replyTo = null; c.drafts[th.id] = '';
    const busy = !!c.gens[th.id] || !!c.compactingIds[th.id];
    const rid = requestId();
    let tmpId: string | null = null;
    if (!busy || mode === 'interrupt') {
      tmpId = `tmp_${rid}`;
      th.messages.push({ id: tmpId, author: 'me', text: body, at: Date.now(), state: 'done', attachments });
      if (!busy) c.gens[th.id] = { msgId: null, who: th.kind === 'persona' ? th.members[0] : 'assistant', steer: false, model: c.modelId };
    }
    const dropTmp = () => { if (!tmpId) return; const i = th.messages.findIndex((m) => m.id === tmpId); if (i >= 0) th.messages.splice(i, 1); };
    const cfg = this.#config(th);
    void Promise.resolve(this.#creating.get(th.id))
      .then(() => api<{ status: string; message?: ServerMsg; runId?: string }>(`/api/conversations/${encodeURIComponent(th.id)}/messages`, {
        method: 'POST',
        body: { requestId: rid, text: body, attachmentIds: attachments.map((a) => a.id), mode: c.compactingIds[th.id] ? 'queue' : mode, ...cfg, ...(over?.effort ? { effort: over.effort } : {}) }
      }))
      .then((res) => {
        if (res.status === 'queued') {
          // the server was busy after all: it's a queue card now, not a message; resync the busy state
          dropTmp();
          if (!busy) void this.load(th.id).catch(() => {});
          return;
        }
        if (res.message && tmpId) {
          const i = th.messages.findIndex((m) => m.id === tmpId);
          if (i >= 0) { if (th.messages.some((m) => m.id === res.message!.id)) th.messages.splice(i, 1); else th.messages[i] = res.message; }
        }
        const g = c.gens[th.id];
        if (res.runId && g && !g.runId) g.runId = res.runId;
      })
      .catch((e: Error) => {
        dropTmp();
        if (!busy && !c.gens[th.id]?.runId) delete c.gens[th.id];
        if (!c.drafts[th.id]) c.drafts[th.id] = t;
        c.pendings[th.id] = [...(c.pendings[th.id] ?? []), ...attachments];
        toast(e.message || 'Could not send');
      });
    return true;
  }

  stop() {
    const id = this.#c.activeId;
    const runId = this.#c.gens[id]?.runId;
    void api(`/api/conversations/${encodeURIComponent(id)}/stop`, { method: 'POST', body: runId ? { runId } : {} }).catch((e) => toast(e.message));
  }

  select(id: string) { if (!this.#loaded.has(id) && !this.#creating.has(id)) void this.load(id).catch((e) => toast(e.message)); }

  newChat() {
    const c = this.#c;
    const blank = c.threads.find((t) => t.kind === 'chat' && t.messages.length === 0);
    if (blank) { c.activeId = blank.id; return; }
    const id = uid('c');
    c.threads.unshift({ id, kind: 'chat', title: 'New chat', members: [], messages: [], pinned: false, updatedAt: Date.now(), unread: 0 });
    c.activeId = id;
    this.#loaded.add(id);
    const p = api('/api/conversations', { method: 'POST', body: { id, kind: 'chat' } }).catch((e) => toast(e.message)).finally(() => this.#creating.delete(id));
    this.#creating.set(id, p);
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

  async unqueue(id: string) {
    const c = this.#c, threadId = c.activeId;
    try {
      const q = await api<{ text: string; attachments: Attachment[] }>(`/api/queue/${encodeURIComponent(id)}`, { method: 'DELETE', retries: 0 });
      c.queues[threadId] = (c.queues[threadId] ?? []).filter((x) => x.id !== id);
      return q;
    } catch (e) {
      void this.load(threadId).catch(() => {});
      toast((e as Error).message);
      return undefined;
    }
  }

  async editQueued(id: string) {
    const c = this.#c, threadId = c.activeId;
    const q = await this.unqueue(id);
    if (!q) return false;
    // The server has released these reservations: the composer may now resend/remove them.
    c.drafts[threadId] = q.text;
    c.pendings[threadId] = [...(c.pendings[threadId] ?? []), ...q.attachments];
    return c.activeId === threadId;
  }

  sendQueuedNow(id: string) { void api(`/api/queue/${encodeURIComponent(id)}/send-now`, { method: 'POST', retries: 0 }).catch((e) => toast(e.message)); }

  regenerate(id: string) {
    const t = this.#c.active;
    void api(`/api/messages/${encodeURIComponent(id)}/regenerate`, { method: 'POST', body: { requestId: requestId(), ...this.#config(t) } }).catch((e) => toast(e.message));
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
    if (t.messages.find((m) => m.id === id)?.attachments?.length) { toast('Editing attached messages is not supported yet; resend the text and files in a new turn'); return false; }
    if (!text.trim() || !t.messages.some((m) => m.id === id)) return false;
    void api(`/api/messages/${encodeURIComponent(id)}/edit`, { method: 'POST', body: { requestId: requestId(), text: text.trim(), ...this.#config(t) } }).catch((e) => toast(e.message));
    return true;
  }

  async compact() {
    const c=this.#c, id=c.activeId;
    if(c.compactingIds[id]) return;
    c.compactingIds[id]=true;
    try { await api(`/api/conversations/${encodeURIComponent(id)}/compact`,{method:'POST',retries:0}); }
    catch(e) { toast((e as Error).message); }
    finally { delete c.compactingIds[id]; }
  }

  notYet(what: string) { toast(`${what} isn't in the server version yet`); }
}
