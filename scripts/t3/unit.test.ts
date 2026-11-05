import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { T3Client, T3Error, normalizeSnapshot, watchEvents, WatchManager } from '../../src/lib/server/t3/index.js';
import type { Snapshot, ThreadState } from '../../src/lib/server/t3/index.js';
import { NtfyNotifier, NotificationError, notify } from '../../src/lib/server/notify/index.js';

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../../spikes/t3/evidence/${name}-snapshot.json`, import.meta.url), 'utf8')).data as Snapshot;
const config = { baseUrl: 'http://127.0.0.1:3773', mcpToken: 'mcp-secret', observeToken: 'observe-secret' };

test('spike state table: pending requests independent of run status; failure/interruption', () => {
  const question = normalizeSnapshot(fixture('question-pending'));
  assert.equal(question.status, 'running'); assert.equal(question.pending.length, 1); assert.equal(question.pending[0].kind, 'question'); assert(question.pending[0].questions?.[0].id);
  const approval = normalizeSnapshot(fixture('approval-pending'));
  assert.equal(approval.status, 'running'); assert.equal(approval.pending[0].kind, 'approval'); assert(approval.pending[0].prompt?.includes('approved.txt'));
  assert.equal(normalizeSnapshot(fixture('failure')).status, 'failed');
  assert.equal(normalizeSnapshot(fixture('interrupted')).status, 'interrupted');
  for (const status of ['queued', 'cancelled', 'rolled_back'] as const) {
    const s = fixture('failure'); s.projection.runs.at(-1)!.status = status;
    const state = normalizeSnapshot(s); assert.equal(state.rawStatus, status); assert.notEqual(state.status, 'completed');
  }
});
test('wake keys bind thread/run/request/status; no execution wakes before synchronization', () => {
  const state = normalizeSnapshot(fixture('question-pending'));
  assert.deepEqual(watchEvents({ ...state, connector: 'reconnecting' }), []);
  assert.deepEqual(watchEvents({ ...state, connector: 'stale' }).map(e => e.type), ['stale']);
  assert.deepEqual(watchEvents(state).map(e => e.type), ['started', 'question']);
  assert.notEqual(watchEvents(state)[0].key, watchEvents({ ...state, runId: 'new' })[0].key);
});
test('transport errors suppress secrets, refuse HTML and redirects; 401 classified', async () => {
  for (const [response, code] of [
    [new Response('secret SPA', { headers: { 'content-type': 'text/html' } }), 'protocol'],
    [new Response('token-secret', { status: 401 }), 'auth'],
    [new Response('private error', { status: 500 }), 'http']
  ] as const) {
    const client = new T3Client(config, { fetch: async () => response });
    await assert.rejects(client.snapshot('owned'), (e: unknown) => e instanceof T3Error && e.code === code && !String(e).includes('secret'));
    await client.close();
  }
  const client = new T3Client(config, { connectMcp: async () => { throw new Error('Bearer mcp-secret wsTicket=secret'); } });
  await assert.rejects(client.read('owned'), /details suppressed/); await client.close();
  assert.throws(() => new T3Client({ ...config, baseUrl: 'https://user:secret@example.com' }), T3Error);
});
test('missing production SDK reports exact dependency without an import/typecheck failure', async t => {
  if (existsSync(new URL('../../node_modules/@modelcontextprotocol/sdk/package.json', import.meta.url))) return t.skip('Production SDK has since been installed');
  const client = new T3Client(config);
  await assert.rejects(client.read('owned'), (e: unknown) => e instanceof T3Error && e.code === 'dependency' && e.message.includes('@modelcontextprotocol/sdk@1.32.2'));
  await client.close();
});
test('watch manager coalesces duplicate states and resumes persisted dedup keys', async () => {
  const state = normalizeSnapshot(fixture('failure'));
  const changes: string[] = [];
  let saved: import('../../src/lib/server/t3/watch.js').WatchCheckpoint | undefined;
  const source = { async *observe() { for (let i = 0; i < 5; i++) yield { type: 'state' as const, state }; } };
  const manager = new WatchManager(source, { debounceMs: 1, onChange: es => { changes.push(...es.map(e => e.type)); }, checkpoint: c => { saved = c; } });
  await manager.setWatched([{ threadId: state.threadId }]); await new Promise(r => setTimeout(r, 20)); await manager.close();
  assert.deepEqual(changes, ['failed']); assert(saved?.lastSequence);
  const resumed = new WatchManager(source, { onChange: es => { changes.push(...es.map(e => e.type)); }, checkpoint: () => {} });
  await resumed.setWatched([saved!]); await new Promise(r => setTimeout(r, 20)); await resumed.close(); assert.deepEqual(changes, ['failed']);
});
test('observer authentication failure stays separate from execution state', async () => {
  const snapshot = fixture('failure'); const states: ThreadState[] = [];
  const client = new T3Client(config, { fetch: async () => new Response('', { status: 401 }) });
  for await (const o of client.observe(snapshot.projection.thread.id)) if (o.type === 'state') states.push(o.state);
  assert.equal(states.at(-1)?.connector, 'auth_failed'); assert.equal(states.at(-1)?.status, 'idle');
  assert.deepEqual(watchEvents(states.at(-1)!).map(e => e.type), ['auth_failed']); await client.close();
});
test('ntfy topic endpoint: text body, headers, optional auth, unicode, short text, facade', async () => {
  const received: { url: string; headers: import('node:http').IncomingHttpHeaders; body: string }[] = [];
  const server = createServer(async (req, res) => {
    let body = ''; for await (const chunk of req) body += chunk;
    received.push({ url: req.url!, headers: req.headers, body }); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}');
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address(); assert(address && typeof address === 'object');
    const cfg = { server: `http://127.0.0.1:${address.port}`, topic: 'test-only', accessToken: 'test-bearer' };
    const notifier = new NtfyNotifier(cfg);
    await notifier.notify('workspace-secret', { title: 'Ready ✓', body: 'x'.repeat(700), priority: 4, tags: ['done'], url: 'https://nook.example/conversations/1' });
    assert.equal(received[0].url, '/test-only'); assert.equal(received[0].body.length, 500);
    assert.equal(received[0].headers.authorization, 'Bearer test-bearer'); assert.equal(received[0].headers.priority, '4'); assert.equal(received[0].headers.tags, 'done');
    assert.equal(received[0].headers.title, `=?UTF-8?B?${Buffer.from('Ready ✓').toString('base64')}?=`);
    assert.equal(received[0].headers.click, 'https://nook.example/conversations/1'); assert(!JSON.stringify(received).includes('workspace-secret'));
    await notify('w', { title: 'T', body: 'B' }, { ...cfg, accessToken: undefined }); assert.equal(received[1].headers.authorization, undefined);
    await assert.rejects(notifier.notify('w', { title: 'T', body: 'test-bearer' }), NotificationError);
    await assert.rejects(notifier.notify('w', { title: 'T', body: 'B', url: 'https://nook.example/?wsTicket=secret' }), NotificationError);
    const timeout = new NtfyNotifier({ ...cfg, timeoutMs: 5 }, async (_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('Bearer test-bearer')), { once: true });
    }));
    const keepAlive = setTimeout(() => {}, 100);
    try { await assert.rejects(timeout.notify('w', { title: 'T', body: 'B' }), (e: unknown) => e instanceof NotificationError && e.code === 'transport' && !String(e).includes('test-bearer')); } finally { clearTimeout(keepAlive); }
    const failed = new NtfyNotifier(cfg, async () => new Response('private transcript', { status: 403 }));
    await assert.rejects(failed.notify('w', { title: 'T', body: 'B' }), (e: unknown) => e instanceof NotificationError && e.status === 403);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});

