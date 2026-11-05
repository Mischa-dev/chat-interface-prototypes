/** Explicit opt-in live acceptance test. Run with the spike's tsx; never installs packages. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { T3Client, WatchManager } from '../../src/lib/server/t3/index.js';
import type { McpSession, Observation, T3Config, ThreadState } from '../../src/lib/server/t3/index.js';

if (process.env.T3_LIVE_TEST !== '1') throw new Error('Set T3_LIVE_TEST=1; this creates tiny paid test turns');
const root = resolve(import.meta.dirname, '../..');
const scratch = mkdtempSync('/tmp/nook-t3-connector-test-');
mkdirSync(scratch, { recursive: true, mode: 0o700 }); chmodSync(scratch, 0o700);
const cli = (...args: string[]) => execFileSync('t3', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const sessions = () => JSON.parse(cli('auth', 'session', 'list', '--json')) as { id?: string; sessionId?: string; label?: string; client?: { label?: string } }[];
const before = new Set(sessions().map(s => s.id ?? s.sessionId));
const issued: string[] = [];
const evidence: string[] = [];
let projectPath: string | undefined;
let client: T3Client | undefined;
let admin: McpSession | undefined;
const aborts: AbortController[] = [];
const observers: Promise<void>[] = [];
const launches: { threadId: string; runId: string | null }[] = [];
const write = (name: string, text: string) => { writeFileSync(`${scratch}/${name}`, text, { mode: 0o600 }); chmodSync(`${scratch}/${name}`, 0o600); };
const check = (label: string) => { evidence.push(label); console.log('PASS', label); };
const connectMcp = async (config: T3Config): Promise<McpSession> => {
  // Load the exact already-installed spike SDK; app production import remains unchanged.
  const dir = process.env.T3_TEST_SDK_DIR ?? `${root}/spikes/t3/node_modules/@modelcontextprotocol/sdk/dist/esm/client`;
  const { Client } = await import(pathToFileURL(`${dir}/index.js`).href);
  const { StreamableHTTPClientTransport } = await import(pathToFileURL(`${dir}/streamableHttp.js`).href);
  const c = new Client({ name: 'nook-connector-live-test', version: '1' });
  await c.connect(new StreamableHTTPClientTransport(new URL('/mcp', config.baseUrl), { requestInit: { headers: { Authorization: `Bearer ${config.mcpToken}` } } }));
  return { callTool: (input, options) => c.callTool(input, undefined, options), close: () => c.close() };
};
const until = async (predicate: () => boolean, label: string, timeout = 60000) => {
  const end = Date.now() + timeout;
  while (!predicate()) { if (Date.now() > end) throw new Error(`Timed out: ${label}`); await new Promise(r => setTimeout(r, 30)); }
};
const completed = async (threadId: string, runId: string) => {
  for (let i = 0; i < 6; i++) { const r = await client!.wait({ threadId, runId, timeoutMs: 10000, untilDelegatedWorkSettled: true }); if (!r.timedOut) { assert.equal(r.status, 'completed'); return r; } }
  throw new Error('Run failed to complete');
};
try {
  for (const [file, audience] of [['mcp-token', ['--subject', 'mcp-client']], ['observe-token', []]] as const) {
    if (!existsSync(`${scratch}/${file}`)) write(file, cli('auth', 'session', 'issue', '--scope', 'orchestration:read', '--scope', 'orchestration:operate', '--ttl', '2h', '--label', 'nook-connector-test', ...audience, '--token-only').trim());
  }
  for (const s of sessions()) if (s.client?.label === 'nook-connector-test' && !before.has(s.id ?? s.sessionId)) issued.push((s.id ?? s.sessionId)!);
  write('session-ids.json', JSON.stringify(issued));
  assert.equal(issued.length, 2, 'Use a dedicated test secret directory/session pair');
  const config: T3Config = { baseUrl: 'http://127.0.0.1:3773',
    mcpToken: readFileSync(`${scratch}/mcp-token`, 'utf8').trim(), observeToken: readFileSync(`${scratch}/observe-token`, 'utf8').trim(),
    requestTimeoutMs: 20000, heartbeatMs: 500, staleAfterMs: 4000, reconnectMinMs: 200, reconnectMaxMs: 1000 };
  let sockets: WebSocket[] = [];
  client = new T3Client(config, { connectMcp, webSocket: url => { const ws = new WebSocket(url); sockets.push(ws); return ws; } });
  admin = await connectMcp(config);
  projectPath = mkdtempSync('/tmp/nook-t3-connector-project-');
  execFileSync('git', ['init', '-q', projectPath]);
  cli('project', 'add', projectPath, '--title', 'nook-connector-test');
  const shellResponse = await fetch(config.baseUrl + '/api/orchestration/shell', { headers: { Authorization: 'Bearer ' + config.observeToken, 'x-t3-orchestration-protocol': '2' } });
  assert(shellResponse.ok);
  const shell = await shellResponse.json() as { projects: { id: string; workspaceRoot: string }[] };
  const projectId = shell.projects.find(p => p.workspaceRoot === projectPath)?.id;
  assert(projectId, 'CLI-created throwaway project must exist in running service');
  const launchInput = { projectId, title: 'nook-connector-question', clientRequestId: `question-${Date.now()}`,
    runtimeMode: 'approval-required' as const, interactionMode: 'plan' as const, workspaceStrategy: { type: 'root' as const },
    modelSelection: { provider: 'claudeAgent', model: 'claude-haiku-5-5', options: [{ id: 'effort', value: 'low' }] },
    message: 'Connector test only. Do not inspect files or use shell or delegate. Use AskUserQuestion now to ask exactly "Choose a connector color." with options BLUE and GREEN. Wait for the answer, then reply with only the chosen color.' };
  const launch = await client.launch(launchInput); launches.push(launch); assert(launch.runId);
  const retryClient = new T3Client(config, { connectMcp });
  const retry = await retryClient.launch(launchInput); await retryClient.close();
  assert.equal(retry.threadId, launch.threadId); assert.equal(retry.runId, launch.runId); check('same-key/same-auth-session launch retry through fresh SDK transport');
  let latest: ThreadState | undefined;
  const observed: Observation[] = [];
  const startObserver = (threadId: string, afterSequence?: number) => {
    const abort = new AbortController(); aborts.push(abort);
    const done = (async () => { for await (const o of client!.observe(threadId, { afterSequence, signal: abort.signal })) { observed.push(o); if (o.type === 'state') latest = o.state; } })();
    observers.push(done); return { abort, done };
  };
  let observer = startObserver(launch.threadId);
  await until(() => latest?.connector === 'live' && latest.pending.some(p => p.kind === 'question'), 'pending structured question');
  assert.equal(latest!.status, 'running');
  const pending = await client.listPendingRequests(launch.threadId); assert.equal(pending[0].kind, 'question');
  const question = await client.readQuestion(launch.threadId, pending[0].requestId); assert(question.questions[0].id);
  check('question from runtime requests while run remains running; exact question IDs retrieved');
  const count = sockets.length; const syncs = observed.filter(o => o.type === 'synchronized').length;
  sockets.at(-1)!.close();
  await until(() => sockets.length > count && observed.filter(o => o.type === 'synchronized').length > syncs && latest?.connector === 'live', 'automatic reconnect');
  assert.equal(latest!.pending[0].requestId, pending[0].requestId); check('automatic websocket reconnect with fresh ticket and pending question preserved');
  const cursor = latest!.lastSequence!;
  observer.abort.abort(); await observer.done;
  await client.respondQuestion({ threadId: launch.threadId, requestId: pending[0].requestId, answers: { [question.questions[0].id]: 'BLUE' } });
  const waited = await completed(launch.threadId, launch.runId); assert(waited.resultRun);
  const text = await client.read(launch.threadId, { limit: 10, maxCharsPerItem: 1000 });
  assert(text.items.some(i => i.type === 'assistant_message' && String(i.text).trim() === 'BLUE'));
  check('question answered through MCP client; bounded read and settled wait returned BLUE/completed (no child work)');
  const previousEvents = observed.filter(o => o.type === 'event').length;
  latest = undefined; observer = startObserver(launch.threadId, cursor);
  await until(() => latest?.connector === 'live' && latest.status === 'completed', 'replayed completion');
  assert(observed.filter(o => o.type === 'event').length > previousEvents); assert(latest!.lastSequence! > cursor);
  observer.abort.abort(); await observer.done; check('resume from saved cursor replays missed completion events and reconciles before live');
  let fallback = false; const badAbort = new AbortController(); aborts.push(badAbort);
  for await (const o of client.observe(launch.threadId, { afterSequence: 999999999, signal: badAbort.signal })) {
    if (o.type === 'state' && o.snapshot) fallback = true;
    if (o.type === 'synchronized') { badAbort.abort(); break; }
  }
  assert(fallback); check('impossible future cursor falls back to fresh snapshot');
  const watchEvents: string[] = [];
  let saved: import('../../src/lib/server/t3/watch.js').WatchCheckpoint | undefined;
  let manager = new WatchManager(client, { debounceMs: 20, checkpoint: c => { saved = c; }, onChange: events => { watchEvents.push(...events.map(e => e.type)); } });
  await manager.setWatched([{ threadId: launch.threadId, lastSequence: cursor }]);
  await until(() => !!saved?.seenKeys?.length, 'watch completion checkpoint');
  await manager.close(); assert.equal(watchEvents.filter(e => e === 'completed').length, 1);
  manager = new WatchManager(client, { debounceMs: 20, checkpoint: () => {}, onChange: events => { watchEvents.push(...events.map(e => e.type)); } });
  await manager.setWatched([saved!]); await new Promise(r => setTimeout(r, 400)); await manager.close();
  assert.equal(watchEvents.filter(e => e === 'completed').length, 1); check('watch manager completion event and persisted-key deduplication after manager restart');
  const approval = await client.launch({ ...launchInput, title: 'nook-connector-approval', interactionMode: 'default', clientRequestId: `approval-${Date.now()}`,
    message: 'Connector permission test only in this throwaway repository. Use Bash to execute exactly: printf connector-approved > approved.txt . Do not inspect any other file or delegate. After it runs reply only APPROVED.' });
  launches.push(approval); assert(approval.runId); latest = undefined; observer = startObserver(approval.threadId);
  await until(() => latest?.connector === 'live' && latest.pending.some(p => p.kind === 'approval'), 'command permission approval');
  const permission = latest!.pending.find(p => p.kind === 'approval')!; assert(permission.prompt?.includes('approved.txt'));
  await client.respondApproval({ threadId: approval.threadId, requestId: permission.requestId, commandId: `accept-${Date.now()}`, decision: 'accept' });
  await completed(approval.threadId, approval.runId); await until(() => latest?.status === 'completed', 'observed approval completion');
  assert.equal(readFileSync(`${projectPath}/approved.txt`, 'utf8'), 'connector-approved');
  observer.abort.abort(); await observer.done; check('websocket approval accepted, command executed only in throwaway project, observed run completed');
  const sent = await client.send({ threadId: launch.threadId, clientRequestId: `stop-turn-${Date.now()}`, mode: 'auto',
    message: 'Connector interrupt test. Use AskUserQuestion with question STOP_TEST and options ONE and TWO; wait for answer. Do not use any other tool, inspect files, or delegate.' });
  await client.interrupt({ threadId: launch.threadId, runId: sent.runId, clientRequestId: `stop-${Date.now()}`, reason: 'Deliberate connector test' });
  const stopped = await client.wait({ threadId: launch.threadId, runId: sent.runId, timeoutMs: 15000 });
  assert(!stopped.timedOut); assert.equal(stopped.status, 'interrupted'); check('send and exact-run interrupt; terminal interrupted verified with wait');
  // Ordinary-token auth failure is transport health, never a fabricated run failure.
  const badClient = new T3Client({ ...config, observeToken: 'invalid-test-credential' }, { connectMcp });
  let authFailed = false;
  for await (const o of badClient.observe(launch.threadId)) if (o.type === 'state' && o.state.connector === 'auth_failed') authFailed = true;
  await badClient.close(); assert(authFailed); check('401 produces auth_failed connector state');
} finally {
  for (const a of aborts) a.abort();
  await Promise.allSettled(observers);
  if (client) {
    for (const t of launches) {
      try { const s = await client.state(t.threadId); if (s.runId && ['preparing','starting','running','waiting'].includes(s.status)) await client.interrupt({ threadId: t.threadId, runId: s.runId, clientRequestId: `cleanup-${Date.now()}` }); } catch { /* Project force removal is the final cleanup. */ }
    }
    await client.close();
  }
  await admin?.close();
  let cleanupError: unknown;
  if (projectPath) { try { cli('project', 'remove', projectPath, '--force'); } catch (e) { cleanupError = e; } rmSync(projectPath, { recursive: true, force: true }); }
  // Also cover failure partway through credential provisioning.
  for (const s of sessions()) if (s.client?.label === 'nook-connector-test' && !before.has(s.id ?? s.sessionId) && !issued.includes((s.id ?? s.sessionId)!)) issued.push((s.id ?? s.sessionId)!);
  for (const id of issued) { try { cli('auth', 'session', 'revoke', id); } catch (e) { cleanupError = e; } }
  for (const name of ['mcp-token', 'observe-token', 'sessions.json', 'session-ids.json']) rmSync(`${scratch}/${name}`, { force: true });
  if (projectPath) assert(!existsSync(projectPath));
  const active = sessions(); assert(issued.every(id => !active.some(s => (s.id ?? s.sessionId) === id)));
  if (cleanupError) throw new Error('Test cleanup failed; inspect dedicated test session/project metadata');
  check('throwaway project/threads removed; both sessions revoked; token files deleted; service untouched');
  writeFileSync(`${root}/scripts/t3/live-evidence.json`, JSON.stringify({ testedAt: new Date().toISOString(), version: 'T3 0.1.6 / protocol 2', model: 'claudeAgent/claude-haiku-5-5 effort low', threadsCreated: launches.length, checks: evidence }, null, 2) + '\n');
}
