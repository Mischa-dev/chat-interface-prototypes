/* Shared by the server and offline rotation command. No SvelteKit/runtime dependencies. */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';

function version(value) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1 || n > 2147483647) throw new Error('Invalid master key version');
  return n;
}
function decode(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(value) || Buffer.from(value, 'base64').length !== 32) throw new Error('Master keys must be 32 bytes, base64-encoded');
  return Buffer.from(value, 'base64');
}
export function loadKeyring(env) {
  const current = version(env.NOOK_MASTER_KEY_VERSION || '1');
  const key = (env.NOOK_MASTER_KEY || (env.NOOK_MASTER_KEY_FILE ? readFileSync(env.NOOK_MASTER_KEY_FILE, 'utf8') : '')).trim();
  const keys = new Map([[current, decode(key)]]);
  const old = (env.NOOK_OLD_MASTER_KEYS || (env.NOOK_OLD_MASTER_KEYS_FILE ? readFileSync(env.NOOK_OLD_MASTER_KEYS_FILE, 'utf8') : '')).trim();
  for (const entry of old ? old.split(',') : []) {
    const [v, b64, ...extra] = entry.trim().split(':');
    const n = version(v);
    if (extra.length || keys.has(n)) throw new Error('Duplicate or malformed master key version');
    keys.set(n, decode(b64));
  }
  return { current, keys };
}
export function seal(plain, aad, ring) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', ring.keys.get(ring.current), iv);
  c.setAAD(Buffer.from(aad));
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return { data: Buffer.concat([iv, c.getAuthTag(), body]), version: ring.current };
}
export function open(data, aad, v, ring) {
  const key = ring.keys.get(version(v));
  if (!key) throw new Error(`Master key version ${v} is not loaded`);
  if (data.length < 28) throw new Error('Truncated encrypted secret');
  const d = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
  d.setAAD(Buffer.from(aad));
  d.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([d.update(data.subarray(28)), d.final()]).toString('utf8');
}
