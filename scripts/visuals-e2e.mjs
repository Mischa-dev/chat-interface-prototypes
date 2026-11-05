/** Run against a dev/mock server: node scripts/visuals-e2e.mjs [http://127.0.0.1:5197]
 * No provider keys. Exercises the real accept -> provider -> tool -> persistence -> API loop.
 * Screenshot runner: /tmp/shots/shot.mjs URL OUT --until load --run /tmp/shots/visuals-browser.mjs
 */
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
const origin = process.argv[2] ?? 'http://127.0.0.1:5197';
async function api(path, data, method = 'POST') {
  const response = await fetch(origin + path, data === undefined ? {} : { method, headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(data) });
  assert.equal(response.ok, true, `${path}: ${response.status} ${await response.clone().text()}`);
  return response.json();
}
const modelId = (await api('/api/models')).models.find(m => m.id.endsWith(':mock-fast'))?.id;
assert.ok(modelId, 'NOOK_MOCK_MODELS=1 is required');
const conversationId = `visuals-${Date.now()}`;
await api('/api/conversations', { id: conversationId, title: 'Visual answers / integration check' });
async function call(name, input, conv = conversationId) {
  await api(`/api/conversations/${conv}/messages`, { requestId: `visuals-${crypto.randomUUID()}`, modelId, text: `[[tool ${name} ${JSON.stringify(input)}]]` });
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const snapshot = await api(`/api/conversations/${conv}`);
    if (!snapshot.run) {
      const message = snapshot.thread.messages.at(-1);
      assert.equal(message.state, 'done', JSON.stringify(message));
      return message;
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Mock tool loop did not settle');
}
export const examples = [
  { kind: 'mermaid', title: 'From question to answer', text_alt: 'A question becomes a tool call. The tool returns structured data, which nook displays as a native visual.', spec: { source: 'flowchart LR\n A[Question] --> B[Tool call]\n B --> C[Native visual]' } },
  { kind: 'vega-lite', title: 'Latency by approach', text_alt: 'Median response times: cached 18 milliseconds, indexed 42 milliseconds, full scan 115 milliseconds.', spec: { data: { values: [{ approach: 'Cached', ms: 18 }, { approach: 'Indexed', ms: 42 }, { approach: 'Full scan', ms: 115 }] }, mark: 'bar', encoding: { x: { field: 'approach', type: 'nominal', axis: { title: null, labelAngle: 0 } }, y: { field: 'ms', type: 'quantitative', title: 'milliseconds' } } } },
  { kind: 'table', title: 'Choose the right view', text_alt: 'Diagrams explain processes. Charts compare numbers. Tables show precise values. All three work without external data.', spec: { columns: [{ key: 'view', label: 'View' }, { key: 'use', label: 'Best for' }, { key: 'rows', label: 'Example rows' }], rows: [{ view: 'Diagram', use: 'Processes & relationships', rows: 3 }, { view: 'Chart', use: 'Trends & comparisons', rows: 120 }, { view: 'Table', use: 'Precise values & sorting', rows: 24 }] } },
  { kind: 'svg', title: 'A bounded visual surface', text_alt: 'Three concentric rings represent data, validation, and the native view. Only safe SVG shapes and text are kept.', spec: { source: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 200"><circle cx="170" cy="100" r="84" fill="none" stroke="currentColor" opacity="0.25"/><circle cx="170" cy="100" r="58" fill="none" stroke="currentColor" opacity="0.5"/><circle cx="170" cy="100" r="32" fill="none" stroke="currentColor"/><text x="280" y="90" fill="currentColor" font-size="14">data → validation</text><text x="280" y="115" fill="currentColor" font-size="14">→ native view</text><script>alert(1)</script><foreignObject>unsafe</foreignObject><rect width="0" onclick="alert(1)" fill="url(https://example.com/x)"/></svg>' } },
  { kind: 'calc', title: 'Time saved, made tangible', text_alt: 'Adjust tasks per week and minutes saved per task. Hours saved each month equals tasks times minutes times 4.33 divided by 60. Defaults of 20 tasks and 15 minutes save 21.65 hours per month.', spec: { inputs: [{ name: 'tasks', label: 'Tasks per week', min: 0, max: 100, step: 1, default: 20, control: 'slider' }, { name: 'minutes', label: 'Minutes saved per task', min: 0, max: 60, step: 1, default: 15, control: 'slider' }], outputs: [{ name: 'hours', label: 'Saved per month', expression: 'round(tasks * minutes * 4.33 / 60 * 100) / 100', unit: 'hours', digits: 2 }], chart: { mark: 'bar', encoding: { x: { field: 'label', type: 'nominal', axis: { title: null, labelAngle: 0 } }, y: { field: 'value', type: 'quantitative', title: 'hours / month' } } } } }
];
const artifacts = [];
for (const example of examples) {
  const message = await call('make_visual', example);
  const part = message.parts?.find(p => p.type === 'artifact');
  assert.ok(part, JSON.stringify(message));
  assert.equal(part.version, 1);
  const saved = await api(`/api/artifacts/${part.artifactId}`);
  assert.equal(saved.kind, example.kind);
  assert.equal(saved.conversation_id, conversationId);
  assert.equal(saved.message_id, message.id);
  if (saved.kind === 'svg') assert.doesNotMatch(saved.spec.source, /script|foreignObject|onclick|https:\/\/example/);
  artifacts.push(part);
  console.log(`PASS ${example.kind}: real tool loop, artifact part, persisted v1, workspace API`);
}
const first = artifacts[0];
const replacement = { ...examples[0], title: 'A versioned answer', spec: { source: 'flowchart LR\n A[Question] --> B[Validated data]\n B --> C[Versioned visual]' } };
const updated = await call('update_visual', { artifactId: first.artifactId, visual: replacement });
assert.equal(updated.parts.find(p => p.type === 'artifact').version, 2);
assert.equal((await api(`/api/artifacts/${first.artifactId}`)).title, replacement.title);
assert.equal((await api(`/api/artifacts/${first.artifactId}?version=1`)).title, examples[0].title);
console.log('PASS update_visual: latest v2 and immutable v1 snapshot');
const other = `other-${Date.now()}`;
await api('/api/conversations', { id: other });
const refused = await call('update_visual', { artifactId: first.artifactId, visual: replacement }, other);
assert.ok(refused.parts.find(p => p.type === 'tool' && p.status === 'error'));
assert.ok(!refused.parts.some(p => p.type === 'artifact'));
console.log('PASS cross-conversation update denied');
for (const bad of [
  { ...examples[1], spec: { data: { url: 'http://127.0.0.1/private' }, mark: 'bar' } },
  { ...examples[4], spec: { ...examples[4].spec, outputs: [{ name: 'bad', label: 'Bad', expression: 'constructor.constructor(1)' }] } },
  { ...examples[4], spec: { ...examples[4].spec, inputs: [{ ...examples[4].spec.inputs[0], default: 999 }] } },
  { ...examples[0], spec: { source: '%%{init: {"securityLevel":"loose"}}%%\nflowchart LR\nA-->B' } },
  { ...examples[1], spec: { data: { values: Array.from({ length: 5001 }, (_, i) => ({ n: i })) }, mark: 'bar' } }
]) {
  const message = await call('make_visual', bad, other);
  assert.ok(message.parts.find(p => p.type === 'tool' && p.status === 'error'));
  assert.ok(!message.parts.some(p => p.type === 'artifact'));
}
console.log('PASS invalid specs: remote data, expression injection, bounds, Mermaid directives, >5000 rows');
assert.equal((await fetch(`${origin}/api/artifacts/${first.artifactId}?version=0`)).status, 400);
assert.equal((await fetch(`${origin}/api/artifacts/${first.artifactId}?version=99999`)).status, 404);
assert.equal((await fetch(`${origin}/api/artifacts/unknown-artifact`)).status, 404);
await writeFile('/tmp/nook-visuals-e2e.json', JSON.stringify({ conversationId, artifacts }, null, 2));
console.log(`PASS API error boundaries. Browser fixture: /tmp/nook-visuals-e2e.json (${conversationId})`);
if (process.env.DATABASE_URL) {
  const { default: postgres } = await import('postgres');
  const db = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
  const foreignWorkspace = `ws-vis-test-${Date.now()}`;
  const foreignArtifact = `art-vis-test-${Date.now()}`;
  try {
    await db.begin(async tx => {
      await tx`insert into workspaces (id, name) values (${foreignWorkspace}, 'Visual isolation check')`;
      await tx`insert into conversations (id, workspace_id) values (${foreignWorkspace}, ${foreignWorkspace})`;
      await tx`insert into messages (id, workspace_id, conversation_id, role, author) values (${foreignWorkspace}, ${foreignWorkspace}, ${foreignWorkspace}, 'assistant', 'assistant')`;
      await tx`insert into artifacts (id, workspace_id, conversation_id, message_id, kind, title, text_alt, spec) values (${foreignArtifact}, ${foreignWorkspace}, ${foreignWorkspace}, ${foreignWorkspace}, 'svg', 'Private', 'Private', '{"source":"<svg/>"}')`;
      await tx`insert into artifact_versions (workspace_id, artifact_id, conversation_id, message_id, kind, version, title, text_alt, spec) values (${foreignWorkspace}, ${foreignArtifact}, ${foreignWorkspace}, ${foreignWorkspace}, 'svg', 1, 'Private', 'Private', '{"source":"<svg/>"}')`;
    });
    assert.equal((await fetch(`${origin}/api/artifacts/${foreignArtifact}`)).status, 404);
    assert.equal((await fetch(`${origin}/api/artifacts/${foreignArtifact}?version=1`)).status, 404);
    const denied = await call('update_visual', { artifactId: foreignArtifact, visual: examples[3] }, other);
    assert.ok(denied.parts.find(p => p.type === 'tool' && p.status === 'error'));
    await assert.rejects(db`update artifact_versions set title = 'rewritten' where workspace_id = ${foreignWorkspace} and artifact_id = ${foreignArtifact}`, /immutable/);
    console.log('PASS workspace isolation: latest/history GET and update denied; immutable history DB trigger');
  } finally {
    await db`delete from conversations where workspace_id = ${foreignWorkspace}`;
    await db`delete from workspaces where id = ${foreignWorkspace}`;
    await db.end();
  }
}
