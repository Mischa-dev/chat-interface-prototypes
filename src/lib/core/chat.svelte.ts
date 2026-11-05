/* ------------------------------------------------------------------------
 * Mock chat engine. Shapes the UI contract a real backend would fulfil:
 * streaming, thinking, steering, queueing, compaction, personas & groups.
 * Every run, queue and compaction is owned by a thread, so switching
 * threads never leaks work into the wrong conversation.
 * --------------------------------------------------------------------- */
import { seedThreads } from './seed';
import { agentById } from './agents.svelte';
import { modelById, models, providers } from './models';
import { planFor, personaReply, steerAcks, type Plan } from './replies';
import type { Attachment, Effort, Msg, Queued, SendMode, Speed, Thread } from './types';
import { sleep, uid } from './util';
import { toast } from './toast.svelte';
import { RemoteBridge } from './chat-remote.svelte';
import type { Session } from './remote';

type Over = { effort?: Effort; speed?: Speed };
interface Gen { msgId: string | null; who: string; steer: boolean; model: string }

const LIVE = new Set(['thinking', 'streaming']);
const DATA_KEY = 'nook.data.v1';
const NONE: Attachment[] = [];

const STATES = new Set(['done', 'thinking', 'streaming', 'stopped']);
const KINDS = new Set(['chat', 'persona', 'group']);
const str = (v: unknown) => typeof v === 'string';
const okAtt = (a: Attachment) => a && str(a.id) && str(a.name) && str(a.meta) && ['image', 'file', 'text', 'link'].includes(a.kind);
const strs = (v: unknown) => v === undefined || (Array.isArray(v) && v.every(str));
const okMsg = (m: Msg) => !!m && str(m.id) && str(m.author) && str(m.text) && typeof m.at === 'number' && STATES.has(m.state) && (!m.attachments || (Array.isArray(m.attachments) && m.attachments.every(okAtt)))
  && strs(m.thoughts) && strs(m.reactions) && (m.delivery === undefined || m.delivery === 'steered' || m.delivery === 'queued')
  && (m.artifact === undefined || (!!m.artifact && typeof m.artifact === 'object' && typeof m.artifact.progress === 'number'));
const okThread = (t: Thread) => !!t && str(t.id) && KINDS.has(t.kind) && str(t.title) && Array.isArray(t.members) && t.members.every(str) && Array.isArray(t.messages) && typeof t.updatedAt === 'number';

/** restore saved data; anything mid-reply when the page closed becomes 'stopped' (or is dropped if empty) */
function loadThreads(): { threads: Thread[]; drafts: Record<string, string>; queues: Record<string, Queued[]>; pendings: Record<string, Attachment[]> } | null {
  try {
    const raw = localStorage.getItem(DATA_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw);
    if (!Array.isArray(v?.threads)) return null;
    // recover record by record: a bad thread or message is dropped, not the whole history; ids stay unique
    const tids = new Set<string>();
    v.threads = (v.threads as Thread[]).filter((t) => okThread(t) && !tids.has(t.id) && !!tids.add(t.id));
    if (!v.threads.length) return null;
    for (const t of v.threads as Thread[]) {
      t.pinned = !!t.pinned; t.unread = typeof t.unread === 'number' ? t.unread : 0;
      const mids = new Set<string>();
      t.messages = t.messages.filter((m) => okMsg(m) && !mids.has(m.id) && !!mids.add(m.id));
      t.messages = t.messages.filter((m) => !(LIVE.has(m.state) && !m.text && m.author !== 'me'));
      for (const m of t.messages) {
        if (LIVE.has(m.state)) m.state = 'stopped';
        if (m.artifact && !(m.artifact.progress >= 1)) m.artifact = undefined; // never restore a half-built artifact
      }
    }
    const rec = <T,>(o: unknown, ok: (x: T) => boolean): Record<string, T> => {
      const out: Record<string, T> = {};
      if (o && typeof o === 'object') for (const [k, val] of Object.entries(o)) if (ok(val as T)) out[k] = val as T;
      return out;
    };
    return {
      threads: v.threads,
      drafts: rec<string>(v.drafts, str),
      queues: rec<Queued[]>(v.queues, (q) => Array.isArray(q) && q.every((x) => x && str(x.id) && str(x.text) && Array.isArray(x.attachments) && x.attachments.every(okAtt) && ['queued', 'compacting', 'no-steer', 'steering'].includes(x.reason))),
      pendings: rec<Attachment[]>(v.pendings, (p) => Array.isArray(p) && p.every(okAtt))
    };
  } catch { return null; }
}
const saved = typeof localStorage !== 'undefined' ? loadThreads() : null;

