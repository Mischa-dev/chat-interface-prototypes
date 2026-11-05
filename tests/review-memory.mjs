// DATABASE_URL=postgres://nook@127.0.0.1:5433/nook_fixa NOOK_TEST_ORIGIN=http://127.0.0.1:5203 node tests/review-memory.mjs policy|entries|cancel|fences|registry|purge
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { randomUUID } from 'node:crypto';
const mode = process.argv[2], root = process.env.NOOK_TEST_ORIGIN || 'http://127.0.0.1:5203';
const secrets = ['My password is hunter2', 'the PIN is 4281', 'api key is tiny-key', 'secret is open sesame', 'My passphrase is four ordinary words', 'My recovery codes are 1234-5678, 9876-5432', 'postgres://alice:short@localhost/nook', 'Server=db;User Id=alice;Password=short;', '-----BEGIN PRIVATE KEY-----\nabc', 'Bearer short-token', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.signature', 'My card number is 4111 1111 1111 1111', 'password: short', 'The access token is abcdef', 'My password: hunter2', 'My recovery code: 1234-5678', 'My password is not-a-secret', 'My password is nothunter2', 'My password is unknown!', 'My passphrases are four ordinary words', 'My CVC is 123', 'token is abcdef', 'private key is short'];
const safe = ['I forgot my password yesterday', 'I use a password manager', 'Please remind me to reset my password', 'My favorite book is The Secret Garden', 'I work on API key rotation', 'I live in Denver'];
const vite = await createServer({ server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true, include: [] } });
let sql, ws, holder, release;
const id = p => `${p}_${randomUUID().replaceAll('-', '').slice(0, 18)}`;
const pause = ms => new Promise(r => setTimeout(r, ms));
async function api(path, body, expected = 200) { const res = await fetch(root + path, { method: body ? 'POST' : 'GET', headers: { origin: root, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); const data = await res.json(); assert.equal(res.status, expected, JSON.stringify(data)); return data; }
async function until(fn) { for (let n = 0; n < 250; n++) { const value = await fn(); if (value) return value; await pause(20); } assert.fail('Timed out waiting for test condition'); }
try {
  const { hasSecret, assertSafe } = await vite.ssrLoadModule('/src/lib/server/memory/policy.ts');
  if (mode === 'policy') {
    for (const text of secrets) { assert(hasSecret(text), text); assert.throws(() => assertSafe(text, true), undefined, text); }
    for (const text of safe) assert(!hasSecret(text), text);
    console.log('PASS credential forms and noncredential prose');
  } else if (mode === 'registry') {
    const { registerTool, runTool } = await vite.ssrLoadModule('/src/lib/server/tools/registry.ts');
    let lateSignal, emitted = 0;
    const ctx = { workspaceId: '', conversationId: '', runId: '', messageId: '', modelRef: '', signal: new AbortController().signal, addPart: () => emitted++ };
    registerTool({ name: 'late_test', label: 'late', description: '', inputSchema: {}, timeoutMs: 25, async run(_input, c) { lateSignal = c.signal; await pause(75); c.addPart({ type: 'late' }); return { content: 'too late' }; } });
    assert((await runTool('late_test', {}, ctx)).isError);
    assert(lateSignal.aborted, 'timeout aborts the tool-specific signal');
    await pause(100); assert.equal(emitted, 0, 'timed-out tool cannot add parts');
    const cancel = new AbortController();
    const running = runTool('late_test', {}, { ...ctx, signal: cancel.signal }); cancel.abort();
    assert((await running).isError); await pause(100); assert.equal(emitted, 0, 'cancelled tool cannot add parts');
    console.log('PASS timeout/cancel signals and late-part suppression');
  } else {
    assert(process.env.DATABASE_URL?.endsWith('/nook_fixa'), 'Use isolated nook_fixa DB');
    ({ sql } = await vite.ssrLoadModule('/src/lib/server/db.ts'));
    const { store } = await vite.ssrLoadModule('/src/lib/server/memory/store.ts');
    if (mode === 'cancel') {
      const { models } = await api('/api/models'); const mock = models.find(m => m.id.endsWith(':mock-fast')).id;
      const cid = id('cancel'); await api('/api/conversations', { id: cid, title: 'Memory Stop regression' }, 201);
      const [conv] = await sql`select workspace_id from conversations where id=${cid}`;
      let locked; const ready = new Promise(r => locked = r); const gate = new Promise(r => release = r);
      // Hold the exact workspace memory lock used by the store.
      holder = sql.begin(async tx => { await tx`select pg_advisory_xact_lock(hashtextextended(${conv.workspace_id},6306))`; locked(); await gate; });
      await ready;
      const text = `Stop test ${id('fact')}`;
      const sent = await api(`/api/conversations/${cid}/messages`, { text: `Remember [[tool memory_remember ${JSON.stringify({ text })}]]`, modelId: mock, requestId: id('req') });
      await until(async () => { const [m] = await sql`select parts from messages where run_id=${sent.runId}`; return m?.parts.some(p => p.type === 'tool' && p.status === 'running'); });
      const stopped = await Promise.race([api(`/api/conversations/${cid}/stop`, {}), pause(2500).then(() => { throw Error('Stop blocked behind memory lock'); })]);
      assert(stopped.stopped); release(); await holder;
      await pause(300);
      assert.equal((await sql`select id from memories where workspace_id=${conv.workspace_id} and text=${text}`).length, 0, 'no memory may commit after Stop');
      const [m] = await sql`select parts from messages where run_id=${sent.runId}`;
      assert(!m.parts.some(p => p.type === 'memory' && p.action === 'saved'));
      await sql`delete from conversations where id=${cid}`;
      console.log('PASS held memory lock → running chip → Stop → release: no saved memory or late part');
    } else {
      ws = id('ws'); await sql`insert into workspaces(id,name) values(${ws},'review regression')`;
      const cid = id('c'); await sql`insert into conversations(id,workspace_id,title,kind,members) values(${cid},${ws},'Review regression','chat','["claude"]')`;
      if (mode === 'entries') {
        const old = await store.remember(ws, { text: 'I prefer tea', explicit: true });
        for (const text of secrets) {
          await assert.rejects(store.remember(ws, { text, explicit: true }));
          await assert.rejects(store.revise(ws, old.id, { text, explicit: true }));
          await api('/api/memory', { action: 'remember', text }, 400);
          await api('/api/memory', { action: 'profile', notes: text }, 400);
        }
        const { extractConversation } = await vite.ssrLoadModule('/src/lib/server/memory/extraction.ts');
        let invoked = false;
        const source = id('m'); await sql`insert into messages(id,workspace_id,conversation_id,role,author,text) values(${source},${ws},${cid},'user','me','Remember my password is hunter2')`;
        await extractConversation(ws, cid, async () => { invoked = true; return '{"ops":[]}'; });
        assert(!invoked, 'credentials never sent to extraction provider');
        await sql`update memory_jobs set last_attempt=null where conversation_id=${cid}`;
        const clean = id('m'); await sql`insert into messages(id,workspace_id,conversation_id,role,author,text) values(${clean},${ws},${cid},'user','me','Remember I prefer tea in the morning every day')`;
        const result = await extractConversation(ws, cid, async (_ws, prompt) => {
          assert(!prompt.includes('hunter2'));
          return JSON.stringify({ ops: [{ action: 'add', text: 'My password is hunter2', kind: 'fact', sources: [clean] }] });
        });
        assert.equal(result.applied, 0, 'credential extraction output blocked');
        // Tools are an independent entry point, including explicit remember requests.
        const { runTool } = await vite.ssrLoadModule('/src/lib/server/tools/registry.ts'); await vite.ssrLoadModule('/src/lib/server/memory/tools.ts');
        const runId = id('run'), messageId = id('m');
        await sql`insert into messages(id,workspace_id,conversation_id,role,author,text) values(${messageId},${ws},${cid},'assistant','test','')`;
        await sql`insert into runs(id,workspace_id,conversation_id,status,config,input_message_id,output_message_id) values(${runId},${ws},${cid},'running','{}',${clean},${messageId})`;
        const ctx = { workspaceId: ws, conversationId: cid, runId, messageId, modelRef: '', signal: new AbortController().signal, addPart() {} };
        for (const text of secrets) for (const name of ['memory_remember', 'memory_revise']) {
          const result = await runTool(name, { text, ...(name === 'memory_revise' ? { id: old.id } : {}) }, ctx);
          assert(result.isError, `${name}: ${text}`);
          assert.match(result.content, /Credentials/, 'reject the credential rather than failing on a missing run/source');
        }
        assert.equal((await sql`select id from memories where workspace_id=${ws}`).length, 1);
        console.log('PASS API/profile/store/revise/tools/extraction input+output credentials rejected');
      } else if (mode === 'fences') {
        const { registerTool, runTool, toolByName } = await vite.ssrLoadModule('/src/lib/server/tools/registry.ts');
        await vite.ssrLoadModule('/src/lib/server/memory/tools.ts');
        for (const name of ['memory_remember', 'memory_revise', 'memory_forget']) for (const reason of ['cancel', 'timeout']) {
          const old = await store.remember(ws, { text: `I prefer tea ${id('fact')}`, explicit: true });
          const runId = id('run'), source = id('m'), output = id('m');
          await sql`insert into messages(id,workspace_id,conversation_id,role,author,text) values(${source},${ws},${cid},'user','me','Remember I prefer tea'),(${output},${ws},${cid},'assistant','test','')`;
          await sql`insert into runs(id,workspace_id,conversation_id,status,config,input_message_id,output_message_id) values(${runId},${ws},${cid},'running','{}',${source},${output})`;
          let locked; const ready = new Promise(r => locked = r); const gate = new Promise(r => release = r);
          holder = sql.begin(async tx => { await tx`select pg_advisory_xact_lock(hashtextextended(${ws},6306))`; locked(); await gate; }); await ready;
          registerTool({ ...toolByName(name), name: 'fence_test', timeoutMs: reason === 'timeout' ? 80 : 3000 });
          let emitted = 0;
          const pending = runTool('fence_test', { ...(name !== 'memory_remember' ? { id: old.id } : {}), ...(name !== 'memory_forget' ? { text: 'I prefer coffee' } : {}) }, { workspaceId: ws, conversationId: cid, runId, messageId: output, modelRef: '', signal: new AbortController().signal, addPart() { emitted++; } });
          await pause(50);
          if (reason === 'cancel') {
            // Another process cancels without touching our in-memory AbortSignal.
            await sql.begin(async tx => { await tx`select id from conversations where id=${cid} for no key update`; await tx`update runs set status='cancelled' where id=${runId}`; });
          }
          const result = await pending; assert(result.isError, `${name}/${reason}`);
          release(); await holder; holder = null; release = null; await pause(50);
          const [unchanged] = await sql`select text,valid_until from memories where id=${old.id}`;
          assert.equal(unchanged?.text, old.text); assert.equal(unchanged.valid_until, null);
          assert.equal((await sql`select id from memories where workspace_id=${ws} and text='I prefer coffee'`).length, 0);
          assert.equal(emitted, 0);
          await sql`update runs set status='cancelled' where id=${runId}`;
        }
        console.log('PASS all 3 memory mutations fenced on DB cancellation and per-tool timeout while blocked');
      } else if (mode === 'purge') {
        const bad = id('mem'), good = id('mem');
        await sql`insert into memories(id,workspace_id,scope,kind,text) values(${bad},${ws},'personal','fact','My password is hunter2'),(${good},${ws},'personal','fact','I prefer tea')`;
        const revision = id('mem'); await sql`insert into memories(id,workspace_id,scope,kind,text,superseded_by,valid_until) values(${revision},${ws},'personal','fact','An old wording',${bad},now())`;
        await sql`insert into memory_log(id,workspace_id,action,summary,before_data,after_data,undoable) values(${id('ml')},${ws},'updated','Old entry',${sql.json({ text: 'the PIN is 4281' })},${sql.json({ text: 'I prefer tea' })},true),(${id('ml')},${ws},'learned','My passphrase is ordinary words',null,null,true),(${id('ml')},${ws},'learned','Old entry',null,${sql.json({ text: 'My password is hunter2' })},true)`;
        await sql`insert into memory_profiles(workspace_id,notes) values(${ws},'api key is tiny-key')`;
        await sql`insert into memory_profiles(workspace_id,assistant_key,notes) values(${ws},'safe','I prefer tea')`;
        const checkpoint = id('m');
        await sql`insert into messages(id,workspace_id,conversation_id,role,author,text,context,native,parts) values(${checkpoint},${ws},${cid},'user','me','Hello','[memory revision:0] My password is hunter2',${sql.json({ kind: 'openai', content: 'My password is hunter2' })},${sql.json([{ type: 'memory', memoryIds: [bad], summary: 'My password is hunter2' }])})`;
        const { purgeCredentials } = await vite.ssrLoadModule('/src/lib/server/memory/purge.ts');
        await purgeCredentials(ws); await purgeCredentials(ws);
        assert.deepEqual((await sql`select id from memories where workspace_id=${ws}`).map(m => m.id), [good]);
        const logs = await sql`select * from memory_log where workspace_id=${ws}`; assert(logs.every(l => !l.before_data && !l.after_data && !l.undoable && !hasSecret(l.summary)));
        assert.equal((await sql`select notes from memory_profiles where workspace_id=${ws} and assistant_key=''`)[0].notes, '');
        assert.equal((await sql`select notes from memory_profiles where workspace_id=${ws} and assistant_key='safe'`)[0].notes, 'I prefer tea');
        const [cleared] = await sql`select context,native,parts from messages where id=${checkpoint}`;
        assert(!cleared.context && !cleared.native); assert.deepEqual(cleared.parts, []);
        console.log('PASS idempotent purge: memories/revisions/orphan log payload/profile removed; safe memory retained');
      } else throw Error('Unknown test mode');
    }
  }
} finally {
  release?.(); if (holder) await holder;
  if (sql) { if (ws) await sql`delete from workspaces where id=${ws}`; await sql.end(); }
  await vite.close();
}
