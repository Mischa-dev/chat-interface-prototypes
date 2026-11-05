/* Secrets at rest: AES-256-GCM with a versioned master key. The authenticated data binds a
 * ciphertext to its workspace + connection, so a row copied elsewhere won't decrypt. */
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { config } from './config';

const KEY_VERSION = 1;
let key: Buffer | null = null;

function masterKey(): Buffer {
  if (key) return key;
  let b64 = config.masterKeyB64;
  if (!b64 && config.masterKeyFile) b64 = readFileSync(config.masterKeyFile, 'utf8').trim();
  if (!b64 && config.authMode === 'dev') {
    // dev only: a local key file so encrypted keys survive restarts
    const f = '.data/master.key';
    if (!existsSync(f)) { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, randomBytes(32).toString('base64'), { mode: 0o600 }); }
    b64 = readFileSync(f, 'utf8').trim();
  }
  const k = Buffer.from(b64, 'base64');
  if (k.length !== 32) throw new Error('nook: NOOK_MASTER_KEY must be 32 bytes, base64-encoded');
  return (key = k);
}

export function encryptSecret(plain: string, aad: string): { data: Buffer; version: number } {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', masterKey(), iv);
  c.setAAD(Buffer.from(aad));
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return { data: Buffer.concat([iv, c.getAuthTag(), body]), version: KEY_VERSION };
}

/** fail at boot, not at the first chat, if the key is missing or malformed */
export function checkMasterKey() { masterKey(); }

export function decryptSecret(data: Buffer, aad: string, version = KEY_VERSION): string {
  // replacing NOOK_MASTER_KEY is NOT rotation: rows encrypted with an older key can't be read.
  // (a keyring + re-encrypt command is a later step; see deploy/README.md)
  if (version !== KEY_VERSION) throw new Error(`stored secret uses key version ${version}, which isn't loaded`);
  const iv = data.subarray(0, 12), tag = data.subarray(12, 28), body = data.subarray(28);
  const d = createDecipheriv('aes-256-gcm', masterKey(), iv);
  d.setAAD(Buffer.from(aad));
  d.setAuthTag(tag);
  return Buffer.concat([d.update(body), d.final()]).toString('utf8');
}

/** "sk-…a1f3": enough to recognise a key, never enough to use it */
export const secretHint = (s: string) => (s.length > 10 ? `${s.slice(0, 3)}…${s.slice(-4)}` : '…');

export const newId = (prefix: string) => `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
