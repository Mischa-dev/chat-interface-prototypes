// One-time, idempotent credential-memory purge for existing installations.
// Stop application writers, back up the DB, then:
// DATABASE_URL=postgres://... node tests/purge-memory-credentials.mjs
// Uses the exact runtime policy; requires existing memory migrations. No provider calls.
import { createServer } from 'vite';
if (!process.env.DATABASE_URL) throw Error('DATABASE_URL is required');
const vite = await createServer({ server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true, include: [] } });
let sql;
try {
  ({ sql } = await vite.ssrLoadModule('/src/lib/server/db.ts'));
  const { purgeCredentials } = await vite.ssrLoadModule('/src/lib/server/memory/purge.ts');
  console.log(JSON.stringify(await purgeCredentials()));
} finally { await sql?.end(); await vite.close(); }