test('Effect framing: arrays, every chunk value, ack/ping/pong, stale reconnect cursor', async () => {
  const initial = fixture('question-pending'); initial.snapshotSequence = 100;
  let snapshot = initial;
  const frames: Record<string, unknown>[] = [];
  const sockets: FakeSocket[] = [];
  let tickets = 0;
  class FakeSocket extends EventTarget {
    silent = false;
    constructor() { super(); queueMicrotask(() => this.dispatchEvent(new Event('open'))); }
    emit(data: unknown) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(data) })); }
    close() { this.dispatchEvent(new Event('close')); }
    send(data: string) {
      const frame = JSON.parse(data); frames.push(frame);
      if (frame._tag === 'Ping' && !this.silent) this.emit({ _tag: 'Pong' });
      if (frame.tag === 'orchestration.subscribeThread') {
        queueMicrotask(() => this.emit([
          { _tag: 'Ping' },
          { _tag: 'Chunk', requestId: frame.id, values: [{ kind: 'snapshot', ...snapshot }, { kind: 'synchronized' }] }
        ]));
        if (sockets.length === 1) setTimeout(() => {
          snapshot = structuredClone(initial); snapshot.snapshotSequence = 103;
          snapshot.projection.runs.at(-1)!.status = 'completed';
          for (const r of snapshot.projection.runtimeRequests) r.status = 'resolved';
          this.emit({ _tag: 'Chunk', requestId: frame.id, values: [
            ...[101, 102, 103].map(sequence => ({ kind: 'event', sequence,
              event: { threadId: initial.projection.thread.id, type: sequence === 103 ? 'future.event' : 'run.updated' } })),
            { kind: 'future-marker' }
          ] });
          this.silent = true;
        }, 10);
      }
    }
  }
  const client = new T3Client({ ...config, heartbeatMs: 10, staleAfterMs: 40, reconnectMinMs: 5, reconnectMaxMs: 5 }, {
    fetch: async url => {
      if (String(url).endsWith('/rpc')) { tickets++; return Response.json({ ticket: 'ticket-secret' }); }
      return Response.json(snapshot);
    }, webSocket: () => { const socket = new FakeSocket(); sockets.push(socket); return socket as unknown as WebSocket; }
  });
  const abort = new AbortController(); const deadline = setTimeout(() => abort.abort(), 2000);
  const events: number[] = []; let stale = false; let recovered = false;
  try {
    for await (const o of client.observe(initial.projection.thread.id, { signal: abort.signal })) {
      if (o.type === 'event') events.push(o.sequence);
      if (o.type === 'state' && o.state.connector === 'stale') { stale = true; assert.equal(o.state.status, 'completed'); }
      if (stale && o.type === 'state' && o.state.connector === 'live') { recovered = true; abort.abort(); }
    }
  } finally { clearTimeout(deadline); abort.abort(); await client.close(); }
  assert.deepEqual(events, [101, 102, 103]); assert(stale && recovered); assert.equal(tickets, 2);
  assert(frames.some(f => f._tag === 'Ack')); assert(frames.some(f => f._tag === 'Pong'));
  const subscribe = frames.filter(f => f.tag === 'orchestration.subscribeThread');
  assert.equal((subscribe[1].payload as { afterSequence: number }).afterSequence, 103);
  assert(!JSON.stringify(frames).includes('ticket-secret'));
});

test('watch debouncing retains start + terminal; checkpoint failure stops observation and reports error', async () => {
  const completed = normalizeSnapshot(fixture('failure')); completed.status = 'completed';
  const running = { ...completed, status: 'running' as const };
  const source = { async *observe(_id: string, options: { signal: AbortSignal }) {
    yield { type: 'state' as const, state: running }; yield { type: 'state' as const, state: completed };
    await new Promise<void>(resolve => options.signal.addEventListener('abort', () => resolve(), { once: true }));
  } };
  const changes: string[] = []; let reported = false;
  const manager = new WatchManager(source, { debounceMs: 1, onChange: es => { changes.push(...es.map(e => e.type)); },
    checkpoint: () => { throw new Error('storage secret'); }, onError: (_id, error) => { reported = true; assert(!String(error).includes('storage secret')); } });
  await manager.setWatched([{ threadId: running.threadId }]);
  await new Promise(r => setTimeout(r, 30)); await manager.close();
  assert(reported); assert.deepEqual(changes, ['started', 'completed']);
});
