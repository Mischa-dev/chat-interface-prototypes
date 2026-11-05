// Integration against the isolated nook_up dev app on :5199. No external keys/API calls.
// DATABASE_URL=postgres://nook@127.0.0.1:5433/nook_up node tests/step2-uploads.mjs
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID, createCipheriv, randomBytes } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import postgres from 'postgres';
const root = process.env.NOOK_TEST_ORIGIN || 'http://127.0.0.1:5199';
const dbUrl = process.env.DATABASE_URL;
assert(dbUrl?.endsWith('/nook_up'), 'Use isolated nook_up database');
const sql = postgres(dbUrl);
const id = (p) => `${p}_${randomUUID().replaceAll('-', '').slice(0, 20)}`;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function api(path, body, method = 'POST', expected = 200) {
  const r = await fetch(root + path, { method, headers: { origin: root, 'content-type': 'application/json' }, ...(body == null ? {} : { body: JSON.stringify(body) }) });
  const data = await r.json(); assert.equal(r.status, expected, JSON.stringify(data)); return data;
}
async function conversation() { const c = id('test'); await api('/api/conversations', { id: c, title: 'Attachment integration' }, 'POST', 201); return c; }
async function upload(name, bytes, expected = 201) {
  const r = await fetch(`${root}/api/uploads?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { origin: root, 'content-type': 'image/jpeg' }, body: bytes });
  const b = await r.json(); assert.equal(r.status, expected, JSON.stringify(b)); return b;
}
async function send(c, model, atts = [], text = 'Inspect the attachments', requestId = id('req')) {
  return api(`/api/conversations/${c}/messages`, { requestId, text, modelId: model, attachmentIds: atts.map((a) => a.id) });
}
async function finished(runId) {
  for (let n = 0; n < 200; n++) { const [r] = await sql`select status, error from runs where id = ${runId}`; if (r?.status !== 'running') { assert.equal(r.status, 'completed', r.error); return; } await pause(80); }
  assert.fail('Run did not complete');
}
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=', 'base64');
// Structurally real one-page PDF, with correct xref offsets; fixtures also used by screenshots.
const objects = ['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R >>','<< /Length 0 >>\nstream\n\nendstream'];
let pdfString = '%PDF-1.4\n', offsets = [0];
objects.forEach((o, i) => { offsets.push(Buffer.byteLength(pdfString)); pdfString += `${i + 1} 0 obj\n${o}\nendobj\n`; });
const xref = Buffer.byteLength(pdfString);
pdfString += `xref\n0 5\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
const pdf = Buffer.from(pdfString), txt = Buffer.from('# File data\nhello from UTF-8 notes\n');
mkdirSync('/tmp/nook-up-fixtures', { recursive: true });
for (const [name, bytes] of [['pixel.png', png], ['sample.pdf', pdf], ['notes.md', txt]]) writeFileSync(`/tmp/nook-up-fixtures/${name}`, bytes);
const requests = [];
const server = createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : null;
  requests.push({ url: req.url, body, auth: req.headers.authorization });
  if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ data: [{ id: 'tiny-local' }] })); return; }
  if (req.url === '/redirect/models') { res.writeHead(302, { location: 'http://169.254.169.254/' }); res.end(); return; }
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const event = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  if (req.url.startsWith('/v1/messages')) {
    event('message_start', { message: { id: 'msg_fake', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 12, output_tokens: 1 } } });
    event('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
    event('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'Files received.' } });
    event('content_block_stop', { index: 0 });
    event('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 4 } });
    event('message_stop', {});
  } else if (req.url === '/v1/responses') {
    event('response.output_text.delta', { delta: 'Files received.' });
    event('response.completed', { response: { id: 'resp_fake', status: 'completed', output: [{ type: 'message', id: 'msg_fake', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'Files received.', annotations: [] }] }], usage: { input_tokens: 12, output_tokens: 4 } } });
  } else if (req.url === '/v1/chat/completions') {
    const data = (delta, finish_reason = null) => res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
    if (!body.messages.some((m) => m.role === 'tool') && body.tools?.length) {
      data({ reasoning_content: 'Checking the tool.' });
      data({ tool_calls: [{ index: 0, id: 'call_local', type: 'function', function: { name: body.tools[0].function.name, arguments: '{' } }] });
      data({ tool_calls: [{ index: 0, function: { arguments: '}' } }] }, 'tool_calls');
    } else data({ content: 'Local model received files and tool result.' }, 'stop');
    res.write('data: [DONE]\n\n');
  } else { res.end(); return; }
  res.end();
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
try {
  const { models } = await api('/api/models', null, 'GET');
  const mock = models.find((m) => m.id.endsWith(':mock-fast')).id;
  const [{ workspace_id: ws }] = await sql`select workspace_id from connections where id = ${mock.split(':')[0]}`;
  await upload('bad.png', Buffer.from([0, 1, 2, 3]), 415);
  await upload('big.bin', Buffer.alloc(20 * 1024 * 1024 + 1), 413);
  await upload('big.txt', Buffer.alloc(100_001, 65), 413);
  const abandoned = await upload('abandoned.md', txt);
  await sql`update attachments set created_at = now() - interval '25 hours' where id = ${abandoned.id}`;
  const note = await upload('../notes.md', txt);
  assert.equal((await fetch(root + abandoned.url)).status, 404, 'expired pending upload collected'); assert.equal(note.kind, 'text'); assert.equal(note.name, '.._notes.md');
  const img = await upload('image.jpg', png); assert.equal(img.mime, 'image/png');
  const get = await fetch(root + img.url); assert.equal(get.status, 200); assert.deepEqual(Buffer.from(await get.arrayBuffer()), png); assert.equal(get.headers.get('x-content-type-options'), 'nosniff');
  const c = await conversation();
  await api(`/api/conversations/${c}/messages`, { requestId: id('req'), text: '', modelId: mock, attachmentIds: [img.id] }, 'POST', 400);
  const reqId = id('req'), first = await send(c, mock, [note], 'Read my note', reqId);
  assert.equal(first.message.attachments[0].id, note.id);
  assert.equal((await send(c, mock, [note], 'Read my note', reqId)).runId, first.runId);
  const queuedNote = await upload('queued.md', txt);
  const queued = await send(c, mock, [queuedNote], 'Queued file'); assert.equal(queued.status, 'queued');
  await finished(first.runId);
  for (let n = 0; n < 200; n++) { const [a] = await sql`select message_id from attachments where id = ${queuedNote.id}`; if (a.message_id) break; await pause(80); }
  const [linked] = await sql`select m.attachments from attachments a join messages m on m.id = a.message_id where a.id = ${queuedNote.id}`;
  assert.equal(linked.attachments[0].id, queuedNote.id);
  await api(`/api/attachments/${note.id}`, null, 'DELETE', 404);
  const pending = await upload('delete.md', txt); await api(pending.url, null, 'DELETE');
  const otherWs = id('ws'); await sql`insert into workspaces (id, name) values (${otherWs}, 'isolation test')`;
  const foreign = await upload('foreign.md', txt); await sql`update attachments set workspace_id = ${otherWs} where id = ${foreign.id}`;
  assert.equal((await fetch(root + foreign.url)).status, 404);
  await api(`/api/conversations/${c}/messages`, { requestId: id('req'), text: 'x', modelId: mock, attachmentIds: [foreign.id] }, 'POST', 400);

  // A test-only mock descriptor with vision enabled exercises the complete binary-file path;
  // the normal text-only mock above must still reject image input.
  const visionMock = id('cn');
  const visionDescriptor = { id: 'mock-fast', name: 'Test mock vision', short: 'Test mock', caps: { effort: [], vision: true, fast: false, steer: true, voice: false } };
  await sql`insert into connections (id, workspace_id, kind, label, models) values (${visionMock}, ${ws}, 'mock', 'Test-only vision mock', ${sql.json([visionDescriptor])})`;
  const allMockFiles = await Promise.all([upload('mock.png', png), upload('mock.pdf', pdf), upload('mock.txt', txt)]);
  await finished((await send(await conversation(), `${visionMock}:mock-fast`, allMockFiles)).runId);

  // First-party adapter credentials are fake and encrypted with the local development key.
  const key = Buffer.from(readFileSync('.data/master.key', 'utf8').trim(), 'base64');
  for (const kind of ['anthropic', 'openai']) {
    const cn = id('cn'), iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv); cipher.setAAD(Buffer.from(`${ws}:${cn}`));
    const encrypted = cipher.update('fake-local-key'); const end = cipher.final(); const enc = Buffer.concat([iv, cipher.getAuthTag(), encrypted, end]);
    const descriptor = { id: 'test-model', name: kind, short: kind, caps: { effort: [], vision: true, fast: false, steer: false, voice: false } };
    await sql`insert into connections (id, workspace_id, kind, label, base_url, secret_enc, models) values (${cn}, ${ws}, ${kind}, 'Local integration fixture', ${kind === 'anthropic' ? baseUrl.replace('/v1', '') : baseUrl}, ${enc}, ${sql.json([descriptor])})`;
    const uploads = await Promise.all([upload('pixel.png', png), upload('sample.pdf', pdf), upload('notes.md', txt)]);
    const conv = await conversation(), r = await send(conv, `${cn}:test-model`, uploads, ''); await finished(r.runId);
    const nativePath = kind === 'anthropic' ? '/v1/messages' : '/v1/responses';
    const built = requests.filter((r) => r.url.startsWith(nativePath)).at(-1).body;
    const blocks = kind === 'anthropic' ? built.messages[0].content : built.input[0].content;
    const image = blocks.find((b) => b.type === (kind === 'anthropic' ? 'image' : 'input_image'));
    const document = blocks.find((b) => b.type === (kind === 'anthropic' ? 'document' : 'input_file'));
    assert(image && document);
    if (kind === 'anthropic') { assert.equal(image.source.data, png.toString('base64')); assert.equal(document.source.data, pdf.toString('base64')); }
    else { assert.equal(image.image_url, `data:image/png;base64,${png.toString('base64')}`); assert.equal(document.file_data, `data:application/pdf;base64,${pdf.toString('base64')}`); }
    assert(blocks.some((b) => b.text?.includes('notes.md\n# File data')));
    const follow = await send(conv, `${cn}:test-model`, [], 'Again'); await finished(follow.runId);
    const replay = requests.filter((r) => r.url.startsWith(nativePath)).at(-1).body;
    assert.deepEqual(kind === 'anthropic' ? replay.messages[0].content : replay.input[0].content, blocks);
  }

  const compatible = await api('/api/connections', { kind: 'openai-compatible', baseUrl, label: 'Local fake compatible', manualModels: [{ id: 'tiny-local', vision: true }] }, 'POST', 201);
  const local = await conversation(), localImg = await upload('local.png', png), localNote = await upload('local.txt', txt);
  await finished((await send(local, `${compatible.id}:tiny-local`, [localImg, localNote])).runId);
  const completions = requests.filter((r) => r.url === '/v1/chat/completions');
  assert(completions.length >= 2, 'tool loop completed');
  const toolRequest = completions.find((r) => r.body.messages.some((m) => m.role === 'tool'));
  assert(toolRequest); assert.equal(toolRequest.auth, undefined);
  assert(toolRequest.body.messages.some((m) => m.tool_calls?.[0].id === 'call_local'));
  assert(toolRequest.body.messages[1].content.some((b) => b.type === 'image_url' && b.image_url.url.startsWith('data:image/png;base64,')));
  await finished((await send(local, `${compatible.id}:tiny-local`, [], 'Replay tool history')).runId);
  assert(requests.filter((r) => r.url === '/v1/chat/completions').at(-1).body.messages.some((m) => m.role === 'tool' && m.tool_call_id === 'call_local'));
  const manual = await api('/api/connections', { kind: 'openai-compatible', baseUrl: baseUrl.replace('/v1', '/no-models'), manualModels: [{ id: 'manual' }] }, 'POST', 201); assert.equal(manual.models, 1);
  for (const base of ['file:///etc/passwd', 'http://169.254.169.254/v1', 'http://[fd00::1]/v1', 'http://[::ffff:a9fe:a9fe]/v1', 'http://user:pass@localhost/v1']) await api('/api/connections', { kind: 'openai-compatible', baseUrl: base, manualModels: [{ id: 'x' }] }, 'POST', 400);
  await api('/api/connections', { kind: 'openai-compatible', baseUrl: baseUrl.replace('/v1', '/redirect') }, 'POST', 400);

  const threads = [{ id: id('browser'), title: 'Imported old chat', messages: [{ id: 'one', author: 'me', text: 'Old question', at: Date.now() }, { id: 'two', author: 'demo-agent', text: 'Old answer', at: Date.now(), native: { malicious: true } }] }];
  assert.deepEqual(await api('/api/import', { threads }), { conversations: 1, messages: 2 });
  assert.deepEqual(await api('/api/import', { threads }), { conversations: 0, messages: 0 });
  threads[0].messages.push({ id: 'three', author: 'me', text: 'Another', at: Date.now() });
  assert.deepEqual(await api('/api/import', { threads }), { conversations: 0, messages: 1 });
  const imported = await sql`select m.native, m.role from messages m join browser_imports b on b.target_id = m.conversation_id and b.kind = 'conversation' where b.workspace_id = ${ws} and b.source_id = ${'nook.data.v1:' + threads[0].id}`;
  assert.equal(imported.length, 3); assert(imported.every((m) => m.native == null));
  console.log('PASS: magic/size validation, authenticated downloads, workspace isolation, send retry, queue linking, mock text + binary-file runs (test vision descriptor), pending GC, Anthropic/OpenAI real-file request shapes + exact replay, compatible reasoning/tool loop/native history/manual discovery/SSRF/redirect refusal, idempotent browser import.');
} catch (e) { console.error('Captured paths:', requests.map((r) => r.url)); throw e; } finally { await sql.end(); await new Promise((r) => server.close(r)); }
