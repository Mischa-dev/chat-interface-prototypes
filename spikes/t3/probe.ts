import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const base = process.env.T3_URL ?? 'http://127.0.0.1:3773';
const token = readFileSync(process.env.T3_TOKEN_FILE ?? '/tmp/nook-t3-spike/token', 'utf8').trim();
mkdirSync('evidence', { recursive: true });
const client = new Client({ name: 'nook-step0-spike', version: '0.1.0' });
const transport = new StreamableHTTPClientTransport(new URL('/mcp', base), {
  requestInit: { headers: { Authorization: `Bearer ${token}` } },
});
try {
  await client.connect(transport);
  writeFileSync('evidence/mcp-server.json', JSON.stringify({ version: client.getServerVersion(), capabilities: client.getServerCapabilities(), sessionId: transport.sessionId }, null, 2));
  const list = await client.listTools();
  writeFileSync('evidence/tools.json', JSON.stringify(list, null, 2));
  console.log('Connected:', client.getServerVersion(), 'tools:', list.tools.map(t => t.name));
  if (process.argv[2]) {
    const name = process.argv[2];
    const args = JSON.parse(process.argv[3] ?? '{}');
    const result = await client.callTool({ name, arguments: args });
    writeFileSync(`evidence/${name}.json`, JSON.stringify({ request: { name, arguments: args }, response: result }, null, 2));
    console.log(JSON.stringify(result, null, 2));
  }
} finally { await client.close(); }
