// Local fake servers only. Each null-status case runs in a fresh child to catch uncaught crashes.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawnSync } from 'node:child_process';
import { createServer as createVite } from 'vite';
const mode = process.argv[2];
if (mode === 'compatible' && !process.argv[3]) {
  for (const status of [204, 205, 304, 200]) for (const operation of ['discover', 'generate']) {
    const child = spawnSync(process.execPath, [import.meta.filename, mode, String(status), operation], { encoding: 'utf8', timeout: 30000 });
    assert.equal(child.status, 0, `${operation} HTTP ${status}: ${child.stderr}\n${child.stdout}`);
    assert.match(child.stdout, /ordinary adapter error/);
  }
  console.log('PASS compatible: 8 subprocesses survived empty discovery/generation responses');
} else {
  const vite = await createVite({ server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true, include: [] } });
  let server;
  try {
    if (mode === 'compatible') {
      const { openaiCompatible } = await vite.ssrLoadModule('/src/lib/server/providers/openai-compatible.ts');
      server = createServer((req, res) => { req.resume(); res.writeHead(Number(process.argv[3])); res.end(); });
      await new Promise(r => server.listen(0, '127.0.0.1', r));
      const cred = { apiKey: null, baseUrl: `http://127.0.0.1:${server.address().port}` };
      await assert.rejects(async () => {
        if (process.argv[4] === 'discover') await openaiCompatible.discover(cred);
        else for await (const _ of openaiCompatible.generate(cred, { model: 'fake', history: [], maxTokens: 100 }, new AbortController().signal)) {}
      });
      console.log('ordinary adapter error');
    } else if (mode === 'openai') {
      const { openai } = await vite.ssrLoadModule('/src/lib/server/providers/openai.ts');
      const captured = [];
      const reasoning = id => ({ type: 'reasoning', id, summary: [], encrypted_content: `encrypted-${id}` });
      const call = id => ({ type: 'function_call', id: `fc_${id}`, call_id: id, name: 'lookup', arguments: '{}' });
      const message = { type: 'message', id: 'msg_final', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'Answer', annotations: [] }] };
      const rounds = [[reasoning('rs1'), call('call_a'), call('call_b')], [reasoning('rs2'), call('call_c')], [reasoning('rs3'), message], [message]];
      server = createServer(async (req, res) => {
        const chunks = []; for await (const c of req) chunks.push(c);
        captured.push(JSON.parse(Buffer.concat(chunks)));
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.end(`event: response.completed\ndata: ${JSON.stringify({ type: 'response.completed', response: { id: 'resp_fake', status: 'completed', output: rounds[captured.length - 1] ?? [message] } })}\n\n`);
      });
      await new Promise(r => server.listen(0, '127.0.0.1', r));
      const cred = { apiKey: 'fake-local-test', baseUrl: `http://127.0.0.1:${server.address().port}` };
      const history = [{ role: 'user', text: 'First question' }], steps = [];
      const generate = async request => { let done; for await (const ev of openai.generate(cred, { model: 'gpt-fake', maxTokens: 100, ...request }, new AbortController().signal)) if (ev.type === 'done') done = ev; return done; };
      for (let n = 0; n < 2; n++) {
        const done = await generate({ history, steps });
        steps.push({ native: done.native.content, calls: done.calls, results: done.calls.map(c => ({ id: c.id, name: c.name, content: `result-${c.id}` })) });
      }
      const final = await generate({ history, steps });
      const native = { ...final.native, steps };
      const attachment = { kind: 'text', mime: 'text/plain', name: 'note.txt', text: 'Attached note', data: '' };
      await generate({ history: [...history, { role: 'assistant', text: 'Answer', native }, { role: 'user', text: 'Second question', attachments: [attachment] }] });
      const expected = [captured[0].input[0], ...rounds[0], ...steps[0].results.map(r => ({ type: 'function_call_output', call_id: r.id, output: r.content })), ...rounds[1], ...steps[1].results.map(r => ({ type: 'function_call_output', call_id: r.id, output: r.content })), ...rounds[2]];
      assert.deepEqual(captured[3].input.slice(0, -1), expected, 'next user turn preserves native steps, tool outputs and encrypted reasoning');
      assert.match(JSON.stringify(captured[3].input.at(-1)), /Attached note/);
      // Missing outcomes must still be paired, and orphan outcomes must never be sent.
      await generate({ history: [{ role: 'assistant', text: 'Answer', native: { ...native, steps: [{ ...steps[0], results: [{ id: 'orphan', name: 'lookup', content: 'bad' }] }] } }] });
      const malformed = captured[4].input;
      assert(!malformed.some(i => i.call_id === 'orphan'));
      for (const c of malformed.filter(i => i.type === 'function_call')) assert.equal(malformed.filter(i => i.type === 'function_call_output' && i.call_id === c.call_id).length, 1);
      await generate({ history: [{ role: 'assistant', text: 'Partial reply', native: null }, { role: 'assistant', text: 'Other provider', native: { kind: 'mock', content: [] } }] });
      assert.deepEqual(captured[5].input, [{ role: 'assistant', content: 'Partial reply' }, { role: 'assistant', content: 'Other provider' }]);
      await generate({ history: [{ role: 'assistant', text: '', native: { kind: 'openai', content: rounds[0], steps: [steps[0]] } }] });
      assert.equal(captured[6].input.filter(i => i.type === 'function_call').length, 2, 'terminal tool snapshot must not repeat calls already replayed from the last step');
      assert.equal(captured[6].input.filter(i => i.type === 'function_call_output').length, 2);
      console.log('PASS OpenAI multi-round, parallel tools, next-turn replay, attachments, malformed outcomes and portable fallback');
    } else throw Error('Use compatible or openai');
  } finally { if (server) { server.closeAllConnections(); await new Promise(r => server.close(r)); } await vite.close(); }
}
