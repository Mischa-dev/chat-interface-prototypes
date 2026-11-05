/* Postgres access + forward-only SQL migrations (src/lib/server/migrations/NNN_name.sql). */
import postgres from 'postgres';
import { config } from './config';

export const sql = postgres(config.databaseUrl, {
  max: 10,
  onnotice: () => {},
  // jsonb in/out as JS values
  transform: { undefined: null }
});

export type Tx = postgres.TransactionSql;

/** first boot: Postgres may still be initialising its volume. Wait (bounded) instead of crash-looping. */
export async function waitForDb(timeoutMs = 90_000) {
  const until = Date.now() + timeoutMs;
  for (let i = 0; ; i++) {
    try { await sql`select 1`; return; } catch (e) {
      if (Date.now() > until) throw e;
      if (i % 5 === 0) console.log(`nook: waiting for the database… (${(e as Error).message})`);
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

const files = import.meta.glob('./migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

export async function migrate() {
  await sql`create table if not exists schema_migrations (version int primary key, name text not null, applied_at timestamptz not null default now())`;
  const done = new Set((await sql<{ version: number }[]>`select version from schema_migrations`).map((r) => r.version));
  const list = Object.entries(files)
    .map(([path, body]) => { const m = path.match(/(\d+)_([\w-]+)\.sql$/); return m ? { version: +m[1], name: m[2], body } : null; })
    .filter((x): x is { version: number; name: string; body: string } => !!x)
    .sort((a, b) => a.version - b.version);
  for (const m of list) {
    if (done.has(m.version)) continue;
    await sql.begin(async (tx) => {
      // advisory lock: two processes starting at once can't both migrate
      await tx`select pg_advisory_xact_lock(424242)`;
      const again = await tx`select 1 from schema_migrations where version = ${m.version}`;
      if (again.length) return;
      await tx.unsafe(m.body);
      await tx`insert into schema_migrations (version, name) values (${m.version}, ${m.name})`;
    });
    console.log(`nook: applied migration ${m.version}_${m.name}`);
  }
}
