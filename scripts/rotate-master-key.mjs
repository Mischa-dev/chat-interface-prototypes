#!/usr/bin/env node
// Run offline (app stopped), with DATABASE_URL and the NEW current key + all OLD keys loaded.
import postgres from 'postgres';
import { loadKeyring, open, seal } from '../src/lib/server/crypto-keyring.mjs';
const ring = loadKeyring(process.env);
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
try {
  const count = await sql.begin(async tx => {
    await tx`select pg_advisory_xact_lock(424243)`;
    // Locks also fence accidental writers. All updates roll back if ANY row cannot decrypt.
    await tx`lock table connections, webpush_vapid in exclusive mode`;
    const [{ present }] = await tx`select to_regclass('public.t3_settings') is not null as present`;
    if (present) await tx`lock table t3_settings in exclusive mode`;
    const encrypted = await tx`select table_name,column_name from information_schema.columns where table_schema='public' and data_type='bytea' and column_name like '%\_enc' escape '\'`;
    const supported = new Set(['connections.secret_enc','webpush_vapid.private_enc','t3_settings.secret_enc']);
    if (encrypted.some(r => !supported.has(r.table_name + '.' + r.column_name))) throw new Error('Unknown encrypted column; extend rotation before proceeding');
    let count = 0;
    for (const row of await tx`select id, workspace_id, secret_enc, key_version from connections where secret_enc is not null for update`) {
      const aad = `${row.workspace_id}:${row.id}`;
      const plain = open(row.secret_enc, aad, row.key_version, ring);
      if (row.key_version === ring.current) continue;
      const encrypted = seal(plain, aad, ring);
      await tx`update connections set secret_enc=${encrypted.data}, key_version=${encrypted.version} where id=${row.id} and workspace_id=${row.workspace_id}`;
      count++;
    }
    for (const row of await tx`select workspace_id, private_enc, key_version from webpush_vapid for update`) {
      const plain = open(row.private_enc, `${row.workspace_id}:webpush-vapid`, row.key_version, ring);
      if (row.key_version === ring.current) continue;
      const encrypted = seal(plain, `${row.workspace_id}:webpush-vapid`, ring);
      await tx`update webpush_vapid set private_enc=${encrypted.data}, key_version=${encrypted.version} where workspace_id=${row.workspace_id}`;
      count++;
    }
    if (present) for (const row of await tx`select workspace_id,secret_enc,key_version from t3_settings where secret_enc is not null for update`) {
      const aad = row.workspace_id + ':t3';
      const plain = open(row.secret_enc, aad, row.key_version, ring);
      if (row.key_version === ring.current) continue;
      const encrypted = seal(plain, aad, ring);
      await tx`update t3_settings set secret_enc=${encrypted.data}, key_version=${encrypted.version} where workspace_id=${row.workspace_id}`;
      count++;
    }
    return count;
  });
  console.log(`Rewrapped ${count} encrypted rows with master key version ${ring.current}.`);
} catch {
  console.error('Rotation failed; transaction rolled back. Check DB access, schema and loaded key versions. No secret values logged.');
  process.exitCode = 1;
} finally { await sql.end(); }