class Chat {
  threads = $state<Thread[]>(saved?.threads ?? seedThreads());
  activeId = $state(saved?.threads.find((t) => t.kind === 'chat' && !t.messages.length)?.id ?? saved?.threads[0]?.id ?? 'new');
  modelId = $state('opus');
  effort = $state<Effort>('high');
  speed = $state<Speed>('standard');
  drafts = $state<Record<string, string>>(saved?.drafts ?? {});
  /** attachments waiting in each thread's composer */
  pendings = $state<Record<string, Attachment[]>>(saved?.pendings ?? {});
  get pending(): Attachment[] { return this.pendings[this.activeId] ?? NONE; }
  set pending(v: Attachment[]) { this.pendings[this.activeId] = v; }
  addPending(a: Attachment) { this.pendings[this.activeId] = [...(this.pendings[this.activeId] ?? []), a]; }
  replyTo = $state<Msg | null>(null);
  gens = $state<Record<string, Gen>>({});
  queues = $state<Record<string, Queued[]>>(saved?.queues ?? {});
  compactingIds = $state<Record<string, true>>({});
  #runs: Record<string, number> = {};
  #saveT = 0;
  #dirty = false;

  /** write the latest snapshot now (also used on pagehide) */
  #flush = () => {
    if (!this.#dirty || this.remote) return; // server mode: the server is the store
    clearTimeout(this.#saveT); this.#saveT = 0;
    const strip = (a: Attachment) => (a.thumb?.includes('blob:') ? { ...a, thumb: undefined } : a);
    const snap = $state.snapshot(this.threads).map((t) => ({ ...t, messages: t.messages.map((m) => (m.attachments ? { ...m, attachments: m.attachments.map(strip) } : m)) }));
    const pendings = Object.fromEntries(Object.entries($state.snapshot(this.pendings)).map(([k, v]) => [k, v.map(strip)]));
    try { localStorage.setItem(DATA_KEY, JSON.stringify({ threads: snap, drafts: $state.snapshot(this.drafts), queues: $state.snapshot(this.queues), pendings })); this.#dirty = false; } catch (e) { console.warn('nook: could not save chats', e); }
  };

  constructor() {
    $effect.root(() => {
      $effect(() => {
        // track everything we persist, then throttle: at most one write per second, never starved by streaming
        void $state.snapshot(this.threads); void $state.snapshot(this.drafts); void $state.snapshot(this.queues); void $state.snapshot(this.pendings);
        this.#dirty = true;
        if (!this.#saveT) this.#saveT = window.setTimeout(this.#flush, 1000);
      });
    });
    if (typeof window !== 'undefined') {
      addEventListener('pagehide', this.#flush);
      document.addEventListener('visibilitychange', () => { if (document.hidden) this.#flush(); });
    }
  }

  // ---- mode: a nook server behind the page (real models) or the local mock demo ----------
  /** set when a nook server answers; every action then goes through it */
  remote = $state<RemoteBridge | null>(null);
  async bootRemote(s: Session) {
    const r = new RemoteBridge(this, s);
    this.remote = r;
    this.threads = [];
    this.queues = {};
    this.gens = {};
    this.drafts = {};
    this.pendings = {};
    await r.boot();
  }
  bootMock() {
    // queues restored from a previous session resume on their own (nothing is running after a reload)
    for (const id of Object.keys(this.queues)) if (this.queues[id]?.length) void this.#drain(id);
  }
  resetData() { try { localStorage.removeItem(DATA_KEY); localStorage.removeItem('nook.agents.v1'); localStorage.removeItem('nook.artifacts.v1'); } catch { /* */ } location.reload(); }

  active = $derived(this.threads.find((t) => t.id === this.activeId) ?? this.threads[0]);
  model = $derived(modelById(this.modelId));
  provider = $derived(providers[this.model.provider]);
  gen = $derived(this.gens[this.activeId] ?? null);
  busy = $derived(!!this.gens[this.activeId]);
  typing = $derived(this.gens[this.activeId]?.who ?? null);
  queue = $derived(this.queues[this.activeId] ?? []);
  compacting = $derived(!!this.compactingIds[this.activeId]);
  /** can the reply running in the active thread be steered? (captured at run start) */
  canSteer = $derived(this.gens[this.activeId]?.steer ?? this.model.caps.steer);
  draft = $derived(this.drafts[this.activeId] ?? '');
  models = models;

  setDraft(v: string) { this.drafts[this.activeId] = v; }
  thread(id: string) { return this.threads.find((t) => t.id === id); }
  select(id: string) {
    const t = this.thread(id);
    if (!t) return;
    this.activeId = id; t.unread = 0; this.replyTo = null;
    this.remote?.select(id);
  }
  newChat() {
    if (this.remote) return this.remote.newChat();
    const blank = this.threads.find((t) => t.kind === 'chat' && t.messages.length === 0);
    if (blank) { this.select(blank.id); return; }
    const t: Thread = { id: uid('c'), kind: 'chat', title: 'New chat', members: [], messages: [], pinned: false, updatedAt: Date.now(), unread: 0 };
    this.threads.unshift(t);
    this.select(t.id);
  }
  togglePin(id: string) { if (this.remote) return this.remote.togglePin(id); const t = this.thread(id); if (t) t.pinned = !t.pinned; }
  removeThread(id: string) {
    if (this.remote) return this.remote.removeThread(id);
    const i = this.threads.findIndex((t) => t.id === id);
    if (i < 0) return;
    this.#cancel(id);
    this.#endCompact(id);
    const [gone] = this.threads.splice(i, 1);
    if (this.activeId === id) this.newChat();
    toast(`Deleted “${gone.title}”`, { label: 'Undo', run: () => { this.threads.splice(Math.min(i, this.threads.length), 0, gone); void this.#drain(gone.id); } });
  }

  // ---- model controls ---------------------------------------------------
  setModel(id: string) {
    this.modelId = id;
    const caps = this.model.caps;
    if (caps.effort.length && !caps.effort.includes(this.effort)) this.effort = caps.effort[caps.effort.length - 1];
    if (!caps.fast) this.speed = 'standard';
  }
  cycleEffort() {
    const e = this.model.caps.effort;
    if (!e.length) return toast(`${this.model.short} has no effort setting`);
    this.effort = e[(e.indexOf(this.effort) + 1) % e.length];
  }
  toggleFast() {
    if (!this.model.caps.fast) return toast(`${this.model.short} has no fast mode`);
    this.speed = this.speed === 'fast' ? 'standard' : 'fast';
  }

  // ---- sending ------------------------------------------------------------
  /** The send button never refuses: it sends, steers, or queues — always into the active thread. */
  send(text: string, mode: SendMode = 'steer', over?: Over) {
    if (this.remote) return this.remote.send(text, mode, over);
    const t = text.trim();
    const atts = [...this.pending];
    if (!t && !atts.length) return false;
    const th = this.active;
    const reply = this.replyTo;
    this.pending = []; this.replyTo = null; this.drafts[th.id] = '';
    const body = reply ? `> ${reply.text.split('\n')[0].slice(0, 90)}\n\n${t}` : t;
    const g = this.gens[th.id];

    if (this.compactingIds[th.id]) return this.#enqueue(th.id, { text: body, attachments: atts, reason: 'compacting', over });
    if (!g) { this.#post(th, body, atts, undefined, over); return true; }
    if (mode === 'queue') return this.#enqueue(th.id, { text: body, attachments: atts, reason: 'queued', over });
    if (mode === 'interrupt') { this.#cancel(th.id); this.#post(th, body, atts, undefined, over); return true; }
    if (!g.steer) {
      toast(`${modelById(g.model).short} can't be steered mid-reply, so this was queued`);
      return this.#enqueue(th.id, { text: body, attachments: atts, reason: 'no-steer', over });
    }
    this.#steer(th, body, atts, over);
    return true;
  }

  #enqueue(threadId: string, q: Omit<Queued, 'id'>) {
    this.queues[threadId] = [...(this.queues[threadId] ?? []), { id: uid('q'), ...q }];
    return true;
  }
  unqueue(id: string) {
    if (this.remote) { void this.remote.unqueue(id); return; }
    const list = this.queues[this.activeId] ?? [];
    const q = list.find((x) => x.id === id);
    this.queues[this.activeId] = list.filter((x) => x.id !== id);
    return q;
  }
  async editQueued(id: string) {
    if (this.remote) return this.remote.editQueued(id);
    const q = this.unqueue(id);
    if (q) { this.setDraft(q.text); this.pending = [...this.pending, ...q.attachments]; }
    return !!q;
  }
  sendQueuedNow(id: string) {
    if (this.remote) return this.remote.sendQueuedNow(id);
    const th = this.active;
    const q = this.unqueue(id);
    if (!q) return;
    const g = this.gens[th.id];
    if (g && g.steer) this.#steerNow(th, q.text, q.attachments, q.over);
    else if (!g && !this.compactingIds[th.id]) this.#post(th, q.text, q.attachments, undefined, q.over);
    else this.queues[th.id] = [q, ...(this.queues[th.id] ?? [])];
  }

  #post(th: Thread, text: string, attachments: Attachment[], delivery?: Msg['delivery'], over?: Over) {
    th.messages.push({ id: uid('m'), author: 'me', text, at: Date.now(), state: 'done', attachments: attachments.length ? attachments : undefined, delivery });
    th.updatedAt = Date.now();
    if (th.kind === 'chat' && th.messages.length === 1) th.title = text.length > 40 ? text.slice(0, 38).trimEnd() + '…' : text || 'Attachment';
    void this.#respond(th, text, { over });
  }

  /** steer = deliver at the next natural pause (end of a thought or sentence) */
  #steer(th: Thread, text: string, attachments: Attachment[], over?: Over) {
    if (this.gens[th.id]?.msgId) { this.#enqueue(th.id, { text, attachments, reason: 'steering', over }); return; }
    this.#steerNow(th, text, attachments, over);
  }
  #steerNow(th: Thread, text: string, attachments: Attachment[], over?: Over) {
    const g = this.gens[th.id];
    const cur = g?.msgId ? th.messages.find((m) => m.id === g.msgId) : undefined;
    this.#bump(th.id);
    if (cur) {
      if (cur.text) { cur.state = 'done'; cur.steeredAt = Date.now(); }
      else th.messages.splice(th.messages.indexOf(cur), 1);
    }
    delete this.gens[th.id];
    th.messages.push({ id: uid('m'), author: 'me', text, at: Date.now(), state: 'done', attachments: attachments.length ? attachments : undefined, delivery: 'steered' });
    void this.#respond(th, text, { ack: steerAcks[Math.floor(Math.random() * steerAcks.length)], over });
  }

  #bump(threadId: string) { return (this.#runs[threadId] = (this.#runs[threadId] ?? 0) + 1); }

  /** cancel whatever runs in a thread, leaving partial text as 'stopped' */
  #cancel(threadId: string) {
    this.#bump(threadId);
    const g = this.gens[threadId];
    delete this.gens[threadId];
    const th = this.thread(threadId);
    if (!g || !th) return;
    const m = g.msgId ? th.messages.find((x) => x.id === g.msgId) : undefined;
    if (m) {
      if (m.artifact && m.artifact.progress < 1) m.artifact = undefined;
      if (!m.text) th.messages.splice(th.messages.indexOf(m), 1); else m.state = 'stopped';
    }
  }

  stop() {
    if (this.remote) return this.remote.stop();
    const id = this.activeId;
    if (!this.gens[id]) return;
    this.#cancel(id);
    void this.#drain(id);
  }

  /** each compaction owns a token; deleting/clearing the thread invalidates it, so a stale one can't finish a newer one */
  #compactTok: Record<string, number> = {};
  #endCompact(id: string) { delete this.#compactTok[id]; delete this.compactingIds[id]; }
  async compact() {
    if (this.remote) return this.remote.notYet('Compaction');
    const th = this.active;
    if (this.compactingIds[th.id]) return;
    const tok = Math.random();
    this.#compactTok[th.id] = tok;
    this.compactingIds[th.id] = true;
    await sleep(2600);
    if (this.#compactTok[th.id] !== tok) return; // deleted, cleared or superseded meanwhile
    this.#endCompact(th.id);
    if (!this.thread(th.id)) return;
    th.messages.push({ id: uid('m'), author: 'system', text: 'Context compacted · 48k → 9k tokens', at: Date.now(), state: 'done' });
    void this.#drain(th.id);
  }

  /** empty a thread: stops its reply and compaction and drops its queue (undoable) */
  clear(threadId = this.activeId) {
    if (this.remote) return this.remote.notYet('Clearing a chat');
    const th = this.thread(threadId);
    if (!th) return;
    this.#cancel(threadId);
    this.#endCompact(threadId);
    const msgs = th.messages.splice(0);
    const queue = this.queues[threadId] ?? [];
    delete this.queues[threadId];
    toast('Cleared', { label: 'Undo', run: () => { if (!th.messages.length) th.messages.push(...msgs); if (queue.length) this.queues[threadId] = [...queue, ...(this.queues[threadId] ?? [])]; void this.#drain(threadId); } });
  }

  async #drain(threadId: string) {
    if (this.remote) return;
    await sleep(350);
    const list = this.queues[threadId];
    if (this.gens[threadId] || this.compactingIds[threadId] || !list?.length || !this.thread(threadId)) return;
    const [q, ...rest] = list;
    this.queues[threadId] = rest;
    const th = this.thread(threadId);
    if (th) this.#post(th, q.text, q.attachments, q.reason === 'steering' ? 'steered' : 'queued', q.over);
  }

  // ---- message actions ----------------------------------------------------
  regenerate(id: string) {
    if (this.remote) return this.remote.regenerate(id);
    const th = this.active;
    const i = th.messages.findIndex((m) => m.id === id);
    if (i < 0) return;
    const author = th.messages[i].author;
    this.#cancel(th.id);
    const prev = [...th.messages.slice(0, i)].reverse().find((m) => m.author === 'me');
    th.messages.splice(i);
    void this.#respond(th, prev?.text ?? '', { only: th.kind === 'group' ? author : undefined });
  }
  remove(id: string) {
    if (this.remote) return this.remote.remove(id);
    const th = this.active;
    const wasRunning = this.gens[th.id]?.msgId === id;
    if (wasRunning) this.#cancel(th.id);
    const i = th.messages.findIndex((m) => m.id === id); // re-find: cancel may have removed it
    if (wasRunning) void this.#drain(th.id);
    if (i < 0) return;
    const [gone] = th.messages.splice(i, 1);
    if (!gone) return;
    toast('Message deleted', { label: 'Undo', run: () => th.messages.splice(Math.min(i, th.messages.length), 0, gone) });
  }
  react(id: string, emoji: string) {
    if (this.remote) return this.remote.react(id, emoji);
    const m = this.active.messages.find((x) => x.id === id);
    if (!m) return;
    const r = m.reactions ?? [];
    m.reactions = r.includes(emoji) ? r.filter((x) => x !== emoji) : [...r, emoji];
  }
  /** returns false when the message no longer exists in the active thread */
  editMessage(id: string, text: string) {
    if (this.remote) return this.remote.editMessage(id, text);
    const th = this.active;
    const i = th.messages.findIndex((m) => m.id === id);
    if (i < 0 || !text.trim()) return false;
    this.#cancel(th.id);
    th.messages.splice(i + 1);
    th.messages[i].text = text.trim();
    th.messages[i].edited = true;
    void this.#respond(th, text);
    return true;
  }
  branch(id: string) {
    if (this.remote) return this.remote.notYet('Branching');
    const th = this.active;
    const i = th.messages.findIndex((m) => m.id === id);
    const copy: Thread = { ...structuredClone($state.snapshot(th)), id: uid('c'), title: `${th.title} (branch)`, pinned: false, updatedAt: Date.now(), unread: 0 };
    copy.messages = copy.messages.slice(0, i + 1).map((m) => (LIVE.has(m.state) ? { ...m, state: m.text ? 'stopped' : 'done' } : m));
    this.threads.unshift(copy);
    this.select(copy.id);
    toast('Branched into a new chat');
  }

  // ---- generation -------------------------------------------------------------
  async #respond(th: Thread, prompt: string, o: { ack?: string; only?: string; over?: Over } = {}) {
    const tid = th.id;
    const run = this.#bump(tid);
    const alive = () => this.#runs[tid] === run;
    const speakers = th.kind === 'chat' ? ['assistant'] : th.kind === 'persona' ? th.members : (o.only ? [o.only] : this.#pickSpeakers(th, prompt));
    const fast = (o.over?.speed ?? this.speed) === 'fast' ? 0.55 : 1;
    const effortMul = ({ low: 0.5, medium: 0.8, high: 1, max: 1.4 } as const)[o.over?.effort ?? this.effort];
    let ack = o.ack;
    /** a pending steer is taken at a boundary: finish this message cleanly and answer the steer */
    const takeSteer = (msg: Msg) => {
      const list = this.queues[tid] ?? [];
      const s = list.find((q) => q.reason === 'steering');
      if (!s) return false;
      this.queues[tid] = list.filter((q) => q !== s);
      msg.state = msg.text ? 'done' : 'stopped';
      if (!msg.text) th.messages.splice(th.messages.indexOf(msg), 1); else msg.steeredAt = Date.now();
      delete this.gens[tid];
      this.#steerNow(th, s.text, s.attachments, s.over);
      return true;
    };
    for (const who of speakers) {
      if (!alive()) return;
      const agent = agentById(who);
      const plan: Plan = agent ? personaReply(who) : planFor(prompt);
      const model = agent ? modelById(agent.modelId) : this.model;
      // mark the run busy *before* any await so the UI can stop/steer it
      this.gens[tid] = { msgId: null, who, steer: model.caps.steer, model: model.id };
      if (agent) await sleep(500 + Math.random() * 700);
      if (!alive()) return;
      th.messages.push({ id: uid('m'), author: who, text: '', at: Date.now(), state: plan.thoughts.length ? 'thinking' : 'streaming', modelId: model.id, thoughts: [], thinkingMs: 0 });
      const msg = th.messages[th.messages.length - 1];
      this.gens[tid] = { msgId: msg.id, who, steer: model.caps.steer, model: model.id };
      const t0 = Date.now();
      for (const th0 of plan.thoughts) {
        await sleep((520 + Math.random() * 380) * model.think * effortMul * fast);
        if (!alive()) return;
        msg.thoughts!.push(th0);
        if (takeSteer(msg)) return;
      }
      msg.thinkingMs = Date.now() - t0;
      msg.state = 'streaming';
      const text = (ack ? `*${ack}* ` : '') + plan.text;
      ack = undefined;
      const tokens = text.match(/\s+|[^\s]+/g) ?? [];
      let i = 0;
      while (i < tokens.length) {
        if (!alive()) return;
        const burst = 1 + Math.floor(Math.random() * 3);
        for (let k = 0; k < burst && i < tokens.length; k++) msg.text += tokens[i++];
        if (/[.!?:]\s*$|\n\n$/.test(msg.text) && takeSteer(msg)) return;
        await sleep(model.tick * fast * (0.6 + Math.random() * 0.9) + (/[.!?:]\s*$/.test(msg.text) ? 60 : 0));
      }
      if (!alive()) return;
      if (plan.artifact) {
        msg.artifact = { id: uid('a'), ...plan.artifact, progress: 0 };
        while (msg.artifact.progress < 1) {
          await sleep(90);
          if (!alive()) return;
          msg.artifact.progress = Math.min(1, msg.artifact.progress + 0.05 + Math.random() * 0.06);
        }
      }
      msg.state = 'done';
      th.updatedAt = Date.now();
      if (tid !== this.activeId) th.unread++;
    }
    if (!alive()) return;
    delete this.gens[tid];
    void this.#drain(tid);
  }

  #rr: Record<string, number> = {};
  #pickSpeakers(th: Thread, prompt: string) {
    const mode = th.replyMode ?? 'mentioned';
    if (mode === 'all') return [...th.members];
    if (mode === 'round') { const i = (this.#rr[th.id] = ((this.#rr[th.id] ?? -1) + 1) % th.members.length); return [th.members[i]]; }
    // relevant: whoever is named, otherwise the best-suited single agent (random in the mock)
    const p = prompt.toLowerCase();
    const named = th.members.filter((id) => { const n = (agentById(id)?.name ?? id).toLowerCase().trim(); return !!n && p.includes(n); });
    return named.length ? named : [th.members[Math.floor(Math.random() * th.members.length)]];
  }
}

export const chat = new Chat();
